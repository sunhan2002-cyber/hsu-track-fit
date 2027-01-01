import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError, isAbortError, isApiError, SESSION_REQUIRED, STUDENT_CHANGED, type ApiClient } from "../api/client";
import { academicsKey } from "./academics";
import { createSessionApi, type SessionApi, type SessionInfo, type Student } from "./sessionApi";
import { announceSessionChange, onSessionChange } from "./scopeEvents";

/**
 * 가상 학생 세션 상태 (W1R2-GH-02).
 *
 * 규칙
 * - 앱 시작 시 GET current로 복원한다. 401(SESSION_REQUIRED)일 때만 학생을 골라 새 세션을 만든다.
 *   네트워크 실패·500 등에서는 새 세션을 만들지 않는다. POST는 항상 새 소유자를 만들어 기존 자료를 잃기 때문이다.
 * - 학생이 바뀔 때마다 epoch(세대 번호)를 올린다. 이전 epoch에서 시작한 요청의 결과는 화면에 반영하지 않는다.
 * - 시작·전환은 한 번에 하나만 처리한다(중복 클릭·동시 전환 방지).
 * - 어떤 요청이든 401을 받으면 세션 만료로 보고 학생 선택 화면으로 돌아간다.
 * - 같은 브라우저의 다른 탭이 학생을 시작·전환하면(scopeEvents 신호) 보이는 탭도 바로 서버 학생으로 맞춘다.
 * - 세션 범위(GH-R3-01): 학생이 바뀌거나, 같은 학생이어도 서버의 범위 표식(scopeId)이 바뀌면(새 소유자) epoch를 올린다.
 *   같은 범위로 확인되면 epoch를 그대로 두어 화면의 편집·선택을 지키게 한다. 표식이 없으면(지금 서버) "확인 불가"다.
 *   다른 탭이 새 세션을 시작했다는 신호(kind "start")는 표식이 없어도 새 소유자이므로 epoch를 올린다.
 */
export type SessionState =
  | { status: "checking" }
  | { status: "none"; expired: boolean }
  | { status: "active"; student: Student; scopeId: string | null }
  | { status: "error"; error: unknown };

export type SessionAction = "start" | "switch";

/**
 * 세션 재확인 결과(GH-R3-01, 퀴즈 화면 등 소비자용).
 * - `same`: 서버가 같은 학생·같은 범위 표식(scopeId)을 돌려줬다. 미저장 편집·선택을 그대로 둬도 된다.
 * - `changed`: 학생이나 범위 표식이 바뀌었다. 공통 세션이 이미 epoch를 올렸고, 이전 epoch 응답은 버려진다.
 * - `unverified`: 서버가 범위 표식을 주지 않아 같은 범위인지 알 수 없다(학생은 같음). 소유자가 바뀌었을 수 있으니
 *   민감한 화면은 지금처럼 보수적으로 다시 불러온다. studentId만 같다고 같은 범위로 보지 않는다.
 */
export type ScopeCheck = "same" | "changed" | "unverified";

