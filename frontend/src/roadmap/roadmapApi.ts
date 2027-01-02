import { ApiError, isApiError, type ApiClient } from "../api/client";
import type { TrackSlot } from "../session/academics";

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
  /** 이 학생에게 하나로 정해지는 이수구분. 갈리거나 자료가 없으면 null. */
  category?: string | null;
  trackSlot?: 1 | 2 | null;
  /** 이 과목이 속한 내 트랙(제1·제2). 둘 다면 [1, 2]. */
  trackSlots?: (1 | 2)[];
  /** 트랙 코드별 이수구분. 다른 트랙까지 모두 온다. */
  tracks?: Record<string, string>;
  /** 공식 교육과정에 적힌 학년과 학기. 3-1은 3학년 1학기다. 그 학기에 열린다는 확인은 아니다. */
  curriculumTerms?: string[];
  /** 학생이 직접 적은 과목이면 온다. 공식 개설·인정 자료가 아니다. */
  custom?: CustomDetails;
  [extra: string]: unknown;
};

export type CustomDetails = { professor: string | null; section: string | null; category: string | null; trackSlot: 1 | 2 | null };
export type Track = { code: string; name: string; slot: 1 | 2 | null };

/** 직접 입력 과목 저장 값. category가 null이면 이수구분을 아직 모른다는 뜻이다. */
export type CustomCourseInput = CustomDetails & { title: string; credits: number };
export type CourseMatch = { courseId: string; title: string; credits: number; category: string | null; exact: boolean };
/** 적은 글을 칸으로 나눈 결과. null은 글에 없던 값이라 학생에게 묻는다. */
export type CustomCourseDraft = CustomDetails & {
  title: string;
  credits: number | null;
  term: string | null;
  /** 글이 아니라 앱의 과목 자료에서 채운 칸. */
  filled: string[];
  matches: CourseMatch[];
};
export type ParsedCourses = {
  source: "rules" | "ai" | "cached";
  notice: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  remainingToday: number;
  drafts: CustomCourseDraft[];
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

/** 학교의 학사제도. 누리집의 안내를 옮긴 사실이며 학생이 신청할 수 있는지는 판정하지 않는다. */
export type SchoolSystem = { id: string; name: string; about: string; who: string; amount: string | null; apply: string; /** 그 학기에는 수강신청을 할 수 없는 제도. */ noCourses: boolean; url: string };
export type SchoolSystems = { checkedOn: string; systems: SchoolSystem[] };

export type Catalog = { courses: Course[]; rules: Rule[]; calendar: Record<string, unknown>[]; tracks?: Track[]; schoolSystems?: SchoolSystems };

/** 서버가 정한 항목. `recognitionStatus`는 읽기 전용이며 요청에 넣을 수 없다. */
export type RoadmapItem = {
  itemId: string;
  courseId: string;
  term: string;
  kind: string;
  status: string;
  recognitionStatus: string;
};

/**
 * 과목이 아닌 계획 (재겸 계약 week2-v1): 비교과(program), 교외 활동(external), 학사제도(system), 졸업 후 계획(after).
 * after는 term이 졸업하고 몇 년 차인지(G1~G5)이고 title이 적은 글이다. points는 비교과를 마치면 받을 예정 포인트이며 모르면 비어 있다.
 */
export type RoadmapActivity = { activityId: string; kind: string; title: string; term: string; points?: number | null };

export type Roadmap = {
  roadmapId: string;
  studentId: string;
  version: number;
  /** 학생이 붙인 이름. 붙이지 않았으면 1안, 2안처럼 온다. */
  name: string;
  /** 졸업 점검, 이번 주 할 일, 추천이 기준으로 삼는 대표 계획인지. */
  isMain: boolean;
  sourceRoadmapId: string | null;
  updatedAt: string;
  /** 학생이 정한 학기당 최대 학점. 정하지 않았으면 null. */
  maxCredits?: number | null;
  items: RoadmapItem[];
  /** 활동 저장을 지원하는 서버(week2-v1)에서만 온다. 계획한 활동이 없으면 빈 배열이다. */
  activities?: RoadmapActivity[];
};

/** PATCH에 보내는 항목. 새 항목은 itemId 없이, 기존 항목은 서버 itemId 그대로 보낸다. */
export type ItemInput = { itemId?: string; courseId: string; term: string; kind: string; status: string };

/** PATCH에 보내는 활동. 새 활동은 activityId 없이 보낸다. */
export type ActivityInput = { activityId?: string; kind: string; title: string; term: string; points?: number };

/**
 * PATCH 본문. activities는 서버가 지원할 때만 넣는다. 빠지면 서버가 지금 활동을 그대로 둔다.
 * expectedHistoryVersion은 추천을 승인할 때 그 추천의 근거가 된 이력 version이다. 그 뒤 이력이 바뀌었으면 409 HISTORY_CHANGED다.
 */
export type RoadmapChange = {
  expectedVersion: number;
  items: ItemInput[];
  activities?: ActivityInput[];
  expectedHistoryVersion?: number;
  /** 저장본 이력에 남길 바꾼 이유. */
  reason?: string;
};

/** 새 계획안. items와 activities가 빠지면 copyFrom 계획의 것을 복사하고, copyFrom도 없으면 빈 계획이다. */
export type NewPlan = { studentId: string; name?: string; copyFrom?: string; items?: ItemInput[]; activities?: ActivityInput[]; reason?: string };
/** 저장한 계획 하나를 같은 기준으로 점검한 값. projected는 지금까지의 학점이나 포인트에 이 계획을 더한 값이다. */
export type ComparedPlan = {
  roadmap: Roadmap;
  plannedCredits: number;
  plannedCreditsByTerm: Record<string, number>;
  issues: { message: string; status: string }[];
  areas: { areaId: string; label: string; metric: string | null; minimum: number | null; projected: number | null }[];
};

/** 저장본 하나의 내용 전체. 되돌릴 때는 이 내용을 편집본에 올리고 새 저장본으로 저장한다. */
export type RoadmapVersion = { version: number; savedAt: string; reason: string | null; items: RoadmapItem[]; activities: RoadmapActivity[] };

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
  basis: {
    historyVersion: number;
    roadmapVersion: number | null;
    /** 듣지 못했다고 표시해 계획의 학점에 세지 않은 과목. */
    missedItemIds?: string[];
  };
  status: string;
  /** 인정 여부가 확인되지 않아 확정 학점에 넣지 않은 과목. */
  pendingRecognitionCourseCodes: string[];
  areas: GraduationArea[];
  /** 이수하지도 계획하지도 않은 필수 과목. needs_review는 최근 시간표의 구분으로 찾은 것이라 내 학번의 지정 과목인지 확인해야 한다. */
  missingRequirements: {
    ruleId: string;
    courseCode: string;
    courseTitle: string | null;
    sourceStatus?: SourceStatus;
    /** 교육과정과 내 학년으로 본 첫 학기. 남은 학기에 열리지 않으면 null이고, 시연용 규칙이면 오지 않는다. */
    suggestedTerm?: string | null;
  }[];
  /** 어느 트랙으로 셀지 자료만으로 정해지지 않는 전공 과목. */
  trackChoices?: TrackChoice[];
};

