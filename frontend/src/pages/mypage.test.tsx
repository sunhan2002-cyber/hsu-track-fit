import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { createFakeServer, json, students } from "../test/fakeServer";

afterEach(cleanup);

/** 마이페이지를 열고 학적 정보를 이름과 값의 짝으로 돌려준다. */
async function profile(student: (typeof students)[keyof typeof students], goal: string | null) {
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student, scopeId: "mypage-test" }),
    "GET /students/me": () => json(200, student),
    "GET /school-records": () => json(200, { studentId: student.studentId, status: "not_imported" }),
    "GET /history": () => json(200, { studentId: student.studentId, version: 1, goal, interests: [], courses: [], activities: [] }),
  });
  render(<RouterProvider router={createMemoryRouter(buildRoutes({ api: server.api, labEnabled: false }), { initialEntries: ["/mypage"] })} />);
  const section = (await screen.findByRole("heading", { name: "학적 정보" })).closest("section")!;
  return Object.fromEntries([...section.querySelectorAll("dl > div")].map((row) => [row.querySelector("dt")!.textContent, row.querySelector("dd")!.textContent]));
}

it("학적 정보에 현재 학기와 목표 직무까지 보여 주고, 내 이력에서 바꾼 목표를 먼저 쓴다", async () => {
  const student = students.withGoal;
  const shown = await profile(student, "합성 데이터 분석가");
  expect(Object.keys(shown)).toEqual(["학년", "입학", "현재 학기", "단과대학", "트랙", "목표 직무"]);
  expect(shown).toMatchObject({ "현재 학기": "2026년 2학기", "목표 직무": "합성 데이터 분석가" });
  cleanup();
  expect(await profile(student, null)).toMatchObject({ "목표 직무": student.goal });
});

it("정하지 않은 목표는 비워 두지 않고 미정이라고 적는다", async () => {
  expect(await profile(students.noGoal, null)).toMatchObject({ "목표 직무": "미정 (목표 직무 없이 시작)" });
});

it("트랙과 입학 연도를 바꾸러 가는 길은 바꿀 수 있는 학생에게만 적는다", async () => {
  const links = () => [...screen.getByText(/직접 입력한 값이며/).querySelectorAll("a")].map((link) => link.textContent);
  await profile(students.withGoal, null); // 개발용 학생의 학적은 모든 시연이 함께 쓴다.
  expect(links()).toEqual(["내 이력"]);
  cleanup();
  await profile({ ...students.withGoal, programPath: "regular_dual", demo: { title: "합성 학생", story: "", id: "SYN-HSU-T1" } }, null);
  expect(links()).toEqual(["내 이력", "트랙 조합", "로드맵의 졸업 점검"]);
});