export type SessionContextValue = {
  state: SessionState;
  /** 학생이 바뀔 때마다 증가하는 세대 번호. */
  epoch: number;
  /** 진행 중인 시작·전환. 진행 중에는 다른 시작·전환을 받지 않는다. */
  pending: SessionAction | null;
  /** 마지막 시작·전환 실패. 다음 시도 때 지워진다. */
  actionError: unknown;
  /** 서버와 다시 맞춘 이유 등 학생에게 알릴 내용. */
  notice: string | null;
  start(studentId: string): Promise<void>;
  switchTo(studentId: string): Promise<void>;
  /** 세션 확인을 다시 시도한다(확인 실패 화면의 다시 시도). */
  retry(): void;
  /** 주어진 epoch가 아직 현재인지. 늦은 응답 차단에 쓴다. */
  isCurrentEpoch(epoch: number): boolean;
  /** 응답의 학생이 화면 학생과 다를 때 부른다. 서버의 현재 학생으로 다시 맞춘다. */
  verifyWithServer(): void;
  /** 저장한 학적 값을 화면의 학생에 반영한다. 학생이 그대로라 epoch도, 저장하지 않은 편집도 그대로 둔다. */
  replaceStudent(student: Student): void;
  /**
   * 서버에 현재 세션을 다시 묻는다. 학생·범위가 바뀌었으면 서버 세션으로 맞추고 epoch를 올린다.
   * 같은 범위인지(ScopeCheck)를 돌려준다. 401이면 세션 만료로 바뀌고 오류로 끝난다.
   */
  revalidateScope(epoch: number, signal: AbortSignal): Promise<ScopeCheck>;
  sessionApi: SessionApi;
  api: ApiClient;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ api, children }: { api: ApiClient; children: ReactNode }) {
  const sessionApi = useMemo(() => createSessionApi(api), [api]);
  const [state, setState] = useState<SessionState>({ status: "checking" });
  const [epoch, setEpoch] = useState(0);
  const [pending, setPending] = useState<SessionAction | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkRevision, setCheckRevision] = useState(0);

  // 비동기 콜백이 최신 값을 보도록 state와 함께 ref도 갱신한다.
  const stateRef = useRef<SessionState>(state);
  const epochRef = useRef(0);
  const pendingRef = useRef<SessionAction | null>(null);

  const bumpEpoch = useCallback(() => {
    epochRef.current += 1;
    setEpoch(epochRef.current);
  }, []);

  const commit = useCallback(
    (next: SessionState, newScope = false) => {
      const before = stateRef.current;
      stateRef.current = next;
      setState(next);
      // 같은 학생이어도 범위 표식이 다르면(새 소유자) 다른 범위다.
      const sameScope =
        before.status === "active" &&
        next.status === "active" &&
        before.student.studentId === next.student.studentId &&
        before.scopeId === next.scopeId;
      if (newScope || !sameScope) bumpEpoch();
    },
    [bumpEpoch],
  );

  const setPendingAction = useCallback((value: SessionAction | null) => {
    pendingRef.current = value;
    setPending(value);
  }, []);

  // 1) 앱 시작·다시 시도: 현재 세션 복원
  useEffect(() => {
    const controller = new AbortController();
    sessionApi.current(controller.signal).then(
      (info) => {
        if (!controller.signal.aborted) commit({ status: "active", ...info });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        if (isApiError(error, SESSION_REQUIRED)) commit({ status: "none", expired: false });
        else commit({ status: "error", error });
      },
    );
    return () => controller.abort();
  }, [sessionApi, checkRevision, commit]);

  // 2) 어떤 요청이든 401이면 세션 만료
  useEffect(
    () =>
      api.onSessionRequired(() => {
        if (stateRef.current.status !== "active") return;
        setNotice(null);
        commit({ status: "none", expired: true });
      }),
    [api, commit],
  );

  const syncCurrent = useCallback(
    async (message: string, startedEpoch: number, signal?: AbortSignal, newScope = false): Promise<ScopeCheck> => {
      const before = stateRef.current;
      if (signal?.aborted || pendingRef.current || epochRef.current !== startedEpoch || before.status !== "active") {
        throw new DOMException("세션 확인이 취소되었습니다.", "AbortError");
      }
      const info: SessionInfo = await sessionApi.current(signal);
      if (signal?.aborted || pendingRef.current || epochRef.current !== startedEpoch || stateRef.current.status !== "active") {
        throw new DOMException("세션 확인이 취소되었습니다.", "AbortError");
      }
      if (before.student.studentId !== info.student.studentId) {
        commit({ status: "active", ...info });
        setActionError(null);
        setNotice(message);
        return "changed";
      }
      if (newScope || before.scopeId !== info.scopeId) {
        // 같은 학생을 고른 새 세션(새 소유자) 등. 이전 범위의 화면 자료·늦은 응답을 모두 버린다.
        commit({ status: "active", ...info }, true);
        setActionError(null);
        setNotice("같은 학생이지만 세션이 새로 시작되어, 이전 세션의 화면 자료를 비웠습니다.");
        return "changed";
      }
      return info.scopeId === null ? "unverified" : "same";
    },
    [sessionApi, commit],
  );

  const resync = useCallback(async (message: string, newScope = false) => {
    try {
      await syncCurrent(message, epochRef.current, undefined, newScope);
    } catch {
      // 일반 화면의 백그라운드 확인 실패는 기존 상태를 유지한다.
    }
  }, [syncCurrent]);

  const revalidateScope = useCallback((startedEpoch: number, signal: AbortSignal) =>
    syncCurrent("현재 학생이 바뀌어 서버의 세션으로 다시 맞췄습니다.", startedEpoch, signal), [syncCurrent]);

  // 3) 다른 탭에서 학생을 바꿨을 수 있으므로 화면으로 돌아올 때 확인한다.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void resync("다른 탭이나 창에서 학생이 바뀌어, 서버의 현재 학생으로 다시 맞췄습니다.");
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [resync]);

  // 4) 다른 탭이 학생을 시작·전환했다는 신호(W1-FIX-GH-04). 창을 나란히 띄워 visibilitychange가 없을 때도 맞춘다.
  //    신호에는 학생·소유자 정보가 없으므로 항상 서버에 다시 묻는다. 이 탭이 보낸 신호는 이미 반영했으므로 건너뛴다.
  useEffect(
    () =>
      onSessionChange((signal) => {
        if (pendingRef.current) return;
        const now = stateRef.current.status;
        // 다른 탭의 새 세션 시작은 학생이 같아도 새 소유자다(GH-R3-01).
        if (now === "active") void resync("다른 탭이나 창에서 학생이 바뀌어, 서버의 현재 학생으로 다시 맞췄습니다.", signal.kind === "start");
        // 세션이 없던 탭은 다른 탭이 시작한 세션을 복원한다(새 세션은 만들지 않는다).
        else if (now === "none") setCheckRevision((value) => value + 1);
      }, { ignoreOwn: true }),
    [resync],
  );

  const start = useCallback(
    async (studentId: string) => {
      if (pendingRef.current || stateRef.current.status !== "none") return;
      setPendingAction("start");
      setActionError(null);
      try {
        const info = await sessionApi.start(studentId);
        announceSessionChange("start");
        setNotice(null);
        commit({ status: "active", ...info });
      } catch (error) {
        if (!isAbortError(error)) setActionError(error);
      } finally {
        setPendingAction(null);
      }
    },
    [sessionApi, commit, setPendingAction],
  );

  const switchTo = useCallback(
    async (studentId: string) => {
      const current = stateRef.current;
      if (pendingRef.current || current.status !== "active" || current.student.studentId === studentId) return;
      setPendingAction("switch");
      setActionError(null);
      setNotice(null);
      // 전환을 시작하는 순간 이전 학생으로 보낸 요청의 결과는 모두 버린다.
      bumpEpoch();
      let unsure = false;
      try {
        const info = await sessionApi.switchTo(studentId);
        announceSessionChange("switch");
        if (stateRef.current.status === "active") commit({ status: "active", ...info });
      } catch (error) {
        if (isAbortError(error) || isApiError(error, SESSION_REQUIRED)) return;
        setActionError(error);
        // 응답을 못 받았으면 서버가 이미 바꿨을 수 있다. 끝난 뒤 서버 상태를 다시 확인한다.
        unsure = error instanceof ApiError && (error.kind === "network" || error.kind === "timeout");
        bumpEpoch();
      } finally {
        setPendingAction(null);
      }
      if (unsure) void resync("전환 결과를 확인하지 못해, 서버의 현재 학생으로 다시 맞췄습니다.");
    },
    [sessionApi, commit, bumpEpoch, setPendingAction, resync],
  );

  const retry = useCallback(() => {
    setActionError(null);
    commit({ status: "checking" });
    setCheckRevision((value) => value + 1);
  }, [commit]);

  const isCurrentEpoch = useCallback((value: number) => epochRef.current === value, []);

  const verifyWithServer = useCallback(() => {
    void resync("화면의 학생과 서버의 현재 학생이 달라, 서버의 현재 학생으로 다시 맞췄습니다.");
  }, [resync]);

  const replaceStudent = useCallback((student: Student) => {
    const current = stateRef.current;
    if (current.status === "active" && current.student.studentId === student.studentId) commit({ ...current, student });
  }, [commit]);

  const value = useMemo<SessionContextValue>(
    () => ({
      state,
      epoch,
      pending,
      actionError,
      notice,
      start,
      switchTo,
      retry,
      isCurrentEpoch,
      verifyWithServer,
      replaceStudent,
      revalidateScope,
      sessionApi,
      api,
    }),
    [state, epoch, pending, actionError, notice, start, switchTo, retry, isCurrentEpoch, verifyWithServer, replaceStudent, revalidateScope, sessionApi, api],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession은 SessionProvider 안에서만 쓸 수 있습니다.");
  return value;
}

