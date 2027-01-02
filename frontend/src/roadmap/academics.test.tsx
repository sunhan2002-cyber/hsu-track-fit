import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, json, type Handler } from "../test/fakeServer";
import type { Student } from "../session/sessionApi";
import type { TrackChoice } from "./roadmapApi";

/* 가입한 계정이 졸업 점검에 쓸 값을 고르는 화면. 학생, 과목, 학점은 모두 합성이다. */
afterEach(cleanup);

const member: Student = {
  studentId: "ACC-TEST", cohortYear: 2024, collegeId: "합성대학", trackIds: ["X001", "X002"], trackNames: ["합성 가트랙", "합성 나트랙"],
  goal: null, isSynthetic: false, programPath: "regular_dual", admissionType: null, exceptionStatus: null,
};
const choice = (courseCode: string, courseTitle: string, extra: Partial<TrackChoice> = {}): TrackChoice => ({
  courseCode, courseTitle, credits: 3, status: "completed", slot: null, suggestedSlot: null, ...extra,
});
const course = (courseId: string, title: string, term: string) => ({
  courseId, title, credits: 3, category: "major_required", sourceStatus: "needs_review", applicabilityStatus: "applies", tracks: { X001: "major_required" },
  trackSlots: [1], trackSlot: 1, offerings: [{ term, status: "needs_review", sourceUrl: null }],
});
const COURSES = [course("X001001", "합성 가을 필수", "2026-2"), course("X001002", "합성 봄 필수", "2026-1"), course("X001003", "합성 가을 필수 둘", "2026-2"), course("X001004", "합성 가을 필수 셋", "2026-2")];
const need = (courseCode: string) => ({
  ruleId: "CATALOG-REQUIRED-1", courseCode, courseTitle: COURSES.find((c) => c.courseId === courseCode)!.title, sourceStatus: "needs_review",
});

/** 서버처럼 저장한 학적과 트랙을 기억하고, 졸업 점검은 그 값으로 답한다. */
function open(path: string, { student = member, save }: { student?: Student; save?: Handler } = {}) {
  let me = student;
  const chosen = () => (me.courseTracks ?? {}) as Record<string, 0 | 1 | 2>;
  const roadmap = { roadmapId: "RM", studentId: me.studentId, version: 1, sourceRoadmapId: null, updatedAt: "2027-01-01T00:00:00+09:00", items: [], activities: [] };
  const area = (areaId: string, label: string, known: boolean) => ({
    areaId, label, ruleId: `R-${areaId}`, metric: "credits", minimum: known ? 39 : null, confirmed: known ? 9 : null, projected: known ? 9 : null, remaining: known ? 30 : null,
    projectedRemaining: known ? 30 : null, status: known ? "missing" : "needs_review", reason: "합성 이유", sourceStatus: "verified", sources: [],
  });
  const graduation = () => json(200, {
    basis: { historyVersion: 1, roadmapVersion: 1 }, status: "needs_review", pendingRecognitionCourseCodes: [],
    areas: [area("major1", "제1트랙 전공 전체 학점", me.admissionType === "freshman")], missingRequirements: COURSES.map((c) => need(c.courseId)),
    trackChoices: [choice("X000001", "합성 공통 과목", { slot: chosen().X000001 ?? null }), choice("X002009", "합성 지난 과목", { slot: chosen().X002009 ?? null, suggestedSlot: 2 })],
  });
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: me, scopeId: "member" }),
    "GET /students/me": () => json(200, me),
    "PATCH /students/me": save ?? ((request) => {
      me = { ...me, ...(request.body as object) };
      return json(200, me);
    }),
    "GET /school-records": () => json(200, { studentId: me.studentId, status: "not_imported" }),
    "GET /history": () => json(200, { studentId: me.studentId, version: 1, goal: null, interests: [], courses: [], activities: [] }),
    "GET /catalog": () => json(200, { studentId: me.studentId, courses: COURSES, rules: [], calendar: [], tracks: [{ code: "X001", name: "합성 가트랙", slot: 1 }, { code: "X002", name: "합성 나트랙", slot: 2 }] }),
    "GET /roadmaps": () => json(200, [roadmap]),
    "GET /roadmaps/RM": () => json(200, roadmap),
    "GET /graduation": graduation,
    "GET /graduation?roadmapId=RM": graduation,
    "POST /roadmaps/RM/checks": () => json(200, {
      studentId: me.studentId, roadmapId: "RM", version: 1,
      checks: {
        issues: [{ code: "REQUIRED_COURSE_MISSING", ruleId: "CATALOG-REQUIRED-1", sourceStatus: "needs_review", itemIds: [], status: "needs_review", severity: "warning", message: "합성 가트랙 전공필수가 빠졌습니다." }],
        credits: { plannedCredits: 0, plannedCreditsByTerm: {}, earnedCredits: 0, issues: [] }, assessmentStatus: "needs_review", coverage: "loaded_rules_only", graduationDecision: "not_evaluated",
      },
      progress: { targetPoints: 800, approvedPoints: 200, remainingPoints: 600, plannedPoints: 0, projectedRemainingPoints: 600, remainingTerms: null, averagePerTerm: null, status: "needs_review", sourceStatus: "verified" },
    }),
  });
  render(<RouterProvider router={createMemoryRouter(buildRoutes({ api: server.api, labEnabled: false }), { initialEntries: [path] })} />);
  return server;
}
const form = () => screen.findByRole("form", { name: "점검에 쓸 내 정보" });
const pick = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const checks = (server: ReturnType<typeof open>) => server.count("GET", "/graduation?roadmapId=RM");
const save = () => fireEvent.click(screen.getByRole("button", { name: "저장하고 다시 점검" }));

