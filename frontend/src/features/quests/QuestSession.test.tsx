import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it } from "vitest";
import { buildRoutes } from "../../app/router";
import { createFakeServer, deferred, json, sessionRequired, students } from "../../test/fakeServer";
import { applySelection } from "./selection";

afterEach(cleanup);

const question = {
  questId: "Q1", version: 2, courseId: "C1", documentId: "D1", prompt: "학생 A 문항",
  options: [{ optionId: "O1", text: "첫째" }],
};
const attempt = {
  ...question, questVersion: 2, attemptId: "A1", attemptNumber: 1, isLatest: true,
  selectedOptionId: "O1", correctOptionId: "O1", isCorrect: true, feedback: "해설",
  sources: [], submittedAt: "2026-12-17T00:00:00Z",
};

function setup(path: string, scopeId?: string) {
  const scope = { student: students.noGoal, hasRecords: true, expired: false, scopeId };
  const server = createFakeServer({
    "GET /demo/sessions/current": () => scope.expired ? sessionRequired() : json(200, { student: scope.student, scopeId: scope.scopeId }),
    "GET /courses": () => json(200, [{ courseId: "C1", title: "과목" }]),
    "GET /attempts": () => json(200, scope.hasRecords ? [attempt] : []),
    "GET /courses/C1/quests": () => json(200, scope.hasRecords ? [question] : []),
    "GET /documents?courseId=C1": () => json(200, scope.hasRecords
      ? [{ documentId: "D1", courseId: "C1", filename: "a.pdf", status: "ready" }] : []),
    "GET /documents/D1/quests": () => json(200, [{
      ...question, objective: "목표", explanation: "해설", correctOptionId: "O1",
      sources: [], status: "draft", validationErrors: [],
    }]),
  });
  return {
    server, scope,
    ...render(<RouterProvider router={createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), {
      initialEntries: [path],
    })} />),
  };
}

it("복귀 때 기존 기록을 숨기고 취소를 무시한 이전 학생 조회를 버린다", async () => {
  const pending = deferred<Response>();
  const { server, scope } = setup("/results");
  server.routes["GET /attempts"] = () => scope.hasRecords ? pending.promise : json(200, []);
  await waitFor(() => expect(server.count("GET", "/attempts")).toBe(1));
  scope.student = students.withGoal;
  scope.hasRecords = false;
  fireEvent.focus(window);
  await screen.findByText("저장된 풀이 기록이 없습니다.");
  expect(server.calls.find((call) => call.path === "/attempts")?.signal?.aborted).toBe(true);
  await act(async () => pending.resolve(json(200, [attempt])));
  expect(screen.queryByText(attempt.prompt)).toBeNull();

  scope.student = students.noGoal;
  scope.hasRecords = true;
  server.routes["GET /attempts"] = () => json(200, [attempt]);
  fireEvent.focus(window);
  expect(await screen.findByText(attempt.prompt)).toBeTruthy();
});

it("학적이 같은 새 소유자의 쿠키로 돌아와도 예전 결과를 지운다", async () => {
  const { scope } = setup("/results");
  await screen.findByText(attempt.prompt);
  scope.hasRecords = false;
  fireEvent.focus(window);
  expect(screen.queryByText(attempt.prompt)).toBeNull();
  await screen.findByText("저장된 풀이 기록이 없습니다.");
});

it("공통 401로 만료되면 기존 결과를 지우고 세션 시작 경로를 표시한다", async () => {
  const { scope } = setup("/results");
  await screen.findByText(attempt.prompt);
  scope.expired = true;
  fireEvent.focus(window);
  await screen.findByText("세션이 만료되었거나 끝났습니다.");
  expect(screen.queryByText(attempt.prompt)).toBeNull();
});

it.each(["submit", "save"] as const)("학생 전환 후 지연된 %s 응답을 적용하지 않는다", async (kind) => {
  const pending = deferred<Response>();
  const submit = kind === "submit";
  const { server, scope } = setup(submit ? "/quests?mode=play&courseId=C1" : "/quests?courseId=C1&documentId=D1&questId=Q1");
  const endpoint = submit ? "POST /attempts" : "PATCH /quests/Q1";
  server.routes[endpoint] = () => pending.promise;
  if (submit) fireEvent.click(await screen.findByRole("radio", { name: "첫째" }), { detail: 1 });
  else fireEvent.change(await screen.findByRole("textbox", { name: "문제" }), { target: { value: "이전 학생 편집" } });
  fireEvent.click(screen.getByRole("button", { name: submit ? "답안 제출" : "수정 저장" }));
  const sent = server.calls.find((call) => `${call.method} ${call.path}` === endpoint);
  expect(sent).toBeTruthy();

  scope.student = students.withGoal;
  scope.hasRecords = false;
  fireEvent.focus(window);
  await screen.findByText(submit ? "승인된 문항이 없습니다. 검수에서 문항을 승인하세요." : "이 과목의 자료가 없습니다.", { exact: false });
  expect(sent?.signal?.aborted).toBe(true);
  await act(async () => pending.resolve(json(submit ? 201 : 200, submit ? attempt : { ...question, version: 3 })));
  expect(screen.queryByRole("link", { name: "채점 결과 보기" })).toBeNull();
  expect(screen.queryByText("변경을 저장했습니다.")).toBeNull();
});