/** 졸업 점검이 쓰는 학적 값. useSessionResource의 deps에 넣으면 학생이 그 값을 고쳤을 때 점검을 새로 불러온다. */
export function useAcademicsKey(): string {
  const { state } = useSession();
  return state.status === "active" ? academicsKey(state.student) : "";
}

/**
 * 학생을 함께 보낼 수 없는 만들기 요청(빈 로드맵, 자료 올리기) 직전에 부른다. 서버의 현재 학생·범위를 다시 확인하고,
 * 화면이 모르는 사이 바뀌었으면 요청을 보내지 않게 AbortError로 멈춘다(화면은 이미 새 학생으로 바뀐다).
 */
export function useConfirmScope() {
  const { epoch, revalidateScope } = useSession();
  return useCallback(
    async (signal: AbortSignal) => {
      if ((await revalidateScope(epoch, signal)) === "changed") throw new DOMException("학생이 바뀌어 저장을 멈췄습니다.", "AbortError");
    },
    [epoch, revalidateScope],
  );
}

export type ResourceState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; value: T }
  | { status: "error"; error: unknown };

/**
 * 현재 세션 학생의 자료를 불러온다. 학생이 바뀌거나 전환 중이면 이전 요청을 취소하고,
 * 취소가 늦게 먹혀 응답이 도착해도 epoch가 다르면 버린다(늦은 응답 차단).
 * `deps`가 바뀌면 다시 불러온다(예: courseId).
 */
