import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, json, students, type Handler } from "../test/fakeServer";
import type { Advice } from "./advice";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const A = { ...students.noGoal, isSynthetic: false, username: "user1" };
const B = { ...students.withGoal, isSynthetic: false, username: "user2" };
const source = { kind: "official" as const, label: "2026-2 강의계획서", checkedOn: "2026-12-30" };
const advice: Advice = {
  mode: "ai", summary: "시험 비중이 낮은 데이터 과목을 골랐습니다.", notice: null, usage: { inputTokens: 1800, outputTokens: 200 },
  remainingToday: 9, candidates: 24, evaluationNote: "평가 비율은 강의계획서에 적힌 값입니다.",
  picks: [
    { type: "course", reason: "시험이 없고 과제로 평가합니다.", program: null,
      course: { id: "course:V024001", courseId: "V024001", title: "데이터 시각화", kind: "major", term: "2026-2", offering: "past", tags: [], reason: "", source,
        credits: 3, category: "major_elective", otherTrack: false, evaluation: "시험 20% · 과제 50% · 출석 30%" } },
    { type: "program", reason: "데이터 분석을 직접 해 봅니다.", course: null,
      program: { id: "P1", title: "데이터 분석 캠프", organizer: "한성대학교", tags: [], eligibility: "unknown", application: null,
        source: { ...source, label: "학교 공고", url: "https://hsportal.hansung.ac.kr/ko/program/all/view/1" } } },
  ],
};

