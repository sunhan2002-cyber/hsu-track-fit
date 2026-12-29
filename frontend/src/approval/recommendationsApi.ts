import { ApiError, isApiError, studentChanged, type ApiClient } from "../api/client";
import { loadDemoRecommendations } from "../features/recommendations/data";
import type { RecommendationBasis } from "../features/recommendations/graduation";
import type { CourseCandidate, Profile, RecommendationData } from "../features/recommendations/model";

/**
 * 추천 조회 (재겸 계약 `docs/contracts/week2-v1`, `GET /recommendations`). 조회만 하며 아무것도 저장하지 않는다.
 * 과목 순위는 원광 엔진이, 부족한 졸업 요건은 선한 졸업 점검이 정한다. 화면은 받은 값을 그대로 넘긴다.
 * unavailable: 이 조회가 아직 없는 서버(week2-v1 전)를 화면이 부르는 이름.
 */
export type EngineStatus = "unavailable" | "not_connected" | "ready" | "failed" | (string & {});
/** 과목 순위를 낼 엔진이 아직 없는 상태. 합성 표본은 이때, 보는 사람이 켰을 때만 쓴다. */
export const awaitsEngine = (status: EngineStatus | undefined) => status === "unavailable" || status === "not_connected";
/** ruleId: 이 과목이 채우는 졸업 요건. graduation의 ruleId와 같다. */
export type Candidate = CourseCandidate & { ruleId?: string | null };
/** basis는 서버가 이 추천을 계산한 입력의 version이다. 추천 API가 있는 서버에서만 온다. */
export type Recommendation = Omit<RecommendationData, "courses"> & {
  courses: readonly Candidate[];
  basis?: RecommendationBasis;
  engineStatus?: EngineStatus;
};
export type LoadRecommendation = (profile: Profile, signal: AbortSignal) => Promise<Recommendation>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const areText = (...values: unknown[]) => values.every((value) => typeof value === "string");
const isSource = (value: unknown) => isObject(value) && areText(value.label, value.checkedOn, value.kind);
const isCourse = (value: unknown) =>
  isObject(value) &&
  areText(value.id, value.courseId, value.title, value.kind, value.term, value.offering, value.reason) &&
  Array.isArray(value.tags) &&
  isSource(value.source);
const isRequirement = (value: unknown) =>
  isObject(value) &&
  areText(value.ruleId, value.area, value.status, value.explanation) &&
  (value.remainingCredits === null || typeof value.remainingCredits === "number") &&
  (value.source == null || isSource(value.source));

function recommendation(value: unknown): Recommendation & Required<Pick<Recommendation, "basis" | "engineStatus">> {
  const valid =
    isObject(value) &&
    isObject(value.basis) &&
    areText(value.basis.studentId, value.engineStatus, value.kind) &&
    Number.isInteger(value.basis.historyVersion) &&
    Array.isArray(value.courses) &&
    value.courses.every(isCourse) &&
    Array.isArray(value.graduation) &&
    value.graduation.every(isRequirement);
  if (!valid) throw new ApiError("invalid_response", null, "INVALID_RESPONSE", "서버의 추천 응답 형식이 계약과 다릅니다.", null);
  return value as ReturnType<typeof recommendation>;
}

async function forStudent(client: ApiClient, studentId: string, signal: AbortSignal): Promise<Recommendation> {
  let body: unknown;
  try {
    body = await client.request<unknown>("/recommendations", { signal });
  } catch (error) {
    if (isApiError(error, "NOT_FOUND")) return { engineStatus: "unavailable", kind: "synthetic", observed: [], courses: [], graduation: null };
    throw error;
  }
  const data = recommendation(body);
  if (data.basis.studentId !== studentId) throw studentChanged();
  // 저장 이력의 역량은 화면이 더하고 학생이 뺄 수 있으므로, 서버가 함께 준 observed는 쓰지 않는다.
  return { ...data, observed: [] };
}

/**
 * 추천 화면이 쓰는 불러오기. 기본은 지금 학생으로 서버에 조회한 결과뿐이다.
 * withSamples: 엔진이 연결되기 전에 화면을 확인하려고 보는 사람이 켰을 때만 우영 합성 표본 과목을 더한다. 엔진이 답하거나 실패하면 섞지 않는다.
 */
export function createRecommendationLoader(client: ApiClient, withSamples = false): LoadRecommendation {
  return async (profile, signal) => {
    const data = await forStudent(client, profile.studentId, signal);
    if (!withSamples || !awaitsEngine(data.engineStatus)) return data;
    const samples = (await loadDemoRecommendations(profile, signal)).courses;
    const listed = new Set(data.courses.map((course) => course.courseId));
    return { ...data, courses: [...data.courses, ...samples.filter((sample) => !listed.has(sample.courseId))] };
  };
}