export type TrackChoice = {
  courseCode: string;
  courseTitle: string;
  credits: number;
  status: string;
  /** 학생이 고른 값. 아직 고르지 않았으면 null이다. */
  slot: TrackSlot | null;
  /** 과목코드로 미루어 본 트랙. 학생이 저장하기 전에는 계산에 쓰이지 않는다. */
  suggestedSlot: 1 | 2 | null;
};

export type Issue = {
  code: string;
  ruleId: string;
  sourceStatus: SourceStatus;
  itemIds: string[];
  status: string;
  severity: string;
  message: string;
  sourceUrl?: string | null;
  /** 수정안을 적용한 뒤에도 같은 문제인지 견주는 이름표. */
  key?: string;
  /** 고치는 방법. 만들 수 없으면 비어 있다. */
  fixes?: Fix[];
  /** 앞 문제의 수정안과 똑같으면 수정안을 되풀이하지 않고 그 문제의 key를 준다. */
  fixedWith?: string | null;
};

/** 수정안의 변경 하나. itemId는 점검할 때 보낸 항목의 것이고, 새로 넣는 과목이면 null이다. */
export type FixChange = {
  op: "add" | "move" | "remove";
  courseId: string;
  itemId: string | null;
  from: string | null;
  to: string | null;
  text: string;
  note: string;
  sourceUrl: string | null;
};

