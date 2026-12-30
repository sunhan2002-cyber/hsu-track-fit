import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it } from "vitest";
import { createFakeServer, json, students } from "../test/fakeServer";
import { buildRoutes } from "../app/router";
afterEach(cleanup);
function home(remaining: number | null, school: unknown = {status:"not_imported"}) {
  const student = students.withGoal;
  const area = { areaId: "total", label: "총학점", ruleId: "SYN-TOTAL", metric: "credits", minimum: 24,
    confirmed: 6, projected: 11, remaining, projectedRemaining: remaining === null ? null : 13,
    status: remaining === null ? "needs_review" : "missing", reason: "합성 검증", sourceStatus: "synthetic", sources: [] };
  const history = { studentId: student.studentId, version: 1, goal: null, interests: [], courses: [], activities: [] };
  const basis = { studentId: student.studentId, historyVersion: 1, roadmapVersion: null };
  const { api } = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student, scopeId: "dashboard-test" }),
    "GET /demo/students": () => json(200, [student]), "GET /students/me": () => json(200, student),
    "GET /school-records": () => json(200,school),
    "GET /history": () => json(200, history), "GET /roadmaps": () => json(200, []),
    "GET /graduation": () => json(200, { basis, status: "needs_review", areas: [area], missingRequirements: [], pendingRecognitionCourseCodes: [] }),
    "GET /recommendations": () => json(200, { basis, engineStatus: "ready", courses: [], graduation: [], kind: "synthetic", observed: [] }),
  });
  render(<RouterProvider router={createMemoryRouter(buildRoutes({ api, labEnabled: false }), { initialEntries: ["/"] })} />);
}
it("home rings use confirmed credit instead of projected credit", async () => {
  home(18);
  expect(await screen.findByRole("img", { name: "취득 학점: 6, 24학점 중 확정 취득" })).toBeTruthy();
  expect(screen.queryByRole("img", { name: /취득 학점: 11,/ })).toBeNull();
});
it("an unresolved total is blank rather than zero or fabricated progress", async () => {
  home(null);
  expect(await screen.findByRole("img", { name: "취득 학점: —, 이수 기록·인정 확인 필요" })).toBeTruthy();
  expect(screen.queryByRole("img", { name: /취득 학점: 0,/ })).toBeNull();
});

it("school GPA, earned credits and recognized points appear without substituting accumulated points", async()=>{
 home(null,{status:"ready",checkedAt:"2026-12-30",grades:{summary:{earnedCredits:99,gpa:3.67,attemptedCredits:105}},points:{recognizedPoints:850,totalPoints:2300}});
 expect(await screen.findByRole("img",{name:"취득 학점: 99, 학교 누적성적 조회 기준"})).toBeTruthy();
 expect(screen.getByTestId("school-gpa").textContent).toContain("3.67 / 4.50");
 expect(screen.getByRole("img",{name:"비교과 포인트: 850, 학교 졸업 인정 · 누적 2300pt"})).toBeTruthy();
});
it("a term missing from the cumulative page is added and explained", async()=>{
 home(null,{status:"ready",checkedAt:"2026-12-30",grades:{summary:{earnedCredits:99,gpa:3.67,requiredCredits:130},combined:{term:"2026-2",earnedCredits:117,gpa:3.71}}});
 expect(await screen.findByRole("img",{name:"취득 학점: 117, 학교 누적성적에 2026-2 더함"})).toBeTruthy();
 expect(screen.getByTestId("school-gpa").textContent).toContain("3.71 / 4.50");
 expect(screen.getByTestId("school-remaining").textContent).toContain("130학점 중 13학점 남음");
 expect(screen.getByTestId("school-latest").textContent).toContain("평균평점 3.67)에 2026학년도 2학기 성적을 더해");
});
it("stale school values are not displayed as current",async()=>{
 home(null,{status:"stale",grades:{summary:{earnedCredits:999,gpa:4.5}}});
 expect(await screen.findByText(/학교 조회 후 이력이 수정/)).toBeTruthy();
 expect(screen.queryByTestId("school-gpa")).toBeNull();
});
