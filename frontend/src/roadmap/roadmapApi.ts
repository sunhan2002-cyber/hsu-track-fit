import { ApiError, isApiError, type ApiClient } from "../api/client";

/**
 * 로드맵·점검·today API (재겸 PR #3 `docs/contracts/week1-v1`, 결과 안쪽은 선한 `planning-domain-v1`).
 * 학점·필수과목·준비량·행동 순서는 모두 서버(선한 도메인)가 계산한다. 화면은 받은 값을 표시만 한다.
 */

/** synthetic=합성(시연용), verified=검증 출처, needs_review=미확인. 합성도 공식 요건으로 표시하지 않는다. */
export type SourceStatus = "synthetic" | "verified" | "needs_review" | (string & {});

export type Course = {
  courseId: string;
  title: string;
  credits: number;
  sourceStatus: SourceStatus;
  applicabilityStatus: string;
  [extra: string]: unknown;
};

export type Rule = {
  ruleId: string;
  kind: string;
  parameters?: Record<string, unknown>;
  sourceStatus: SourceStatus;
  sourceUrl?: string | null;
  applicabilityStatus?: string;
  [extra: string]: unknown;
};

export type Catalog = { courses: Course[]; rules: Rule[]; calendar: Record<string, unknown>[] };

/** 서버가 정한 항목. `recognitionStatus`는 읽기 전용이며 요청에 넣을 수 없다. */
export type RoadmapItem = {
  itemId: string;
  courseId: string;
  term: string;
  kind: string;
  status: string;
  recognitionStatus: string;
};

/** 비교과(program)·교외 활동(external) 계획 (재겸 계약 week2-v1). */
export type RoadmapActivity = { activityId: string; kind: string; title: string; term: string };

export type Roadmap = {
  roadmapId: string;
  studentId: string;
  version: number;
  sourceRoadmapId: string | null;
  updatedAt: string;
  items: RoadmapItem[];
  /** 활동 저장을 지원하는 서버(week2-v1)에서만 온다. 계획한 활동이 없으면 빈 배열이다. */
  activities?: RoadmapActivity[];
};

/** PATCH에 보내는 항목. 새 항목은 itemId 없이, 기존 항목은 서버 itemId 그대로 보낸다. */
export type ItemInput = { itemId?: string; courseId: string; term: string; kind: string; status: string };

/** PATCH에 보내는 활동. 새 활동은 activityId 없이 보낸다. */
export type ActivityInput = { activityId?: string; kind: string; title: string; term: string };

/**
 * PATCH 본문. activities는 서버가 지원할 때만 넣는다. 빠지면 서버가 지금 활동을 그대로 둔다.
 * expectedHistoryVersion은 추천을 승인할 때 그 추천의 근거가 된 이력 version이다. 그 뒤 이력이 바뀌었으면 409 HISTORY_CHANGED다.
 */
export type RoadmapChange = {
  expectedVersion: number;
  items: ItemInput[];
  activities?: ActivityInput[];
  expectedHistoryVersion?: number;
};

/**
 * 졸업 점검의 한 영역 (재겸 계약 week2-v1, 판정은 선한 졸업 도메인).
 * 숫자가 null이면 확인되지 않은 것이며 0이 아니다. sources는 공식 안내 주소다(합성 규칙은 비어 있다).
 */
export type GraduationArea = {
  areaId: string;
  label: string;
  ruleId: string | null;
  metric: string | null;
  minimum: number | null;
  confirmed: number | null;
  /** 수강 중인 과목과 저장된 계획까지 마쳤을 때의 예상. 확정과 섞지 않는다. */
  projected: number | null;
  remaining: number | null;
  projectedRemaining: number | null;
  status: string;
  reason: string;
  sourceStatus: SourceStatus;
  sources: string[];
};

export type Graduation = {
  basis: { historyVersion: number; roadmapVersion: number | null };
  status: string;
  /** 인정 여부가 확인되지 않아 확정 학점에 넣지 않은 과목. */
  pendingRecognitionCourseCodes: string[];
  areas: GraduationArea[];
  /** 이수하지도 계획하지도 않은 필수 과목. */
  missingRequirements: { ruleId: string; courseCode: string; courseTitle: string | null }[];
};

export type Issue = {
  code: string;
  ruleId: string;
  sourceStatus: SourceStatus;
  itemIds: string[];
  status: string;
  severity: string;
  message: string;
};

export type Checks = {
  issues: Issue[];
  credits: {
    plannedCredits: number;
    plannedCreditsByTerm: Record<string, number>;
    earnedCredits: number;
    issues: { code: string; itemId: string }[];
  };
  assessmentStatus: string;
  coverage: string;
  graduationDecision: string;
};

export type Progress = {
  targetPoints: number | null;
  approvedPoints: number;
  remainingPoints: number | null;
  remainingTerms: number | null;
  averagePerTerm: number | null;
  status: string;
};

export type CheckResult = { studentId: string; roadmapId: string; version: number; checks: Checks; progress: Progress };

export type Action = {
  actionId: string;
  kind: string;
  reason: string;
  dueAt?: string | null;
  availableFrom?: string | null;
  sourceUrl?: string | null;
  sourceStatus: SourceStatus;
  status: string;
  priority: string;
  courseId?: string | null;
  [extra: string]: unknown;
};