export function useSessionResource<T>(
  load: (signal: AbortSignal, student: Student) => Promise<T>,
  deps: readonly unknown[] = [],
): ResourceState<T> & { reload(): void } {
  const { state, epoch, pending, isCurrentEpoch, verifyWithServer } = useSession();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; state: ResourceState<T> }>();
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const student = state.status === "active" && pending === null ? state.student : null;
  const key = student ? JSON.stringify([epoch, student.studentId, revision, ...deps]) : null;

  useEffect(() => {
    if (!key || !student) return;
    const controller = new AbortController();
    const startedEpoch = epoch;
    const settle = (next: ResourceState<T>) => {
      if (!controller.signal.aborted && isCurrentEpoch(startedEpoch)) setResult({ key, state: next });
    };
    loadRef.current(controller.signal, student).then(
      (value) => settle({ status: "ready", value }),
      (error: unknown) => {
        if (isAbortError(error)) return;
        settle({ status: "error", error });
        // 다른 학생의 자료가 왔으면 보여 주지 않고 서버의 현재 학생으로 다시 맞춘다.
        if (isApiError(error, STUDENT_CHANGED) && !controller.signal.aborted && isCurrentEpoch(startedEpoch)) verifyWithServer();
      },
    );
    return () => controller.abort();
    // key가 epoch·학생·revision·deps를 모두 담는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const current: ResourceState<T> = !key ? { status: "idle" } : result?.key === key ? result.state : { status: "loading" };
  return { ...current, reload: () => setRevision((value) => value + 1) };
}
