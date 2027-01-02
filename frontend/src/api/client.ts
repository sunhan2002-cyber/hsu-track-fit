/**
 * 공통 API client (W1R2-GH-02). 모든 화면은 서버 요청을 이 client로 보낸다.
 *
 * - 서버 오류 본문 `{code, message, requestId, details}`(재겸 계약 week1-v1)를 ApiError로 바꾼다.
 * - 네트워크 실패·시간 초과·해석 불가 응답도 ApiError로 구분한다. 어떤 실패도 성공 값으로 돌려주지 않는다.
 * - 호출한 쪽이 취소(AbortSignal)하면 ApiError가 아니라 AbortError를 던진다. 화면은 이것을 무시한다.
 * - 세션 쿠키(HttpOnly)를 보내도록 credentials: "include"를 쓴다. 쿠키 값은 코드에서 읽지 않는다.
 */

export type ApiErrorKind = "http" | "network" | "timeout" | "invalid_response";

export class ApiError extends Error {
  override readonly name = "ApiError";

  constructor(
    /** 실패 종류. http는 서버가 오류 상태 코드로 답한 경우다. */
    readonly kind: ApiErrorKind,
    /** HTTP 상태 코드. 응답을 받지 못했으면 null. */
    readonly status: number | null,
    /** 서버 오류 코드(SESSION_REQUIRED 등) 또는 client 쪽 코드(NETWORK_ERROR 등). 화면 분기는 이 값으로 한다. */
    readonly code: string,
    message: string,
    /** 서버가 준 요청 ID. 문의·로그 대조용. 응답을 받지 못했으면 null. */
    readonly requestId: string | null,
    readonly details: unknown = null,
  ) {
    super(message);
  }
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RequestOptions = {
  method?: HttpMethod;
  /** 일반 값은 JSON으로 보낸다. FormData는 그대로 보낸다(파일 업로드). */
  body?: unknown;
  signal?: AbortSignal;
  /** 이 요청만의 응답 대기 상한(밀리초). 큰 파일 업로드처럼 오래 걸리는 요청에 쓴다. */
  timeoutMs?: number;
  /** 답이 JSON이 아니라 글이다(CSV 양식). */
  text?: boolean;
};

export type ApiClient = {
  /** `path`는 `/demo/students`처럼 `/api` 뒤의 경로다. */
  request<T>(path: string, options?: RequestOptions): Promise<T>;
  /** 어떤 요청이든 401 SESSION_REQUIRED를 받으면 호출된다(세션 만료 감지). 해제 함수를 돌려준다. */
  onSessionRequired(listener: (error: ApiError) => void): () => void;
};

export type ApiClientOptions = {
  /** 기본 `/api`. 개발 서버는 Vite 프록시, 배포는 같은 주소의 FastAPI가 받는다. */
  baseUrl?: string;
  /** 응답 대기 상한(밀리초). 기본 15초. */
  timeoutMs?: number;
  /** 테스트에서만 바꾼다. */
  fetch?: typeof globalThis.fetch;
};

export const SESSION_REQUIRED = "SESSION_REQUIRED";

/** 화면이 보고 있는 학생과 서버의 현재 학생이 다르다. 저장은 서버가 409로 막고, 받은 자료는 화면이 `studentChanged()`로 거른다. */
export const STUDENT_CHANGED = "STUDENT_CHANGED";
export const studentChanged = () =>
  new ApiError("invalid_response", null, STUDENT_CHANGED, "화면의 학생과 서버의 현재 학생이 달라 자료를 보여 주지 않습니다.", null);

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

function abortError(): Error {
  const error = new Error("요청이 취소되었습니다.");
  error.name = "AbortError";
  return error;
}

type ErrorBody = { code: string; message: string; requestId?: string; details?: unknown };

function isErrorBody(value: unknown): value is ErrorBody {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return typeof body.code === "string" && typeof body.message === "string";
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = options.baseUrl ?? "/api";
  const timeoutMs = options.timeoutMs ?? 15_000;
  const fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const sessionListeners = new Set<(error: ApiError) => void>();

  async function send<T>(path: string, { method = "GET", body, signal, text: plain }: RequestOptions, controller: AbortController) {
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    // 어느 화면을 언제 쓰는지 센다(server/usage.py). 주소의 첫머리만 보내고, 무엇을 보거나 적었는지는 보내지 않는다.
    const headers: Record<string, string> = { Accept: "application/json", "X-Page": globalThis.location?.pathname.slice(1) || "home" };
    if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (controller.signal.aborted) throw timeoutError();
      throw new ApiError(
        "network",
        null,
        "NETWORK_ERROR",
        "서버에 연결하지 못했습니다. 네트워크와 서버 실행 상태를 확인하세요.",
        null,
        error instanceof Error ? error.message : null,
      );
    }

    const headerRequestId = response.headers.get("x-request-id");
    const text = await readText(response, signal, controller);
    if (signal?.aborted) throw abortError();
    if (controller.signal.aborted) throw timeoutError();

    if (!response.ok) {
      const parsed = parseJson(text);
      const error = isErrorBody(parsed)
        ? new ApiError("http", response.status, parsed.code, parsed.message, parsed.requestId ?? headerRequestId, parsed.details ?? null)
        : new ApiError("http", response.status, `HTTP_${response.status}`, fallbackMessage(response.status), headerRequestId);
      if (error.status === 401 && error.code === SESSION_REQUIRED) {
        for (const listener of sessionListeners) listener(error);
      }
      throw error;
    }

    if (plain) return text as T;
    if (text === "") return undefined as T;
    const parsed = parseJson(text);
    if (parsed === INVALID) {
      throw new ApiError("invalid_response", response.status, "INVALID_RESPONSE", "서버 응답을 해석하지 못했습니다.", headerRequestId);
    }
    return parsed as T;
  }