/** 문제 하나를 고치는 방법. 적용한 계획을 서버가 다시 점검한 결과가 함께 온다. */
export type Fix = {
  id: string;
  title: string;
  changes: FixChange[];
  /** 남은 학기에 넣을 자리를 찾지 못한 과목. */
  left: string[];
  solved: boolean;
  alsoSolved: string[];
  newIssues: string[];
  /** 바뀌는 학기의 학점. */
  terms: { term: string; before: number; after: number }[];
  /** 모자라던 전공필수 학점. 학번 기준을 모르면 null. */
  requirement: { label: string; minimum: number; before: number; after: number } | null;
};

export type FixExplanation = {
  mode: "ai" | "cached" | "rules";
  notice: string | null;
  remainingToday: number;
  summary: string;
  options: { id: string; text: string }[];
};

/** 학기당 학점 상한. school이 null이면 시연용 규칙을 쓰는 학생이라 학교 상한을 보지 않는다. */
export type CreditLimits = { own: number | null; school: number | null; extra: number | null; sourceTitle: string; sourceUrl: string };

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
  limits?: CreditLimits;
};

export type Progress = {
  targetPoints: number | null;
  approvedPoints: number;
  remainingPoints: number | null;
  /** 계획한 비교과의 예정 포인트 합계와, 계획대로 모두 받았을 때 남는 양. 인정된 포인트와 섞지 않는다. */
  plannedPoints: number;
  projectedRemainingPoints: number | null;
  remainingTerms: number | null;
  averagePerTerm: number | null;
  status: string;
  /** 목표와 인정 포인트를 학교 화면에서 읽었으면 verified로 온다. */
  sourceStatus?: SourceStatus;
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

/** 저장하지 않은 편집본의 과목. itemId에는 화면의 키를 넣어 결과가 어느 줄인지 안다. */
export type CheckItem = { itemId: string; courseId: string; term: string; kind: string; status: string };
/** items가 없으면 저장본을 점검한다. activities는 편집본의 활동이며 예정 포인트를 더하는 데 쓴다. */
export type CheckOptions = { remainingTerms?: number; items?: CheckItem[]; activities?: ActivityInput[] };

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
      return { courses: value.courses as Course[], rules: value.rules as Rule[], calendar: (value.calendar ?? []) as Catalog["calendar"],
        tracks: Array.isArray(value.tracks) ? (value.tracks as Track[]) : [],
        schoolSystems: isObject(value.schoolSystems) && Array.isArray(value.schoolSystems.systems) ? (value.schoolSystems as SchoolSystems) : undefined };
    },
    /** 적은 글을 과목 칸으로 나눈다. 규칙으로 충분하면 AI를 부르지 않고, AI가 실패해도 읽은 만큼 돌려준다. 저장하지 않는다. */
    async parseCourses(studentId: string, text: string): Promise<ParsedCourses> {
      const value = await client.request<unknown>("/custom-courses/parse", { method: "POST", body: { studentId, text }, timeoutMs: 75000 });
      if (!isObject(value) || !Array.isArray(value.drafts)) throw invalid("과목 정리");
      return value as unknown as ParsedCourses;
    },
    /** 확인한 직접 입력 과목을 만들거나(courseId 없음) 고친다. */
    async saveCustomCourse(studentId: string, course: CustomCourseInput, courseId?: string): Promise<Course> {
      const value = await client.request<unknown>(courseId ? `/custom-courses/${encodeURIComponent(courseId)}` : "/custom-courses", {
        method: courseId ? "PUT" : "POST",
        body: { studentId, ...course },
      });
      if (!isObject(value) || typeof value.courseId !== "string") throw invalid("직접 입력 과목");
      return value as Course;
    },
    async deleteCustomCourse(courseId: string): Promise<void> {
      await client.request<unknown>(`/custom-courses/${encodeURIComponent(courseId)}`, { method: "DELETE" });
    },
    /** 현재 학생의 계획 목록. 대표 계획이 맨 앞이고 나머지는 최근에 고친 순서다. 처음 고른 학생에게는 서버가 합성 로드맵을 복사해 둔다. */
    async list(signal?: AbortSignal): Promise<Roadmap[]> {
      const value = await client.request<unknown>("/roadmaps", { signal });
      if (!Array.isArray(value)) throw invalid("로드맵 목록");
      return value.map(roadmap);
    },
    async get(roadmapId: string, signal?: AbortSignal): Promise<Roadmap> {
      return roadmap(await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}`, { signal }));
    },
    async create(plan: NewPlan, signal?: AbortSignal): Promise<Roadmap> {
      return roadmap(await client.request<unknown>("/roadmaps", { method: "POST", body: plan, signal }));
    },
    /** 저장본 이력까지 지운다. 대표를 지우면 가장 최근에 고친 다른 계획이 대표가 된다. */
    async remove(roadmapId: string, expectedVersion: number): Promise<void> {
      await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}?expectedVersion=${expectedVersion}`, { method: "DELETE" });
    },
    /** 저장한 계획을 세 개까지 나란히 점검한다. */
    async compare(ids: readonly string[], signal?: AbortSignal): Promise<ComparedPlan[]> {
      const value = await client.request<unknown>(`/roadmaps/comparison?${new URLSearchParams(ids.map((id) => ["id", id]))}`, { signal });
      if (!isObject(value) || !Array.isArray(value.plans) || !value.plans.every((row) => isObject(row) && isRoadmap(row.roadmap) && Array.isArray(row.issues) && Array.isArray(row.areas))) {
        throw invalid("계획 비교");
      }
      return value.plans as ComparedPlan[];
    },
    /** 전체 items와 expectedVersion을 보낸다. 서버 version이 다르면 409 VERSION_CONFLICT(details.currentVersion). */
    async update(roadmapId: string, change: RoadmapChange, signal?: AbortSignal): Promise<Roadmap> {
      return roadmap(
        await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}`, { method: "PATCH", body: change, signal }),
      );
    },
    /** 저장본이나 편집본의 점검·수정안·준비량. 아무것도 저장하지 않는다. */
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
    /** 문제 하나의 수정안을 설명한다. 서버가 같은 계획을 다시 점검해 만들며, AI를 쓸 수 없으면 계산한 값으로 설명한다. */
    async explainFixes(roadmapId: string, key: string, items?: CheckItem[]): Promise<FixExplanation> {
      const value = await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}/fixes/explanation`, {
        method: "POST",
        body: { key, items },
        timeoutMs: 75000,
      });
      if (!isObject(value) || typeof value.summary !== "string" || !Array.isArray(value.options)) throw invalid("수정안 설명");
      return value as unknown as FixExplanation;
    },
    /** 계획의 이름, 학기당 최대 학점, 대표 지정. 계획의 내용이 아니라 저장본 번호는 그대로다. */
    async setSettings(roadmapId: string, change: { name?: string; maxCredits?: number | null; isMain?: true }): Promise<Roadmap> {
      return roadmap(await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}/settings`, { method: "PATCH", body: change }));
    },
    /** 저장본 이력. 최근 것부터 온다. */
    async versions(roadmapId: string, signal?: AbortSignal): Promise<RoadmapVersion[]> {
      const value = await client.request<unknown>(`/roadmaps/${encodeURIComponent(roadmapId)}/versions`, { signal });
      if (!Array.isArray(value) || !value.every((row) => isObject(row) && typeof row.version === "number" && Array.isArray(row.items) && Array.isArray(row.activities))) {
        throw invalid("저장본 이력");
      }
      return value as RoadmapVersion[];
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