function open(answer: Handler = () => json(200, advice), { student = A, path = "/recommendations" } = {}) {
  let signedIn = true;
  const server = createFakeServer({
    "GET /demo/sessions/current": () => (signedIn ? json(200, { student, scopeId: "ask-test" }) : apiError(401, "SESSION_REQUIRED", "세션 없음")),
    "GET /students/me": () => json(200, student),
    "GET /catalog": () => json(200, { courses: [], rules: [], calendar: [] }),
    "GET /roadmaps": () => json(200, []),
    "POST /auth/logout": () => { signedIn = false; return json(200, {}); },
    "POST /advice": answer,
  });
  const router = createMemoryRouter(buildRoutes({ api: server.api, labEnabled: false }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return { server, router, bodies: () => server.calls.filter((call) => call.path === "/advice").map((call) => call.body) };
}
const box = async () => within(await screen.findByRole("form", { name: "물어보기" }));
const write = async (text: string) => fireEvent.change((await box()).getByLabelText("원하는 것 적기"), { target: { value: text } });
const press = async (name: string | RegExp) => fireEvent.click((await box()).getByRole("button", { name }));

it("첫 화면에서 물으면 질문과 고른 조건을 한 번만 보내고, 추천 화면에서 이유와 시험 비중을 보여 준다", async () => {
  const { bodies, router } = open(undefined, { path: "/" });
  expect((await box()).getByRole("button", { name: "AI에게 물어보기" }).hasAttribute("disabled")).toBe(true);
  await write("  데이터 분석 과목  ");
  await press("조건 고르기");
  fireEvent.click(screen.getByLabelText("시험 비중이 낮은 과목"));
  fireEvent.click(screen.getByLabelText("전공"));
  const form = screen.getByRole("form", { name: "물어보기" });
  fireEvent.submit(form);
  fireEvent.submit(form); // 두 번 눌러도 한 번만 묻는다
  await waitFor(() => expect(router.state.location.pathname).toBe("/recommendations"));
  const result = within(await screen.findByTestId("advice-result"));
  expect(bodies()).toEqual([{ studentId: A.studentId, text: "데이터 분석 과목", goals: ["no_exam"], focus: "major", useAi: true }]);
  expect(result.getByText("데이터 분석 과목 · 시험 비중이 낮은 과목 · 전공")).toBeTruthy();
  expect(result.getByText("전공선택 · 3학점 · V024001")).toBeTruthy();
  expect(result.getByText("시험이 없고 과제로 평가합니다.")).toBeTruthy();
  expect(result.getByText("20%").parentElement!.textContent).toBe("시험 비중 20%");
  expect(result.getByText("평가 비율: 시험 20% · 과제 50% · 출석 30%")).toBeTruthy();
  expect(result.getByText(/오늘 AI를 9번 더 쓸 수 있습니다/)).toBeTruthy();
});

it("답에서 담은 과목은 저장하지 않은 채 '내 계획'에 모이고, 화면을 옮겨도 남으며 뺄 수 있다", async () => {
  const { server, router } = open();
  await write("데이터 분석");
  await press("AI에게 물어보기");
  const result = within(await screen.findByTestId("advice-result"));
  fireEvent.click(result.getByRole("button", { name: "데이터 시각화 담기" }));
  fireEvent.click(result.getByRole("button", { name: "데이터 분석 캠프 담기" }));
  expect(result.getByRole("button", { name: "데이터 시각화 담았어요" }).getAttribute("aria-pressed")).toBe("true");
  await router.navigate("/mypage");
  const kept = within(await screen.findByRole("region", { name: "담아 둔 추천 2개" }));
  expect(kept.getByText("전공 · 아직 저장 전")).toBeTruthy();
  expect(kept.getByText("비교과 · 아직 저장 전")).toBeTruthy();
  fireEvent.click(kept.getByRole("button", { name: "데이터 분석 캠프 빼기" }));
  expect(await screen.findByRole("region", { name: "담아 둔 추천 1개" })).toBeTruthy();
  expect(server.calls.filter((call) => call.method !== "GET" && call.path !== "/advice")).toEqual([]);
});

it("AI 없이 조건만으로 찾을 수 있고, 조건은 다섯 개까지 고르며, 같은 질문에 조건을 더해 다시 찾는다", async () => {
  const { bodies } = open(() => json(200, { ...advice, mode: "rules", usage: null }));
  await press("조건 고르기");
  const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
  for (const choice of boxes.slice(0, 5)) fireEvent.click(choice);
  expect(boxes[5].disabled).toBe(true);
  await press("AI 없이 바로 찾기");
  expect((await screen.findByTestId("advice-result")).dataset.mode).toBe("rules");
  expect(screen.queryByText(/오늘 AI를/)).toBeNull();
  expect(bodies()).toEqual([{ studentId: A.studentId, text: "", goals: ["easy", "no_exam", "light_work", "presentation", "writing"], focus: "any", useAi: false }]);
  fireEvent.click(within(screen.getByRole("group", { name: "이 질문에 조건 더하기" })).getByRole("button", { name: "교양에서만" }));
  await waitFor(() => expect(screen.getAllByTestId("advice-result")).toHaveLength(2)); // 앞의 답도 그대로 남는다
  expect(bodies()[1]).toMatchObject({ goals: ["easy", "no_exam", "light_work", "presentation", "writing"], focus: "general", useAi: false });
});

it("Enter로 보내되, 한글을 조합하는 중의 Enter와 Shift+Enter로는 보내지 않는다", async () => {
  const { bodies } = open();
  await write("발표 수업");
  const field = (await box()).getByLabelText("원하는 것 적기");
  fireEvent.keyDown(field, { key: "Enter", isComposing: true });
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  expect(bodies()).toHaveLength(0);
  fireEvent.keyDown(field, { key: "Enter" });
  await screen.findByTestId("advice-result");
  expect(bodies()).toHaveLength(1);
});

it("실패하면 앞의 답을 남겨 두고 오류를 알리며, 같은 질문으로 다시 물을 수 있다", async () => {
  let fail = false;
  const { bodies } = open(() => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : json(200, advice)));
  await write("데이터 분석");
  await press("AI에게 물어보기");
  await screen.findByTestId("advice-result");
  fail = true;
  await write("발표 수업");
  await press("AI에게 물어보기");
  const alert = (await screen.findByText("추천을 받지 못했습니다")).closest<HTMLElement>("[role=alert]")!;
  expect(screen.getByTestId("advice-result").textContent).toContain("데이터 시각화");
  fail = false;
  fireEvent.click(within(alert).getByRole("button", { name: "다시 묻기" }));
  await waitFor(() => expect(screen.getAllByTestId("advice-result")).toHaveLength(2));
  expect(bodies()[2]).toEqual(bodies()[1]);
});

it("지난 상담은 같은 학생에게만 보이고, 다시 열 때 AI를 부르지 않으며, 로그아웃하면 지운다", async () => {
  open();
  await write("데이터 분석");
  await press("AI에게 물어보기");
  await screen.findByTestId("advice-result");
  cleanup();

  open(undefined, { student: B });
  await box();
  expect(screen.queryByRole("heading", { name: "지난 상담" })).toBeNull();
  cleanup();

  const again = open();
  fireEvent.click(await screen.findByRole("button", { name: /^데이터 분석/ }));
  expect((await screen.findByTestId("advice-result")).textContent).toContain("데이터 시각화");
  expect(again.bodies()).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
  await waitFor(() => expect(screen.queryByTestId("advice-result")).toBeNull());
  expect(localStorage.length).toBe(0);
});
