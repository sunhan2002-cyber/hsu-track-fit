import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, json, sessionRequired, students } from "../test/fakeServer";

afterEach(cleanup);
beforeEach(() => sessionStorage.clear());

const student = { ...students.noGoal, isSynthetic: false };
const preview = {
  token: "preview-test",
  grades: { summary: { gpa: 4.5, earnedCredits: 3 }, courses: [
    { term: "2026-1", courseCode: "SYN-A", title: "합성 이수", credits: 3, grade: "A+", status: "completed" },
    { term: "2026-2", courseCode: "SYN-B", title: "합성 수강", credits: 3, grade: null, status: "registered" },
  ] },
  points: null,
};

function open(school: () => Response) {
  let active = false, version = 0;
  const none = () => apiError(404, "NOT_FOUND", "없음");
  const server = createFakeServer({
    "GET /auth/profile-options": () => json(200, { colleges: ["IT공과대학"], tracks: [] }),
    "GET /demo/sessions/current": () => (active ? json(200, { student, scopeId: "own" }) : sessionRequired()),
    "POST /auth/register": () => { active = true; return json(201, { student, scopeId: "own" }); },
    "POST /auth/login": () => { active = true; return json(200, { student, scopeId: "own" }); },
    "POST /school-records/preview": school,
    "POST /school-records/apply": () => { version = 1; return json(200, { status: "ready" }); },
    "GET /history": () => json(200, { studentId: student.studentId, version, goal: null, interests: [], activities: [], courses: version ? preview.grades.courses : [] }),
    "GET /students/me": () => json(200, student), "GET /school-records": none, "GET /graduation": none, "GET /roadmaps": none, "GET /recommendations": none, "POST /graduation/check": none,
  });
  // 가입하면 로그인 틀에서 안쪽 틀로 바뀐다. 그래도 학교 자료 단계가 이어져야 하므로 앱 전체를 그린다.
  render(<RouterProvider router={createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }))} />);
  return server;
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
async function signUp() {
  fireEvent.click(await screen.findByRole("button", { name: "회원가입" }));
  await screen.findByRole("option", { name: "IT공과대학" });
  type("아이디", "user1"); type("비밀번호", "app-only-password"); type("비밀번호 확인", "app-only-password"); type("학년", "1"); type("소속 단과대학", "IT공과대학");
  fireEvent.submit(screen.getByRole("form", { name: "회원가입" }));
  await screen.findByRole("heading", { name: "학교 성적과 비교과를 불러올까요?" });
}
function lookUp() {
  type("학교 학번", "synthetic-id"); type("학교 비밀번호", "synthetic-pass");
  fireEvent.click(screen.getByRole("button", { name: "학교 자료 조회" }));
}

it("가입 요청에는 학교 계정을 보내지 않고, 확인한 뒤에만 수강·이수 과목으로 저장한다", async () => {
  const server = open(() => json(200, preview));
  await signUp();
  expect(server.count("POST", "/school-records/preview")).toBe(0);
  lookUp();
  expect((await screen.findByTestId("school-preview")).textContent).toContain("이수 1 · 수강 중 1");
  expect(server.count("POST", "/school-records/apply")).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "확인 후 학교 자료 저장" }));
  await screen.findByText(/이수 1과목 · 수강 중 1과목/);
  fireEvent.click(screen.getByRole("button", { name: "시작하기" }));
  await screen.findByTestId("ask-home");
});
it("학교 조회가 실패해도 가입은 유지되고 건너뛰어 시작할 수 있다", async () => {
  const server = open(() => apiError(401, "SCHOOL_LOGIN_FAILED", "학교 로그인을 확인하지 못했습니다."));
  await signUp(); lookUp();
  expect((await screen.findByRole("alert")).textContent).toContain("학교 로그인");
  fireEvent.click(screen.getByRole("button", { name: "나중에 하기" }));
  await screen.findByTestId("ask-home");
  expect(server.count("POST", "/school-records/apply")).toBe(0);
});
it("로그인할 때는 학교 불러오기 단계를 보여 주지 않는다", async () => {
  open(() => json(200, preview));
  await screen.findByRole("form", { name: "로그인" });
  type("아이디", "user1"); type("비밀번호", "app-only-password");
  fireEvent.submit(screen.getByRole("form", { name: "로그인" }));
  await screen.findByTestId("ask-home");
  expect(screen.queryByText("학교 성적과 비교과를 불러올까요?")).toBeNull();
});
