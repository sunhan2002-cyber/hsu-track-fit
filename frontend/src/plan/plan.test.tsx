import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { createFakeServer, json, students, type Handler } from "../test/fakeServer";

afterEach(cleanup);

const student = students.withGoal;
const basis = { studentId: student.studentId, historyVersion: 1, roadmapVersion: null };
const history = { studentId: student.studentId, version: 1, goal: null, interests: [], courses: [], activities: [] };

/** 물어보기 화면을 열고 '내 계획' 패널을 돌려준다. remaining이 null이면 서버가 총학점을 확인하지 못한 상태다. */
function open(remaining: number | null, school: unknown = { status: "not_imported" }, more: Record<string, Handler> = {}) {
  const total = {
    areaId: "total", label: "총학점", ruleId: "SYN-TOTAL", metric: "credits", minimum: 24, confirmed: 6, projected: 11, remaining,
    projectedRemaining: remaining === null ? null : 13, status: remaining === null ? "needs_review" : "missing", reason: "합성 검증", sourceStatus: "synthetic", sources: [],
  };
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student, scopeId: "plan-test" }),
    "GET /demo/students": () => json(200, [student]),
    "GET /students/me": () => json(200, student),
    "GET /school-records": () => json(200, school),
    "GET /history": () => json(200, history),
    "GET /roadmaps": () => json(200, []),
    "GET /graduation": () => json(200, { basis, status: "needs_review", areas: [total], missingRequirements: [], pendingRecognitionCourseCodes: [] }),
    ...more,
  });
  render(<RouterProvider router={createMemoryRouter(buildRoutes({ api: server.api, labEnabled: false }))} />);
  return server;
}
const earned = async () => (await screen.findByTestId("plan-earned")).textContent;
const basisText = () => screen.getByTestId("plan-basis").textContent;

it("취득 학점은 계획을 더한 예상이 아니라 확정된 값만 쓴다", async () => {
  open(18);
  expect(await earned()).toBe("6 / 24학점 취득");
  expect(basisText()).toBe("인정이 확인된 학점");
  expect(screen.getByRole("img", { name: "취득 학점 6학점, 기준 24학점" })).toBeTruthy();
});

it("확인하지 못한 학점은 0으로 쓰지 않고, 이력이 비어 있으면 불러올 곳을 알려 준다", async () => {
  open(null);
  expect(await earned()).toBe("취득 학점 확인 필요");
  expect(basisText()).toBe("내 이력에 이수 과목이 아직 없습니다. 성적 불러오기");
  expect(screen.getByRole("link", { name: "성적 불러오기" }).getAttribute("href")).toBe("/history");
  expect(screen.getByTestId("plan-비교과").textContent).toBe("확인 필요");
  expect(screen.queryByRole("img", { name: /취득 학점/ })).toBeNull();
});

it("학교 성적을 불러왔으면 그 값을 쓰고, 비교과는 누적이 아니라 인정 포인트를 쓴다", async () => {
  open(null, { status: "ready", checkedAt: "2026-12-30", grades: { summary: { earnedCredits: 99, gpa: 3.67, attemptedCredits: 105 } }, points: { recognizedPoints: 850, totalPoints: 2300 } });
  expect(await earned()).toBe("99학점 취득");
  expect(basisText()).toBe("학교 누적성적 기준");
  expect(screen.getByTestId("plan-비교과").textContent).toBe("850점");
});

it("학교 누적 화면에 없는 최근 학기는 더하고, 무엇을 더했는지 알린다", async () => {
  open(null, {
    status: "ready", checkedAt: "2026-12-30",
    grades: { summary: { earnedCredits: 99, gpa: 3.67, requiredCredits: 130 }, combined: { term: "2026-2", earnedCredits: 117, gpa: 3.71 } },
  });
  expect(await earned()).toBe("117 / 130학점 취득");
  expect(basisText()).toBe("학교 누적성적에 2026-2를 더한 값");
});

it("학교 자료를 불러온 뒤 이력을 고쳤으면 학교 값을 지금 값처럼 보이지 않는다", async () => {
  open(null, { status: "stale", grades: { summary: { earnedCredits: 999, gpa: 4.5 } } });
  expect(await screen.findByText(/학교 자료를 불러온 뒤 이력을 고쳤습니다/)).toBeTruthy();
  expect(await earned()).toBe("취득 학점 확인 필요");
  expect(basisText()).toBe("내 이력에 이수 과목이 아직 없습니다."); // 다시 불러오라는 안내가 이미 있다
});

it("로드맵에 계획한 과목을 학기별로 보여 주고, 목록에 없어 학점을 모르는 과목은 더하지 않고 알린다", async () => {
  const item = (courseId: string, term: string, status = "planned") => ({ itemId: `${courseId}-${term}`, courseId, term, kind: "course", status, recognitionStatus: "needs_review" });
  const roadmap = {
    roadmapId: "RM", studentId: student.studentId, version: 2, updatedAt: "2026-12-30T00:00:00+00:00",
    items: [item("C1", "2027-1"), item("C2", "2027-1"), item("GONE", "2027-2"), item("C2", "2026-2", "completed")],
    activities: [{ activityId: "A1", kind: "program", title: "합성 공모전", term: "2027-2" }],
  };
  const course = (courseId: string, title: string, credits: number) => ({ courseId, title, credits, sourceStatus: "synthetic", applicabilityStatus: "applies" });
  open(18, undefined, {
    "GET /roadmaps": () => json(200, [roadmap]),
    "GET /catalog": () => json(200, { courses: [course("C1", "합성 통계", 3), course("C2", "합성 글쓰기", 2)], rules: [], calendar: [] }),
  });
  const first = within(await screen.findByRole("heading", { name: "2027년 1학기 5학점" }).then((heading) => heading.closest("section")!));
  expect(first.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["합성 통계", "합성 글쓰기"]);
  const second = screen.getByRole("heading", { name: "2027년 2학기 0학점" }).closest("section")!;
  expect(second.textContent).toContain("GONE");
  expect(second.textContent).toContain("합성 공모전");
  expect(basisText()).toBe("인정이 확인된 학점 · 모두 마치면 11학점 · 학점을 모르는 계획 1개는 뺐습니다");
});

it("받은 기록에 다른 학생의 것이 섞여 있으면 아무 값도 보이지 않는다", async () => {
  const server = open(18, undefined, { "GET /history": () => json(200, { ...history, studentId: students.noGoal.studentId }) });
  expect(await screen.findByRole("button", { name: "다시 불러오기" })).toBeTruthy();
  expect(screen.queryByTestId("plan-earned")).toBeNull();
  expect(server.count("GET", "/demo/sessions/current")).toBeGreaterThan(1); // 서버에 지금 학생을 다시 묻는다
});
