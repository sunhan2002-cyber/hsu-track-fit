import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it } from "vitest";
import { TodayPage } from "../pages/TodayPage";
import { SessionProvider } from "../session/SessionProvider";
import { apiError, createFakeServer, json, students } from "../test/fakeServer";
import type { EclassItem } from "./EclassWeek";

afterEach(cleanup);
beforeEach(() => sessionStorage.clear());

const student = { ...students.noGoal, isSynthetic: false };
const item = (id: number, over: Partial<EclassItem>): EclassItem => ({
  kind: "video", courseId: "1", courseTitle: "합성 과목", label: "15주차", title: `합성 ${id}`, url: `https://learn.hansung.ac.kr/mod/vod/view.php?id=${id}`,
  opensAt: null, dueAt: "2026-12-18T23:59:00+09:00", dueText: null, done: false, state: "week", requiredTime: null, watchedTime: null, ...over,
});
const view = {
  asOf: "2026-12-17T00:00:00.000000+00:00", weekStart: "2026-12-14T00:00:00+09:00", weekEnd: "2026-12-21T00:00:00+09:00", communityCourses: 1, skippedCourses: 0,
  courses: [{ courseId: "1", title: "합성 과목", week: { label: "15주차", start: "2026-12-14", end: "2026-12-20" }, missing: ["quiz"],
    attendance: [{ week: 13, attended: true, endsAt: "2026-12-06T23:59:00+09:00" }, { week: 14, attended: false, endsAt: "2026-12-13T23:59:00+09:00" }, { week: 15, attended: false, endsAt: "2026-12-20T23:59:00+09:00" }, { week: 16, attended: null, endsAt: null }] }],
  items: [
    item(1, { watchedTime: "1:02", requiredTime: "27:00" }), item(2, { kind: "assignment", dueAt: "2026-12-20T23:59:00+09:00" }),
    item(3, { kind: "quiz", done: null, state: "unchecked", dueAt: "2026-12-10T23:59:00+09:00" }),
    item(4, { kind: "assignment", dueAt: null, dueText: "다음 수업 전", state: "undated" }), item(5, { done: true, state: "done" }),
  ],
};

function open(status: "ready" | "not_imported", checkedAt = "2026-12-17T00:00:00+00:00", preview = () => json(200, { token: "t-1", ...view })) {
  let saved = status === "ready";
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student, scopeId: "own" }),
    "GET /eclass": () => json(200, saved ? { studentId: student.studentId, status: "ready", checkedAt, ...view } : { studentId: student.studentId, status: "not_imported", checkedAt: null }),
    "POST /eclass/preview": preview,
    "POST /eclass/apply": () => { saved = true; return json(200, {}); },
    "DELETE /eclass": () => { saved = false; return json(204, undefined); },
    "GET /roadmaps": () => json(200, []),
  });
  render(<MemoryRouter><SessionProvider api={server.api}><TodayPage /></SessionProvider></MemoryRouter>);
  return server;
}

it("이번 주 영상·과제를 마감 순서로 보이고 미확인·기한 없음·못 읽은 항목을 구분한다", async () => {
  open("ready");
  const rows = within(await screen.findByTestId("eclass-week")).getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  expect(rows[0].textContent).toContain("내일 마감");
  expect(rows[0].textContent).toContain("1:02 시청 / 27:00 필요");
  expect(rows[1].textContent).toContain("D-3");
  expect(rows[1].textContent).toContain("미제출");
  expect(screen.getByText("합성 과목: 퀴즈")).toBeTruthy(); // 못 읽은 화면을 '없음'으로 꾸미지 않는다
  expect(screen.getByText("응시 미확인")).toBeTruthy();
  expect(screen.getByText("다음 수업 전")).toBeTruthy();
  const marks = within(screen.getByRole("list", { name: "합성 과목 온라인 출결" })).getAllByRole("listitem").map((li) => li.textContent);
  expect(marks).toEqual(["13주출석", "14주결석", "15주아직", "16주미확인"]);
  expect(screen.getByText(/이번 주 수업: 15주차/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "과제 1" }));
  expect(within(screen.getByTestId("eclass-week")).getAllByRole("listitem")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "퀴즈 0" }));
  expect(screen.getByTestId("eclass-week-empty").textContent).toContain("읽은 범위에는");
});
it("로드맵이 없어도 조회할 수 있고, 확인하기 전에는 저장하지 않으며 비밀번호를 화면에 남기지 않는다", async () => {
  const server = open("not_imported");
  fireEvent.change(await screen.findByLabelText("e-Class 학번"), { target: { value: "synthetic-id" } });
  fireEvent.change(screen.getByLabelText("e-Class 비밀번호"), { target: { value: "synthetic-pass" } });
  fireEvent.submit(screen.getByRole("form", { name: "e-Class 조회" }));
  await screen.findByTestId("eclass-preview");
  expect(server.count("POST", "/eclass/apply")).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "확인 후 저장" }));
  await screen.findByText("e-Class 할 일을 저장했습니다.");
  expect(server.calls.find((c) => c.path === "/eclass/apply")?.body).toEqual({ studentId: student.studentId, token: "t-1" });
  fireEvent.click(await screen.findByRole("button", { name: "다시 조회" }));
  expect((screen.getByLabelText("e-Class 비밀번호") as HTMLInputElement).value).toBe("");
});
it("조회가 실패하면 이유를 알리고, 지난주에 조회한 목록이면 다시 조회하라고 한다", async () => {
  open("ready", "2026-12-10T00:00:00+00:00", () => apiError(401, "ECLASS_LOGIN_FAILED", "e-Class 로그인을 확인하지 못했습니다."));
  await screen.findByText(/이번 주에 조회한 목록이 아닙니다/);
  fireEvent.click(screen.getByRole("button", { name: "다시 조회" }));
  fireEvent.change(screen.getByLabelText("e-Class 학번"), { target: { value: "synthetic-id" } });
  fireEvent.change(screen.getByLabelText("e-Class 비밀번호"), { target: { value: "wrong" } });
  fireEvent.submit(screen.getByRole("form", { name: "e-Class 조회" }));
  await screen.findByText(/로그인을 확인하지 못했습니다/);
  expect((screen.getByLabelText("e-Class 비밀번호") as HTMLInputElement).value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  fireEvent.click(screen.getByRole("button", { name: "저장한 목록 지우기" }));
  await screen.findByRole("form", { name: "e-Class 조회" });
});
