import { RequestError, type QuestApi, type Student } from "./contracts";

type Request = <T>(path: string, signal: AbortSignal, method?: string, body?: unknown) => Promise<T>;
const pathId = encodeURIComponent;
const courseQuery = (courseId: string) => courseId ? `?courseId=${pathId(courseId)}` : "";

// GH-02 공통 클라이언트가 준비되면 이 어댑터에 공통 요청 함수를 주입한다.
export function createQuestApi(request: Request): QuestApi {
  return {
    courses: (signal) => request("/courses", signal),
    documents: (id, signal) => request(`/documents${courseQuery(id)}`, signal),
    generationJob: (id, signal) => request(`/jobs/${pathId(id)}`, signal),
    review: (id, signal) => request(`/documents/${pathId(id)}/quests`, signal),
    save: (id, expectedVersion, fields, signal) =>
      request(`/quests/${pathId(id)}`, signal, "PATCH", { ...fields, expectedVersion }),
    approve: (id, expectedVersion, signal) =>
      request(`/quests/${pathId(id)}/approve`, signal, "POST", { expectedVersion }),
    playable: (id, signal) => request(`/courses/${pathId(id)}/quests`, signal),
    submit: (body, signal) => request("/attempts", signal, "POST", body),
    history: (id, signal) => request(`/attempts${courseQuery(id)}`, signal),
    attempt: (id, signal) => request(`/attempts/${pathId(id)}`, signal),
    pages: (id, signal) => request(`/documents/${pathId(id)}`, signal),
  };
}

async function sameOrigin<T>(path: string, signal: AbortSignal, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new RequestError(response.status, data?.code ?? "HTTP_ERROR", data?.message ?? "요청을 처리하지 못했습니다.");
  }
  return response.json();
}

export const questApi = createQuestApi(sameOrigin);

// 임시 화면 진입점. 세션의 발급·저장·복원은 기존 서버 쿠키 계약에 위임한다.
export const demoSession = {
  students: (signal: AbortSignal) => sameOrigin<Student[]>("/demo/students", signal),
  current: (signal: AbortSignal) => sameOrigin<{ student: Student }>("/demo/sessions/current", signal),
  start: (studentId: string, signal: AbortSignal) =>
    sameOrigin<{ student: Student }>("/demo/sessions", signal, "POST", { studentId }),
};