it.each([[409, "VERSION_CONFLICT"], [422, "QUEST_INVALID"]] as const)(
  "공통 client의 HTTP %s 상세 정보와 편집 내용을 유지한다", async (status, code) => {
    const { server } = setup("/quests?courseId=C1&documentId=D1&questId=Q1");
    server.routes["PATCH /quests/Q1"] = () => json(status, {
      code, message: "서버에서 저장을 거부했습니다.", requestId: "req-review", details: { expectedVersion: 2 },
    });
    const input = await screen.findByRole("textbox", { name: "문제" }) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "저장 실패 후 보존할 내용" } });
    fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(code);
    expect(alert.textContent).toContain("req-review");
    expect(input.value).toBe("저장 실패 후 보존할 내용");
  },
);

it("공통 선택 명령은 현재 문항과 버전의 선지만 전달한다", () => {
  const event = { questId: "Q1", version: 2, optionId: "O1", inputMode: "voice" as const };
  const delivered: unknown[] = [];
  const accept = (selection: unknown) => delivered.push(selection);
  applySelection(question, { ...event, version: 1 }, accept);
  applySelection(question, { ...event, optionId: "unknown" }, accept);
  applySelection(question, event, accept);
  expect(delivered).toEqual([event]);
});

const editPath = "/quests?courseId=C1&documentId=D1&questId=Q1";

it("확인된 같은 세션 범위로 복귀하면 편집을 유지한다", async () => {
  const { server } = setup(editPath, "scope-a");
  fireEvent.change(await screen.findByRole("textbox", { name: "문제" }), { target: { value: "저장 전 문장" } });
  const check = deferred<Response>();
  server.routes["GET /demo/sessions/current"] = () => check.promise;
  fireEvent.focus(window);
  await act(async () => check.resolve(json(200, { student: students.noGoal, scopeId: "scope-a" })));
  expect((await screen.findByRole("textbox", { name: "문제" }) as HTMLTextAreaElement).value).toBe("저장 전 문장");
});

it("확인된 같은 세션 범위에서는 선택한 답을 유지한다", async () => {
  const { server } = setup("/quests?mode=play&courseId=C1", "scope-a");
  fireEvent.click(await screen.findByRole("radio", { name: "첫째" }), { detail: 1 });
  const check = deferred<Response>();
  server.routes["GET /demo/sessions/current"] = () => check.promise;
  fireEvent.focus(window);
  await act(async () => check.resolve(json(200, { student: students.noGoal, scopeId: "scope-a" })));
  expect((await screen.findByRole("radio", { name: "첫째" }) as HTMLInputElement).checked).toBe(true);
});

it("같은 학생이어도 다른 범위 표식이면 편집과 이전 조회를 폐기한다", async () => {
  const { scope } = setup(editPath, "scope-a");
  fireEvent.change(await screen.findByRole("textbox", { name: "문제" }), { target: { value: "이전 소유자 편집" } });
  scope.scopeId = "scope-b";
  scope.hasRecords = false;
  fireEvent.focus(window);
  await screen.findByText(/이 과목의 자료가 없습니다/);
  expect(screen.queryByDisplayValue("이전 소유자 편집")).toBeNull();
});

it("같은 범위를 확인하기 전에는 기록을 숨기고, 확인 실패 후 재시도해 편집을 복구한다", async () => {
  const { server } = setup(editPath, "scope-a");
  fireEvent.change(await screen.findByRole("textbox", { name: "문제" }), { target: { value: "보존할 입력" } });
  const check = deferred<Response>();
  server.routes["GET /demo/sessions/current"] = () => check.promise;
  fireEvent.focus(window);
  expect(screen.queryByRole("textbox", { name: "문제" })).toBeNull();
  await act(async () => check.reject(new TypeError("offline")));
  const failure = within(await screen.findByRole("alert"));
  expect(screen.queryByRole("textbox", { name: "문제" })).toBeNull();
  server.routes["GET /demo/sessions/current"] = () => json(200, { student: students.noGoal, scopeId: "scope-a" });
  fireEvent.click(failure.getByRole("button", { name: "다시 불러오기" }));
  expect((await screen.findByRole("textbox", { name: "문제" }) as HTMLTextAreaElement).value).toBe("보존할 입력");
});