  function timeoutError(limitMs = timeoutMs) {
    return new ApiError("timeout", null, "CLIENT_TIMEOUT", `서버 응답이 ${Math.round(limitMs / 1000)}초 안에 오지 않았습니다.`, null);
  }

  async function readText(response: Response, signal: AbortSignal | undefined, controller: AbortController) {
    try {
      return await response.text();
    } catch {
      if (signal?.aborted) throw abortError();
      if (controller.signal.aborted) throw timeoutError();
      throw new ApiError("network", response.status, "NETWORK_ERROR", "응답을 받는 중 연결이 끊겼습니다.", response.headers.get("x-request-id"));
    }
  }

  return {
    async request<T>(path: string, requestOptions: RequestOptions = {}): Promise<T> {
      const { signal } = requestOptions;
      if (signal?.aborted) throw abortError();
      // 호출한 쪽의 취소와 시간 초과를 하나의 신호로 합친다(AbortSignal.any 미지원 브라우저 대비).
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort, { once: true });
      const limitMs = requestOptions.timeoutMs ?? timeoutMs;
      const timer = setTimeout(() => controller.abort(), limitMs);
      try {
        const value = await send<T>(path, requestOptions, controller);
        // fetch 구현이 취소를 무시하고 늦게 끝나도, 취소된 요청의 값은 돌려주지 않는다.
        if (signal?.aborted) throw abortError();
        return value;
      } catch (error) {
        // 요청별 상한을 쓴 경우 안내 문구의 초도 그 값으로 맞춘다.
        if (limitMs !== timeoutMs && isApiError(error, "CLIENT_TIMEOUT")) throw timeoutError(limitMs);
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      }
    },

    onSessionRequired(listener) {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
  };
}

/** 계약 형식 본문이 없는 오류. 502~504는 대개 개발 프록시·배포 앞단이 API 서버에 닿지 못한 경우다. */
function fallbackMessage(status: number): string {
  if (status === 502 || status === 503 || status === 504) {
    return `API 서버에 연결하지 못했습니다. 서버가 실행 중인지 확인하세요 (HTTP ${status}).`;
  }
  return `요청을 처리하지 못했습니다 (HTTP ${status}).`;
}

const INVALID = Symbol("invalid-json");

function parseJson(text: string): unknown {
  if (text === "") return null;
  try {
    return JSON.parse(text);
  } catch {
    return INVALID;
  }
}

/**
 * 김우영 `createQuestApi(request)`가 받는 요청 함수 모양으로 바꾼다.
 * 사용: `createQuestApi(toPathRequest(api))`. 오류는 ApiError(status·code·requestId)로 온다.
 */
export function toPathRequest(client: ApiClient) {
  return <T,>(path: string, signal: AbortSignal, method: string = "GET", body?: unknown): Promise<T> =>
    client.request<T>(path, { signal, method: method as HttpMethod, body });
}

/** 앱 전체가 같이 쓰는 client. 테스트는 createApiClient로 따로 만든다. */
export const api = createApiClient();
