import { type HttpMethod } from "../../api/client";
import { type QuestApi } from "./contracts";

type Request = <T>(path: string, signal: AbortSignal, method?: HttpMethod, body?: unknown) => Promise<T>;
const pathId = encodeURIComponent;
const courseQuery = (courseId: string) => courseId ? `?courseId=${pathId(courseId)}` : "";

export function createQuestApi(request: Request, scope: AbortSignal, isCurrent: () => boolean): QuestApi {
  async function send<T>(path: string, signal: AbortSignal, method?: HttpMethod, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    function check() {
      if (!isCurrent() || scope.aborted || signal.aborted) {
        throw new DOMException("이전 학생 범위의 요청이 취소되었습니다.", "AbortError");
      }
    }
    check();
    scope.addEventListener("abort", abort);
    signal.addEventListener("abort", abort);
    try {
      const value = await request<T>(path, controller.signal, method, body);
      check();
      return value;
    } catch (error) {
      check();
      throw error;
    } finally {
      scope.removeEventListener("abort", abort);
      signal.removeEventListener("abort", abort);
    }
  }
  return {
    courses: (signal) => send("/courses", signal),
    documents: (id, signal) => send(`/documents${courseQuery(id)}`, signal),
    generationJob: (id, signal) => send(`/jobs/${pathId(id)}`, signal),
    review: (id, signal) => send(`/documents/${pathId(id)}/quests`, signal),
    save: (id, expectedVersion, fields, signal) =>
      send(`/quests/${pathId(id)}`, signal, "PATCH", { ...fields, expectedVersion }),
    approve: (id, expectedVersion, signal) =>
      send(`/quests/${pathId(id)}/approve`, signal, "POST", { expectedVersion }),
    playable: (id, signal) => send(`/courses/${pathId(id)}/quests`, signal),
    submit: (body, signal) => send("/attempts", signal, "POST", body),
    history: (id, signal) => send(`/attempts${courseQuery(id)}`, signal),
    attempt: (id, signal) => send(`/attempts/${pathId(id)}`, signal),
    pages: (id, signal) => send(`/documents/${pathId(id)}`, signal),
  };
}