it("'내 계획'의 빈칸 안내로 들어와 값을 고르면 점검을 새로 계산하고 빈칸 안내가 사라진다", async () => {
  const server = open("/mypage");
  const link = await screen.findByRole("link", { name: "내 정보 빈칸 4개" });
  expect(link.getAttribute("href")).toBe("/roadmap#my-academics");
  fireEvent.click(link);
  await form();
  await waitFor(() => expect(document.activeElement?.id).toBe("my-academics"));
  expect((screen.getByLabelText("입학 연도") as HTMLSelectElement).value).toBe("2024");
  expect((screen.getByLabelText("합성 지난 과목 트랙") as HTMLSelectElement).value).toBe("2"); // 과목코드로 미리 골라 둔 값
  expect(screen.getByText(/저장해야 계산에 씁니다/)).toBeTruthy();
  await waitFor(() => expect(checks(server)).toBe(1));

  pick("신입·편입 구분", "freshman");
  pick("졸업요건 예외나 대체 승인", "standard");
  pick("졸업 예정", "202802");
  pick("합성 공통 과목 트랙", "0");
  save();
  await screen.findByText("저장했습니다. 고른 값으로 졸업 점검을 다시 계산했습니다.");
  expect(server.calls.find((call) => call.method === "PATCH")!.body).toEqual({
    studentId: "ACC-TEST", cohortYear: 2024, admissionType: "freshman", exceptionStatus: "standard", graduationMonth: 202802, courseTracks: { X000001: 0, X002009: 2 },
  });
  await waitFor(() => expect(screen.getByTestId("graduation").textContent).toContain("39학점"));
  expect(checks(server)).toBe(2);
  expect(screen.queryByRole("link", { name: /내 정보 빈칸/ })).toBeNull();
  expect(screen.getByText("점검에 쓸 내 정보").closest("details")!.open).toBe(false);
});

it("저장하지 못하면 알리고 고른 값을 그대로 둔다", async () => {
  const server = open("/roadmap", { save: () => apiError(500, "INTERNAL_ERROR", "서버 오류") });
  await form();
  pick("신입·편입 구분", "transfer");
  save();
  await screen.findByText("내 정보를 저장하지 못했습니다");
  expect((screen.getByLabelText("신입·편입 구분") as HTMLSelectElement).value).toBe("transfer");
  expect(checks(server)).toBe(1);
});

it("가상 학생에게는 고칠 수 없는 학적 양식과 빈칸 안내를 보이지 않는다", async () => {
  open("/roadmap", { student: { ...member, isSynthetic: true } });
  await screen.findByTestId("graduation");
  expect(screen.queryByRole("form", { name: "점검에 쓸 내 정보" })).toBeNull();
  expect(screen.queryByRole("link", { name: /내 정보 빈칸/ })).toBeNull();
  cleanup();
  open("/roadmap", { student: { ...member, isSynthetic: true, demo: { title: "합성 학생", story: "", id: "SYN-HSU-T1" } } });
  expect(await form()).toBeTruthy(); // 기록이 든 시연용 학생은 시연마다 따로 있어 고쳐 볼 수 있다.
});

it("빠진 전공필수를 마지막으로 열린 학기와 같은 학기의 카드에 모두 두고, 확인이 필요하다고 적는다", async () => {
  open("/roadmap");
  const required = await screen.findByTestId("missing-required");
  expect(required.textContent).toContain("내 학번의 지정 과목인지는 학과 이수표에서 확인하세요");
  const gapsIn = (term: string) => [...screen.getByRole("heading", { name: new RegExp(term) }).closest("section, article, li")!.querySelectorAll(".gap b")].map((node) => node.textContent);
  expect(gapsIn("2027년 1학기")).toEqual(["합성 봄 필수"]);
  expect(gapsIn("2027년 2학기")).toEqual(["합성 가을 필수", "합성 가을 필수 둘", "합성 가을 필수 셋"]);
});

it("비교과 준비량은 학교에서 읽은 기준이라고 밝히고 규칙 이름을 붙인다", async () => {
  open("/roadmap");
  const progress = await screen.findByTestId("progress");
  expect(within(progress).getByText("졸업 인정 포인트")).toBeTruthy();
  expect(progress.textContent).toContain("800pt");
  expect(screen.getByText(/학교 누적성적 화면의 기준과 학교가 졸업 기준으로 인정한 포인트입니다/)).toBeTruthy();
  expect(screen.getByText(/최근 시간표 · 제1트랙 전공필수/)).toBeTruthy();
});

it("내 기록의 학적 정보에서 고른 값을 보고 고치러 갈 수 있다", async () => {
  open("/mypage", { student: { ...member, admissionType: "freshman", exceptionStatus: "standard", graduationMonth: 202808 } });
  const section = (await screen.findByRole("heading", { name: "학적 정보" })).closest("section")!;
  const shown = Object.fromEntries([...section.querySelectorAll("dl > div")].map((row) => [row.querySelector("dt")!.textContent, row.querySelector("dd")!.textContent]));
  expect(shown).toMatchObject({ "신입·편입": "신입학", "졸업요건 예외": "없음", "졸업 예정": "2028년 8월" });
  expect(within(section).getByRole("link", { name: "로드맵의 졸업 점검" }).getAttribute("href")).toBe("/roadmap#my-academics");
});
