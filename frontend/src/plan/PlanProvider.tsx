import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";
import type { PlanCandidate } from "../features/recommendations/model";
import type { Catalog } from "../roadmap/roadmapApi";
import { useRoadmapApi } from "../roadmap/useRoadmapApi";
import { useAcademicsKey, useSession, useSessionResource } from "../session/SessionProvider";
import { loadRecords, type PlanRecords } from "./records";

/** 담아 둔 추천. 화면을 옮겨 다녀도 남고, 로드맵에 넣기 전까지는 서버에 저장하지 않는다. */
export type Picks = {
  items: readonly PlanCandidate[];
  /** 고른 진로 목표 후보. */
  goal: string | undefined;
  has(kind: PlanCandidate["kind"], id: string): boolean;
  toggle(item: PlanCandidate): void;
  setGoal(goal: string | undefined): void;
  clear(): void;
};

type Plan = {
  /** 저장된 기록. 새로 읽는 동안에는 직전 값을 그대로 둔다. */
  records: PlanRecords | null;
  catalog: Catalog | null;
  failed: boolean;
  /** 저장된 기록을 읽는 중인지. */
  loading: boolean;
  reload(): void;
  /** 저장 단추와 바꾼 내용이 들어갈 패널 안 자리. */
  dock: HTMLElement | null;
  changes: HTMLElement | null;
  setDock(element: HTMLElement | null): void;
  setChanges(element: HTMLElement | null): void;
  /** 지금 화면에 저장할 것이 있는 편집 화면인지. */
  docked: boolean;
  setDocked(on: boolean): void;
};

const PicksContext = createContext<Picks | null>(null);
const PlanContext = createContext<Plan | null>(null);

type PicksState = { owner: string; items: readonly PlanCandidate[]; goal: string | undefined };
const NOTHING: readonly PlanCandidate[] = [];
const same = (a: PlanCandidate, b: PlanCandidate) => a.kind === b.kind && a.id === b.id;

/** owner(학생과 세션)가 바뀌면 이전에 담은 것을 쓰지 않는다. */
function usePicksState(owner: string): Picks {
  const [state, setState] = useState<PicksState>({ owner, items: NOTHING, goal: undefined });
  const { items, goal } = state.owner === owner ? state : { items: NOTHING, goal: undefined };
  return useMemo(() => {
    const change = (next: (current: PicksState) => Partial<PicksState>) =>
      setState((current) => {
        const mine = current.owner === owner ? current : { owner, items: NOTHING, goal: undefined };
        return { ...mine, ...next(mine) };
      });
    return {
      items,
      goal,
      has: (kind, id) => items.some((item) => item.kind === kind && item.id === id),
      toggle: (item) =>
        change((mine) => ({ items: mine.items.some((other) => same(other, item)) ? mine.items.filter((other) => !same(other, item)) : [...mine.items, item] })),
      setGoal: (next) => change(() => ({ goal: next })),
      clear: () => change(() => ({ items: NOTHING, goal: undefined })),
    };
  }, [owner, items, goal]);
}

/** '내 계획' 패널과 담아 둔 추천을 안쪽 화면 전체가 함께 쓴다. */
export function PlanProvider({ children }: { children: ReactNode }) {
  const { api, state, epoch } = useSession();
  const roadmapApi = useRoadmapApi();
  const owner = state.status === "active" ? `${state.student.studentId}:${epoch}` : "";
  const [revision, setRevision] = useState(0);
  const loaded = useSessionResource((signal, student) => loadRecords(api, roadmapApi, signal, student), [revision, useAcademicsKey()]);
  const [kept, setKept] = useState<{ owner: string; value: PlanRecords } | null>(null);
  if (loaded.status === "ready" && kept?.value !== loaded.value) setKept({ owner, value: loaded.value });
  const records = kept?.owner === owner ? kept.value : null;
  // 과목 목록은 커서, 계획한 과목이 있을 때만 이름과 학점을 읽으러 간다.
  const roadmap = (records?.roadmap?.items.length ?? 0) > 0 ? records!.roadmap! : null;
  const listed = useSessionResource(async (signal) => (roadmap ? roadmapApi.catalog(signal) : null), [roadmap?.roadmapId, roadmap?.version]);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const [changes, setChanges] = useState<HTMLElement | null>(null);
  const [docked, setDocked] = useState(false);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const catalog = listed.status === "ready" ? listed.value : null;
  const failed = loaded.status === "error";
  const loading = loaded.status === "loading";
  const plan = useMemo(
    () => ({ records, catalog, failed, loading, reload, dock, changes, setDock, setChanges, docked, setDocked }),
    [records, catalog, failed, loading, reload, dock, changes, docked],
  );
  return (
    <PicksContext value={usePicksState(owner)}>
      <PlanContext value={plan}>{children}</PlanContext>
    </PicksContext>
  );
}

/** 공통 틀 안에서만 값이 있다. 화면 하나만 따로 그릴 때(시험)는 null. */
export const usePlan = () => use(PlanContext);

const nothing = () => {};
/** 저장한 뒤 '내 계획' 패널을 새로 읽는 함수. 패널이 없으면 아무 일도 하지 않는다. */
export const useReloadPlan = () => use(PlanContext)?.reload ?? nothing;

export function usePicks(): Picks {
  const shared = use(PicksContext);
  const own = usePicksState("");
  return shared ?? own;
}
