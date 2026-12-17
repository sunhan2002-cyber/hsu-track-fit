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
import { ApiError, isAbortError, isApiError, SESSION_REQUIRED, type ApiClient } from "../api/client";
import { createSessionApi, type SessionApi, type Student } from "./sessionApi";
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
 */
export type SessionState =
  | { status: "checking" }
  | { status: "none"; expired: boolean }
  | { status: "active"; student: Student }
  | { status: "error"; error: unknown };

export type SessionAction = "start" | "switch";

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
  /** 민감한 화면이 재확인 성공 후에만 현재 학생 범위를 표시할 수 있게 한다. */
  revalidateScope(epoch: number, signal: AbortSignal): Promise<void>;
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
    (next: SessionState) => {
      const before = stateRef.current;
      stateRef.current = next;
      setState(next);
      const sameStudent =
        before.status === "active" && next.status === "active" && before.student.studentId === next.student.studentId;
      if (!sameStudent) bumpEpoch();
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
      (student) => {
        if (!controller.signal.aborted) commit({ status: "active", student });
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
    async (message: string, startedEpoch: number, signal?: AbortSignal) => {
      const studentBefore = stateRef.current;
      if (signal?.aborted || pendingRef.current || epochRef.current !== startedEpoch || studentBefore.status !== "active") {
        throw new DOMException("세션 확인이 취소되었습니다.", "AbortError");
      }
      const student = await sessionApi.current(signal);
      if (signal?.aborted || pendingRef.current || epochRef.current !== startedEpoch || stateRef.current.status !== "active") {
        throw new DOMException("세션 확인이 취소되었습니다.", "AbortError");
      }
      if (studentBefore.student.studentId !== student.studentId) {
        commit({ status: "active", student });
        setActionError(null);
        setNotice(message);
      }
    },
    [sessionApi, commit],
  );

  const resync = useCallback(async (message: string) => {
    try {
      await syncCurrent(message, epochRef.current);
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
      onSessionChange(() => {
        if (pendingRef.current) return;
        const now = stateRef.current.status;
        if (now === "active") void resync("다른 탭이나 창에서 학생이 바뀌어, 서버의 현재 학생으로 다시 맞췄습니다.");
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
        const student = await sessionApi.start(studentId);
        announceSessionChange();
        setNotice(null);
        commit({ status: "active", student });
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
        const student = await sessionApi.switchTo(studentId);
        announceSessionChange();
        if (stateRef.current.status === "active") commit({ status: "active", student });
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
      revalidateScope,
      sessionApi,
      api,
    }),
    [state, epoch, pending, actionError, notice, start, switchTo, retry, isCurrentEpoch, verifyWithServer, revalidateScope, sessionApi, api],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession은 SessionProvider 안에서만 쓸 수 있습니다.");
  return value;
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
  const { state, epoch, pending, isCurrentEpoch } = useSession();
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
        if (!isAbortError(error)) settle({ status: "error", error });
      },
    );
    return () => controller.abort();
    // key가 epoch·학생·revision·deps를 모두 담는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const current: ResourceState<T> = !key ? { status: "idle" } : result?.key === key ? result.state : { status: "loading" };
  return { ...current, reload: () => setRevision((value) => value + 1) };
}
