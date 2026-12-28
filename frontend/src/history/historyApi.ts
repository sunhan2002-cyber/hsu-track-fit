import { ApiError, isApiError, studentChanged, type ApiClient } from "../api/client";
import type { ActivityValue, CourseValue } from "./records";

/**
 * 학생 이력 API (재겸 계약 `docs/contracts/week2-v1`, W2-JG-02). 이 경로가 없는 서버(그 전 main)도 있다.
 * - `GET /history` → History. 저장한 적이 없으면 version 0의 빈 이력.
 * - `PATCH /history` { expectedVersion, studentId, goal, interests, courses, activities } → History.
 *   전체를 한 번에 바꾼다(일부만 저장되는 경우 없음). version이 다르면 409 VERSION_CONFLICT.
 * 기존 기록은 서버 recordId를 유지하고, 새 기록은 recordId 없이 보낸다.
 *
 * 다른 학생에게 저장되지 않게, 화면이 보고 있는 학생의 ID를 늘 함께 보낸다. 그사이 서버의 학생이 바뀌었으면 409 STUDENT_CHANGED다.
 * 받은 이력도 그 학생 것이 아니면 돌려주지 않는다.
 */
export type CourseRecord = CourseValue & {
  recordId: string;
  /** 서버만 정한다. 화면은 읽기만 하고 보내지 않는다. */
  recognitionStatus: string;
};
export type ActivityRecord = ActivityValue & { recordId: string };

export type History = {
  studentId: string;
  version: number;
  /** 학생이 적은 목표. null이면 적지 않은 것이고, 가상 학생의 기본 목표를 쓴다. */
  goal: string | null;
  interests: string[];
  courses: CourseRecord[];
  activities: ActivityRecord[];
};

export type HistoryChange = {
  expectedVersion: number;
  goal: string | null;
  interests: string[];
  courses: (CourseValue & { recordId?: string })[];
  activities: (ActivityValue & { recordId?: string })[];
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isText = (value: unknown) => typeof value === "string";

function history(value: unknown): History {
  const valid =
    isObject(value) &&
    isText(value.studentId) &&
    Number.isInteger(value.version) &&
    (value.goal === null || isText(value.goal)) &&
    Array.isArray(value.interests) &&
    value.interests.every(isText) &&
    Array.isArray(value.courses) &&
    value.courses.every(
      (course) =>
        isObject(course) &&
        [course.recordId, course.term, course.courseCode, course.title, course.status, course.recognitionStatus].every(isText) &&
        typeof course.credits === "number",
    ) &&
    Array.isArray(value.activities) &&
    value.activities.every((activity) => isObject(activity) && [activity.recordId, activity.type, activity.title].every(isText));
  if (!valid) throw new ApiError("invalid_response", null, "INVALID_RESPONSE", "서버의 이력 응답 형식이 계약과 다릅니다.", null);
  return value as unknown as History;
}

export function createHistoryApi(client: ApiClient, studentId: string) {
  const own = (value: unknown) => {
    const mine = history(value);
    if (mine.studentId !== studentId) throw studentChanged();
    return mine;
  };
  return {
    /** 저장된 이력. 서버에 이력 기능이 없으면 null(없는 경로 404 NOT_FOUND). 다른 실패는 그대로 던진다. */
    async get(signal?: AbortSignal): Promise<History | null> {
      try {
        return own(await client.request<unknown>("/history", { signal }));
      } catch (error) {
        if (isApiError(error, "NOT_FOUND")) return null;
        throw error;
      }
    },
    async save(change: HistoryChange, signal?: AbortSignal): Promise<History> {
      return own(await client.request<unknown>("/history", { method: "PATCH", body: { ...change, studentId }, signal }));
    },
  };
}
