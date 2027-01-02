import { studentChanged, type ApiClient } from "../api/client";

/** 로드맵 현황 (server/progress.py). 이력과 표시를 견주고 학년마다 더하는 일은 서버가 하고, 화면은 받은 값만 보여 준다. */
/** failed와 cancelled는 과목에만 있다. 내 이력에서 확인한(recorded) failed는 미이수이고, 학생이 표시한 것은 수강신청 실패다. */
export type State = "planned" | "applied" | "done" | "failed" | "cancelled";
export type Kind = "course" | "program" | "system" | "external";
export type ProgressRow = {
  key: string;
  kind: Kind;
  title: string;
  credits: number | null;
  category: string | null;
  /** 비교과의 예정 포인트. */
  points: number | null;
  state: State;
  /** 내 이력에서 확인한 결과인지. 그러면 표시를 고칠 수 없다. */
  recorded: boolean;
};
/** 한 학년에 모은 것. received는 학교의 비교과 기록에서 받은 포인트, expected는 계획한 비교과의 예정 포인트다. */
export type YearOverview = {
  year: number;
  earned: number;
  studying: number;
  planned: number;
  received: number;
  expected: number;
  joined: number;
  system: { title: string; state: State }[];
  external: { title: string; state: State }[];
};
export type Progress = {
  studentId: string;
  /** 대표 계획. 아직 없으면 null. */
  plan: { roadmapId: string; name: string; version: number } | null;
  currentTerm: string;
  /** 졸업 후 계획을 뺀 과목과 활동 가운데 마친 수와 전체 수. */
  done: number;
  total: number;
  terms: { term: string; rows: ProgressRow[] }[];
  /** 지금 학년을 모르면 비어 있다. */
  years: YearOverview[];
  /** 학교의 비교과 기록을 불러온 적이 있는지. 아니면 received는 모르는 값이다. */
  pointsChecked: boolean;
  after: { term: string; title: string }[];
};

export function createProgressApi(client: ApiClient, studentId: string) {
  const mine = (value: Progress): Progress => {
    if (value.studentId !== studentId) throw studentChanged();
    return value;
  };
  return {
    get: async (signal?: AbortSignal) => mine(await client.request<Progress>("/progress", { signal })),
    mark: async (key: string, state: State) => mine(await client.request<Progress>("/progress", { method: "PUT", body: { studentId, key, state } })),
  };
}
export type ProgressApi = ReturnType<typeof createProgressApi>;
