import { describe, expect, it, vi } from "vitest";
import { apiError, createFakeServer, deferred, json, sessionRequired } from "../test/fakeServer";
import { ApiError, createApiClient, isAbortError, toPathRequest } from "./client";

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("실패해야 하는 요청이 성공했습니다");
}

describe("공통 API client (W1R2-GH-02)", () => {
  it("쿠키를 보내도록 credentials=include, JSON 본문과 Content-Type을 붙인다", async () => {
    const fetch = vi.fn(async () => json(201, { ok: true }));
    const api = createApiClient({ fetch: fetch as unknown as typeof globalThis.fetch });
    expect(await api.request("/demo/sessions", { method: "POST", body: { studentId: "SYN-STU-01" } })).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/demo/sessions");
    expect(init.credentials).toBe("include");
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"studentId":"SYN-STU-01"}');
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("요청마다 지금 화면의 주소를 알리고, 주소 뒤에 붙은 값은 보내지 않는다", async () => {
    const fetch = vi.fn(async () => json(200, {}));
    const api = createApiClient({ fetch: fetch as unknown as typeof globalThis.fetch });
    const before = window.location.href;
    for (const url of ["/", "/roadmap?note=secret#graduation", "/lab/input"]) {
      window.history.replaceState(null, "", url);
      await api.request("/health");
    }
    window.history.replaceState(null, "", before);
    const pages = fetch.mock.calls.map((call) => ((call as unknown as [string, RequestInit])[1].headers as Record<string, string>)["X-Page"]);
    expect(pages).toEqual(["home", "roadmap", "lab/input"]);
  });

  it("서버 오류 본문을 code·message·requestId·status가 있는 ApiError로 바꾼다", async () => {
    const server = createFakeServer({
      "POST /demo/sessions": () => apiError(400, "UNKNOWN_STUDENT", "선택할 수 없는 가상 학생입니다.", "req-abc"),
    });
    const error = await caught(server.api.request("/demo/sessions", { method: "POST", body: { studentId: "x" } }));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: "http", status: 400, code: "UNKNOWN_STUDENT", requestId: "req-abc" });
    expect((error as ApiError).message).toBe("선택할 수 없는 가상 학생입니다.");
  });

  it("계약 형식이 아닌 오류(프록시 502 HTML 등)도 성공으로 넘기지 않는다", async () => {
    const fetch = async () => new Response("<html>Bad Gateway</html>", { status: 502, headers: { "x-request-id": "edge-1" } });
    const api = createApiClient({ fetch });
    const error = await caught(api.request("/health"));
    expect(error).toMatchObject({ kind: "http", status: 502, code: "HTTP_502", requestId: "edge-1" });
    expect((error as ApiError).message).toContain("API 서버에 연결하지 못했습니다");
  });

  it("204 응답은 undefined, 해석할 수 없는 성공 응답은 INVALID_RESPONSE", async () => {
    const server = createFakeServer({
      "DELETE /documents/D1": () => new Response(null, { status: 204 }),
      "GET /broken": () => new Response("{not json", { status: 200 }),
    });
    expect(await server.api.request("/documents/D1", { method: "DELETE" })).toBeUndefined();
    expect(await caught(server.api.request("/broken"))).toMatchObject({ kind: "invalid_response", code: "INVALID_RESPONSE" });
  });

  it("네트워크 실패는 NETWORK_ERROR(status 없음)다", async () => {
    const api = createApiClient({ fetch: async () => Promise.reject(new TypeError("Failed to fetch")) });
    expect(await caught(api.request("/demo/sessions/current"))).toMatchObject({
      kind: "network",
      status: null,
      code: "NETWORK_ERROR",
      requestId: null,
    });
  });

  it("응답이 상한 안에 오지 않으면 CLIENT_TIMEOUT으로 끝낸다", async () => {
    const fetch = (_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_ok, fail) => init?.signal?.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError"))));
    const api = createApiClient({ fetch, timeoutMs: 20 });
    expect(await caught(api.request("/slow"))).toMatchObject({ kind: "timeout", code: "CLIENT_TIMEOUT" });
  });

  it("요청별 상한(timeoutMs)을 주면 그 요청만 그 시간까지 기다리고, 넘기면 CLIENT_TIMEOUT으로 끝낸다", async () => {
    const fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => resolve(new Response("{\"ok\":true}", { status: 200 })), 60);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("aborted", "AbortError"));
        });
      }),
    );
    const api = createApiClient({ fetch, timeoutMs: 20 });
    expect(await api.request("/upload", { timeoutMs: 200 })).toEqual({ ok: true }); // 기본 20ms였다면 시간 초과
    const error = await caught(api.request("/upload", { timeoutMs: 30 }));
    expect(error).toMatchObject({ kind: "timeout", code: "CLIENT_TIMEOUT" });
  });

  it("호출한 쪽이 취소하면, fetch가 취소를 무시하고 늦게 끝나도 값 대신 AbortError를 던진다", async () => {
    const late = deferred<Response>();
    const server = createFakeServer({ "GET /students/me": () => late.promise });
    const controller = new AbortController();
    const pending = server.api.request("/students/me", { signal: controller.signal });
    controller.abort();
    late.resolve(json(200, { studentId: "SYN-STU-01" }));
    const error = await caught(pending);
    expect(isAbortError(error)).toBe(true);
    expect(error).not.toBeInstanceOf(ApiError);
  });

  it("401 SESSION_REQUIRED를 받으면 세션 만료 리스너를 부르고, 해제하면 더 부르지 않는다", async () => {
    const server = createFakeServer({ "GET /students/me": sessionRequired, "GET /other": () => apiError(401, "OTHER_401", "x") });
    const listener = vi.fn();
    const off = server.api.onSessionRequired(listener);
    await caught(server.api.request("/students/me"));
    await caught(server.api.request("/other"));
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    await caught(server.api.request("/students/me"));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("toPathRequest는 김우영 createQuestApi의 (path, signal, method, body) 모양으로 같은 client를 쓴다", async () => {
    const server = createFakeServer({ "PATCH /quests/Q1": ({ body }) => json(200, { echoed: body }) });
    const request = toPathRequest(server.api);
    const value = await request("/quests/Q1", new AbortController().signal, "PATCH", { expectedVersion: 2 });
    expect(value).toEqual({ echoed: { expectedVersion: 2 } });
  });
});
