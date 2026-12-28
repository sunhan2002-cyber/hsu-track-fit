/**
 * 테스트 전용 가짜 서버 응답. 실제 서버 검증을 대신하지 않는다.
 * 응답 모양은 재겸 서버(PR #3 0d74bcb)를 실제로 호출해 확인한 값에 맞췄다.
 */
import { act } from "@testing-library/react";
import { createApiClient } from "../api/client";
import type { Student } from "../session/sessionApi";

export type FakeRequest = { method: string; path: string; body: unknown; signal: AbortSignal | null };
export type Handler = (request: FakeRequest) => Response | Promise<Response>;

export function json(status: number, body: unknown, requestId = `req-${status}`): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "x-request-id": requestId },
  });
}

export function apiError(status: number, code: string, message: string, requestId = `req-${code}`): Response {
  return json(status, { code, message, requestId, details: null }, requestId);
}

export const sessionRequired = () => apiError(401, "SESSION_REQUIRED", "가상 세션을 먼저 시작하세요.", "req-401");

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** 화면이 다시 그려지기 전에 두 번 눌린 경우. fireEvent를 두 번 쓰면 첫 클릭 뒤 버튼이 비활성으로 바뀌어 이중 클릭이 되지 않는다. */
export function doubleClick(button: HTMLElement) {
  act(() => {
    button.click();
    button.click();
  });
}

/** 실제 서버 seed(data/academic)의 합성 학생과 같은 값. */
export const students: Record<"noGoal" | "withGoal", Student> = {
  noGoal: {
    studentId: "SYN-STU-01",
    cohortYear: 2026,
    term: "2026-2",
    collegeId: "SYN-COLLEGE-01",
    trackIds: [],
    goal: null,
    isSynthetic: true,
    year: 1,
  },
  withGoal: {
    studentId: "SYN-STU-02",
    cohortYear: 2024,
    term: "2026-2",
    collegeId: "SYN-COLLEGE-02",
    trackIds: ["SYN-TRACK-01", "SYN-TRACK-02"],
    goal: "웹 서비스 개발 탐색",
    isSynthetic: true,
    year: 3,
  },
};

/**
 * `"METHOD /path"` 별 처리 함수로 가짜 fetch를 만든다. 등록되지 않은 경로는 404 NOT_FOUND.
 * 가짜 fetch는 AbortSignal을 무시한다(취소가 늦게 먹히는 최악의 경우를 재현).
 */
export function createFakeServer(routes: Record<string, Handler>, options: { timeoutMs?: number } = {}) {
  const calls: FakeRequest[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname.replace(/^\/api/, "") + url.search;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    const request = { method, path, body, signal: init?.signal ?? null };
    calls.push(request);
    const handler = routes[`${method} ${path}`];
    return handler ? handler(request) : apiError(404, "NOT_FOUND", "없는 API 경로입니다.");
  };
  const api = createApiClient({ fetch: fetch as typeof globalThis.fetch, timeoutMs: options.timeoutMs });
  const count = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).length;
  return { api, calls, count, routes };
}
