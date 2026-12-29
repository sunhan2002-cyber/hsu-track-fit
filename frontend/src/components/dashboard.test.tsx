import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it } from "vitest";
import { createFakeServer, json, students } from "../test/fakeServer";
import { buildRoutes } from "../app/router";
afterEach(cleanup);
function home(remaining: number | null) {
  const student = students.withGoal;
  const area = { areaId: "total", label: "총학점", ruleId: "SYN-TOTAL", metric: "credits", minimum: 24,
    confirmed: 6, projected: 11, remaining, projectedRemaining: remaining === null ? null : 13,
    status: remaining === null ? "needs_review" : "missing", reason: "합성 검증", sourceStatus: "synthetic", sources: [] };
  const history = { studentId: student.studentId, version: 1, goal: null, interests: [], courses: [], activities: [] };
  const basis = { studentId: student.studentId, historyVersion: 1, roadmapVersion: null };
  const { api } = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student, scopeId: "dashboard-test" }),
    "GET /demo/students": () => json(200, [student]), "GET /students/me": () => json(200, student),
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
