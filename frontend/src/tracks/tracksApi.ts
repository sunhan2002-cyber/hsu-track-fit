import { studentChanged, type ApiClient } from "../api/client";
import type { Counsel } from "../consultation/consultationApi";

/**
 * 트랙 조합 API (server/tracks.py). 선택 조건과 학점은 서버(선한 도메인 domain/planning/tracks.py)가 계산하고 화면은 받은 값만 보여 준다.
 * 조합은 '제1트랙-제2트랙' 코드로 적는다. 예: V021-V022
 */
export const MAX_COMBOS = 3;

export type TrackName = { code: string; name: string };
export type Check = {
  id: string;
  /** blocked=고를 수 없음, condition=확인할 조건, met=성적표로 확인한 조건, info=참고. */
  level: "blocked" | "condition" | "met" | "info";
  trackCode: string | null;
  message: string;
  sourceTitle: string;
  sourceUrl: string;
};
export type ComboStatus = "open" | "conditional" | "blocked";
export type ComboKind = "fusion" | "same_college";
/** none은 듣지도 계획하지도 않은 과목이다. */
export type CourseState = "completed" | "planned" | "none";

export type Directory = {
  studentId: string;
  /** 학교 누리집에서 자료를 확인한 날. */
  checkedOn: string;
  /** 지금 쓰는 제1·제2트랙. 아직 고르지 않았으면 비어 있다. */
  held: TrackName[];
  homeUnit: string | null;
  college: string | null;
  /** 가입한 계정만 트랙을 바꿔 저장할 수 있다. */
  canChange: boolean;
  notes: Pick<Check, "message" | "sourceTitle" | "sourceUrl">[];
  tracks: (TrackName & { college: string })[];
  counsel: Counsel;
};

export type Side = TrackName & {
  college: string;
  jobs: string[];
  skills: string[];
  certificates: string[];
  /** none이면 학교 누리집에 과목 표가 없어 시간표 과목만으로 비교한다. */
  curriculum: "table" | "modules" | "none";
  introUrl: string | null;
  curriculumUrl: string | null;
  certificationUrl: string;
  minimum: number;
  completed: number;
  planned: number;
  remaining: number;
  areas: { area: string; label: string; minimum: number | null; completed: number; planned: number }[];
  required: { code: string | null; title: string; state: CourseState }[];
};
export type MovedCourse = { code: string; title: string; credits: number; status: "completed" | "planned" };

export type Combo = {
  combo: string;
  isCurrent: boolean;
  status: ComboStatus;
  kind: ComboKind;
  checks: Check[];
  tracks: [Side, Side];
  sharedJobs: string[];
  overlap: { code: string | null; title: string; credits: number | null; state: CourseState }[];
  /** 지금 조합에서는 전공인데 이 조합에서는 전공으로 세지 않는 과목, 그리고 그 반대. */
  lost: MovedCourse[];
  gained: MovedCourse[];
  remaining: number;
  /** 지금 조합보다 더 남은 학점. 지금 조합이 없으면 null. */
  remainingChange: number | null;
  /** 수강 중인 과목과 계획까지 마친 뒤 남는 학점. */
  afterPlan: number;
};
export type Comparison = {
  studentId: string;
  basis: { historyVersion: number; roadmapVersion: number | null; cohortYear: number | null; courses: number; uncheckedCredits: number };
  combos: Combo[];
};

export type Suggestion = {
  combo: string;
  primary: TrackName;
  secondary: TrackName;
  status: ComboStatus;
  kind: ComboKind;
  checks: Check[];
  aiReason: string | null;
  reasons: { label: string; text: string }[];
  completed: number;
  remaining: number;
};
export type Found = {
  studentId: string;
  mode: "rules" | "ai" | "cached";
  notice: string | null;
  remainingToday: number;
  summary: string;
  /** 지금 조합에도 적은 내용이 있으면 온다. */
  current: Suggestion | null;
  picks: Suggestion[];
};
/** 그대로 둘 트랙만 코드로 보내고, 찾아 달라는 쪽은 null로 둔다. */
export type Search = { text: string; primaryTrackCode: string | null; secondaryTrackCode: string | null; useAi: boolean };

export function createTracksApi(client: ApiClient, studentId: string) {
  const mine = <T extends { studentId: string }>(value: T): T => {
    if (value.studentId !== studentId) throw studentChanged();
    return value;
  };
  return {
    directory: async (signal?: AbortSignal) => mine(await client.request<Directory>("/tracks", { signal })),
    compare: async (combos: readonly string[], signal?: AbortSignal) =>
      mine(await client.request<Comparison>(`/tracks/comparison?${new URLSearchParams(combos.map((combo) => ["combo", combo]))}`, { signal })),
    find: async (search: Search) => mine(await client.request<Found>("/tracks/recommendations", { method: "POST", body: { studentId, ...search }, timeoutMs: 75000 })),
  };
}
export type TracksApi = ReturnType<typeof createTracksApi>;

export const comboStatus: Record<ComboStatus, string> = { open: "따로 붙은 조건 없음", conditional: "확인할 조건 있음", blocked: "고를 수 없는 조합" };
export const kindLabels: Record<ComboKind, string> = { fusion: "전공융합 유형", same_college: "전공심화·확대 유형" };
export const stateLabels: Record<CourseState, string> = { completed: "들음", planned: "계획", none: "아직" };
export const comboName = ([first, second]: readonly TrackName[]) => `${first!.name} + ${second!.name}`;