export type Today = {
  asOf: string;
  timezone: string;
  topAction: Action | null;
  nextActions: Action[];
  laterActions: Action[];
  excludedActionIds: string[];
};

export type TodayResult = { studentId: string; roadmapId: string; version: number; today: Today };

export type CheckOptions = { maxCredits?: number; remainingTerms?: number };

function invalid(what: string): ApiError {
  return new ApiError("invalid_response", null, "INVALID_RESPONSE", `서버의 ${what} 응답 형식이 계약과 다릅니다.`, null);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function isRoadmap(value: unknown): value is Roadmap {
  return (
    isObject(value) &&
    typeof value.roadmapId === "string" &&
    typeof value.studentId === "string" &&
    typeof value.version === "number" &&
    Array.isArray(value.items) &&
    value.items.every((item) => isObject(item) && typeof item.itemId === "string" && typeof item.courseId === "string") &&
    (value.activities === undefined || (Array.isArray(value.activities) && value.activities.every(isActivity)))
  );
}

const isActivity = (value: unknown) =>
  isObject(value) && (["activityId", "kind", "title", "term"] as const).every((field) => typeof value[field] === "string");

function roadmap(value: unknown): Roadmap {
  if (!isRoadmap(value)) throw invalid("로드맵");
  return value;
}

function graduation(value: unknown): Graduation {
  const valid =
    isObject(value) &&
    isObject(value.basis) &&
    Array.isArray(value.pendingRecognitionCourseCodes) &&
    Array.isArray(value.missingRequirements) &&
    Array.isArray(value.areas) &&
    value.areas.every(
      (area) => isObject(area) && [area.areaId, area.label, area.status, area.reason].every((v) => typeof v === "string") && Array.isArray(area.sources),
    );
  if (!valid) throw invalid("졸업 점검");
  return value as unknown as Graduation;
}

export function createRoadmapApi(client: ApiClient) {
  return {
    /** 현재 학생에게 적용되는 과목·규칙·일정. applicabilityStatus=needs_review는 적용 미확인이다. */
    async catalog(signal?: AbortSignal): Promise<Catalog> {
      const value = await client.request<unknown>("/catalog", { signal });
      if (!isObject(value) || !Array.isArray(value.courses) || !Array.isArray(value.rules)) throw invalid("과목 목록");
      return { courses: value.courses as Course[], rules: value.rules as Rule[], calendar: (value.calendar ?? []) as Catalog["calendar"] };
    },
    /** 현재 학생의 로드맵 목록. 최근 수정 순이다. 처음 고른 학생에게는 서버가 합성 로드맵을 복사해 둔다. */
    async list(signal?: AbortSignal): Promise<Roadmap[]> {
      const value = await client.request<unknown>("/roadmaps", { signal });
      if (!Array.isArray(value)) throw invalid("로드맵 목록");
      return value.map(roadmap);
    },
    async get(roadmapId: string, signal?: AbortSignal): Promise<Roadmap> {
      return roadmap(await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}`, { signal }));
    },
    async create(items: ItemInput[], signal?: AbortSignal): Promise<Roadmap> {
      return roadmap(await client.request<unknown>("/roadmaps", { method: "POST", body: { items }, signal }));
    },
    /** 전체 items와 expectedVersion을 보낸다. 서버 version이 다르면 409 VERSION_CONFLICT(details.currentVersion). */
    async update(roadmapId: string, change: RoadmapChange, signal?: AbortSignal): Promise<Roadmap> {
      return roadmap(
        await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}`, { method: "PATCH", body: change, signal }),
      );
    },
    /** 저장된 version 기준 점검·준비량. maxCredits·remainingTerms는 학생이 입력한 값만 보낸다. */
    async check(roadmapId: string, options: CheckOptions = {}, signal?: AbortSignal): Promise<CheckResult> {
      const value = await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}/checks`, {
        method: "POST",
        body: options,
        signal,
      });
      if (!isObject(value) || !isObject(value.checks) || !isObject(value.progress) || !Array.isArray(value.checks.issues)) {
        throw invalid("점검");
      }
      return value as unknown as CheckResult;
    },
    /** 이력과 저장된 계획의 졸업 점검. 로드맵이 없으면 이력만 점검한다. 이 기능이 없는 서버면 null(없는 경로 404 NOT_FOUND). */
    async graduation(roadmapId: string | null, signal?: AbortSignal): Promise<Graduation | null> {
      const query = roadmapId === null ? "" : `?roadmapId=${encodeURIComponent(roadmapId)}`;
      try {
        return graduation(await client.request<unknown>(`/graduation${query}`, { signal }));
      } catch (error) {
        if (isApiError(error, "NOT_FOUND")) return null;
        throw error;
      }
    },
    async today(roadmapId: string, signal?: AbortSignal): Promise<TodayResult> {
      const value = await client.request<unknown>(`/today?roadmapId=${encodeURIComponent(roadmapId)}`, { signal });
      if (!isObject(value) || !isObject(value.today) || !Array.isArray(value.today.nextActions)) throw invalid("이번 주 할 일");
      return value as unknown as TodayResult;
    },
  };
}

export type RoadmapApi = ReturnType<typeof createRoadmapApi>;
