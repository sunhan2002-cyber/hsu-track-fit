import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, doubleClick, json, students, type Handler } from "../test/fakeServer";
import type { Student } from "../session/sessionApi";
import type { CheckOptions, Graduation, GraduationArea, Roadmap, RoadmapChange, Today } from "./roadmapApi";

/*
 * 테스트 전용 가짜 서버. 응답 모양은 재겸 PR #3(0d74bcb) 실제 서버를 호출해 확인한 값에 맞췄다.
 * 점검 결과 계산은 화면 테스트를 위한 흉내이며 선한 도메인을 대신하지 않는다. 실제 서버 검증은 보고서에 따로 적는다.
 */

afterEach(cleanup);

const A = students.noGoal; // SYN-STU-01: 필수과목 규칙·800pt 목표가 있는 학생
const B = students.withGoal; // SYN-STU-02

const courses = [
  { courseId: "SYN-COURSE-01", title: "자료구조 학습 실습", credits: 3, sourceStatus: "synthetic", applicabilityStatus: "applies" },
  { courseId: "SYN-COURSE-02", title: "소프트웨어 검증 실습", credits: 3, sourceStatus: "synthetic", applicabilityStatus: "applies" },
  { courseId: "SYN-COURSE-03", title: "진로 프로젝트 실습", credits: 2, sourceStatus: "synthetic", applicabilityStatus: "applies" },
  { courseId: "SYN-COURSE-04", title: "자료구조 학습 실습", credits: 1, sourceStatus: "synthetic", applicabilityStatus: "applies" },
];
const rules = [
  {
    ruleId: "SYN-RULE-REQUIRED-01",
    kind: "required_course",
    parameters: { courseId: "SYN-COURSE-01" },
    sourceStatus: "synthetic",
    sourceUrl: null,
    applicabilityStatus: "applies",
  },
  { ruleId: "SYN-RULE-POINTS-01", kind: "points_target", parameters: { targetPoints: 800 }, sourceStatus: "synthetic", applicabilityStatus: "applies" },
];
const deadline = {
  actionId: "SYN-ACTION-01",
  kind: "deadline",
  reason: "합성 일정: 로드맵 신청 내용을 확인하세요.",
  availableFrom: "2026-12-15T00:00:00+09:00",
  dueAt: "2026-12-18T23:59:59+09:00",
  sourceUrl: null,
  sourceStatus: "synthetic",
  applicabilityStatus: "applies",
  status: "pending",
  priority: "deadline",
};

let nextId = 100;

type Store = { roadmap: Roadmap };

function makeRoadmap(student: Student, items: [string, string][]): Roadmap {
  return {
    roadmapId: `RM-${student.studentId}`,
    studentId: student.studentId,
    version: 1,
    name: "1안", isMain: true, sourceRoadmapId: "SYN-ROADMAP",
    updatedAt: "2026-12-16T02:00:00+00:00",
    items: items.map(([courseId, term]) => ({
      itemId: `I-${nextId++}`,
      courseId,
      term,
      kind: "course",
      status: "planned",
      recognitionStatus: "needs_review",
    })),
  };
}

/** 현재 학생별 로드맵을 가진 가짜 서버. 세션 학생은 box.current. */
function roadmapServer(initial: Student = A, overrides: Record<string, Handler> = {}) {
  const box = { current: initial };
  const stores: Record<string, Store> = {
    [A.studentId]: { roadmap: makeRoadmap(A, [["SYN-COURSE-01", "2027-1"], ["SYN-COURSE-02", "2027-1"]]) },
    [B.studentId]: { roadmap: makeRoadmap(B, [["SYN-COURSE-03", "2027-1"], ["SYN-COURSE-04", "2027-1"]]) },
  };
  const store = () => stores[box.current.studentId];
  const evaluate = ({ remainingTerms, activities }: CheckOptions = {}) => {
    const { roadmap } = store();
    const plannedPoints = (activities ?? roadmap.activities ?? []).reduce((sum, { points }) => sum + (points ?? 0), 0);
    const planned = roadmap.items.reduce((sum, i) => sum + (courses.find((c) => c.courseId === i.courseId)?.credits ?? 0), 0);
    const missing = box.current === A && !roadmap.items.some((i) => i.courseId === "SYN-COURSE-01");
    const issues = missing
      ? [
          {
            code: "REQUIRED_COURSE_MISSING",
            ruleId: "SYN-RULE-REQUIRED-01",
            sourceStatus: "synthetic",
            itemIds: [],
            status: "action_required",
            severity: "warning",
            message: "계획에 필수과목을 추가하거나 인정 이력을 확인하세요.",
          },
        ]
      : [];
    const terms = remainingTerms ?? null;
    return {
      studentId: box.current.studentId,
      roadmapId: roadmap.roadmapId,
      version: roadmap.version,
      checks: {
        roadmapId: roadmap.roadmapId,
        version: roadmap.version,
        issues,
        credits: { plannedCredits: planned, plannedCreditsByTerm: planned ? { "2027-1": planned } : {}, earnedCredits: 0, issues: [] },
        assessmentStatus: "checked",
        coverage: "loaded_rules_only",
        graduationDecision: "not_evaluated",
      },
      progress: {
        targetPoints: 800,
        approvedPoints: 0,
        remainingPoints: 800,
        plannedPoints,
        projectedRemainingPoints: 800 - plannedPoints,
        remainingTerms: terms,
        averagePerTerm: terms ? Math.ceil(800 / terms) : null,
        status: terms === null ? "needs_review" : terms === 0 ? "no_remaining_terms" : "in_progress",
      },
    };
  };
  const today = (): { studentId: string; roadmapId: string; version: number; today: Today } => {
    const result = evaluate();
    return {
      studentId: result.studentId,
      roadmapId: result.roadmapId,
      version: result.version,
      today: {
        asOf: "2026-12-16T11:08:41+09:00",
        timezone: "Asia/Seoul",
        topAction: deadline,
        nextActions: result.checks.issues.map((issue) => ({
          actionId: `check:${issue.ruleId}:${issue.code}:`,
          kind: "plan_check",
          reason: issue.message,
          sourceStatus: "synthetic",
          sourceUrl: null,
          dueAt: null,
          status: "pending",
          priority: "preparation",
        })),
        laterActions: [],
        excludedActionIds: ["SYN-ACTION-EXPIRED"],
      },
    };
  };
  const rid = () => store().roadmap.roadmapId;
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: box.current }),
    "GET /demo/students": () => json(200, [A, B]),
    "GET /students/me": () => json(200, box.current),
    "GET /catalog": () => json(200, { courses, rules: box.current === A ? rules : [], calendar: [] }),
    "GET /roadmaps": () => json(200, [store().roadmap]),
    [`GET /roadmaps/RM-${A.studentId}`]: () => json(200, stores[A.studentId].roadmap),
    [`PATCH /roadmaps/RM-${A.studentId}`]: ({ body }) => {
      const { expectedVersion, items, activities } = body as RoadmapChange;
      const current = store().roadmap;
      // 지금 서버는 모르는 필드를 거부한다. activities를 지원하는 서버(제안)만 받는다.
      if (activities && !current.activities) return apiError(400, "INVALID_INPUT", "extra_forbidden");
      if (current.version !== expectedVersion) {
        return json(
          409,
          { code: "VERSION_CONFLICT", message: "다른 곳에서 먼저 수정됐습니다. 다시 불러온 뒤 수정하세요.", requestId: "req-409", details: { currentVersion: current.version } },
          "req-409",
        );
      }
      if (items.some((i) => !/^\d{4}-[12]$/.test(i.term))) {
        return apiError(400, "INVALID_INPUT", "term must be YYYY-1 or YYYY-2", "req-term");
      }
      if (items.some((i) => "recognitionStatus" in i)) return apiError(400, "INVALID_INPUT", "extra_forbidden");
      store().roadmap = {
        ...current,
        version: current.version + 1,
        items: items.map((i) => ({ ...i, itemId: i.itemId ?? `I-${nextId++}`, recognitionStatus: "needs_review" })),
        activities: current.activities && (activities ?? current.activities).map((a) => ({ ...a, activityId: a.activityId ?? `A-${nextId++}` })),
      };
      return json(200, store().roadmap);
    },
    [`POST /roadmaps/RM-${A.studentId}/checks`]: ({ body }) => json(200, evaluate(body as CheckOptions)),
    [`POST /roadmaps/RM-${B.studentId}/checks`]: ({ body }) => json(200, evaluate(body as CheckOptions)),
    [`GET /today?roadmapId=RM-${A.studentId}`]: () => json(200, today()),
    [`GET /today?roadmapId=RM-${B.studentId}`]: () => json(200, today()),
    ...overrides,
  });
  return { ...server, box, stores, rid };
}

function renderAt(server: ReturnType<typeof createFakeServer>, path: string) {
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

const plannedCredits = () => screen.getByTestId("planned-credits").textContent;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const course01 = "자료구조 학습 실습 (SYN-COURSE-01)";

async function addCourse(courseId: string, term: string) {
  const form = screen.getByRole("form", { name: "과목 추가" });
  fireEvent.change(within(form).getByRole("combobox", { name: "과목" }), { target: { value: courseId } });
  fireEvent.change(within(form).getByRole("combobox", { name: "학기" }), { target: { value: term } });
  fireEvent.click(within(form).getByRole("button", { name: "편집본에 추가" }));
}

async function confirmAndSave() {
  click("저장하기");
  click("확인하고 저장");
}

const patchBodies = (server: ReturnType<typeof createFakeServer>) =>
  server.calls.filter((c) => c.method === "PATCH").map((c) => c.body as RoadmapChange);

describe("로드맵 편집·점검 (W1-FIX-GH-02)", () => {
  it("6학점 → 필수과목 삭제·저장 3학점+경고 → 다시 추가·저장 6학점+경고 해소", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    expect(screen.getByTestId("no-issues")).toBeTruthy();

    click(`${course01} 2027-1 삭제`);
    expect(server.count("PATCH", `/roadmaps/${server.rid()}`)).toBe(0); // 확인 전에는 보내지 않는다
    expect(screen.getByText("삭제 예정")).toBeTruthy();
    await confirmAndSave();
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("2"));
    await waitFor(() => expect(plannedCredits()).toBe("3학점"));
    const issue = screen.getByTestId("issues");
    expect(within(issue).getByText(/계획에 필수과목을 추가하거나/)).toBeTruthy();
    expect(within(issue).getByText(new RegExp(`필수과목 자료구조 학습 실습 \\(SYN-COURSE-01\\)`))).toBeTruthy();
    expect(within(issue).getByText("합성")).toBeTruthy();

    await addCourse("SYN-COURSE-01", "2027-1");
    expect(screen.getByText("새 항목 · 저장 전")).toBeTruthy();
    await confirmAndSave();
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("3"));
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    expect(screen.getByTestId("no-issues")).toBeTruthy();

    const [first, second] = patchBodies(server);
    expect(first.expectedVersion).toBe(1);
    expect(first.items).toEqual([{ itemId: expect.any(String), courseId: "SYN-COURSE-02", term: "2027-1", kind: "course", status: "planned" }]);
    expect(second.expectedVersion).toBe(2);
    expect(second.items[1]).toEqual({ courseId: "SYN-COURSE-01", term: "2027-1", kind: "course", status: "planned" }); // 새 항목은 itemId 없이
    expect(JSON.stringify(patchBodies(server))).not.toContain("recognitionStatus");
  });

  it("409: 서버 version을 보여 주고 자동으로 덮어쓰지 않는다. 학생이 다시 적용하면 새 version으로 저장한다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    // 다른 탭에서 SYN-COURSE-03을 추가해 서버가 version 2가 됐다.
    const other = server.stores[A.studentId].roadmap;
    server.stores[A.studentId].roadmap = {
      ...other,
      version: 2,
      items: [...other.items, { itemId: "I-OTHER", courseId: "SYN-COURSE-03", term: "2027-2", kind: "course", status: "planned", recognitionStatus: "needs_review" }],
    };

    click(`${course01} 2027-1 삭제`);
    await confirmAndSave();
    const conflict = await screen.findByTestId("version-conflict");
    expect(within(conflict).getByText(/내 편집 기준 저장본 1, 서버 저장본 2/)).toBeTruthy();
    await within(conflict).findByText(/2027-2 · 진로 프로젝트 실습/);
    expect(server.count("PATCH", `/roadmaps/${server.rid()}`)).toBe(1);
    expect(screen.getByText("삭제 예정")).toBeTruthy(); // 내 변경이 그대로 남아 있다
    expect(screen.getByRole("button", { name: `${course01} 2027-1 삭제 취소` }).hasAttribute("disabled")).toBe(true);

    click("서버 최신본에 내 변경 다시 적용");
    expect(screen.getByText(/서버 저장본 2 위에 내 변경\(추가 0개, 삭제 1개\)/)).toBeTruthy();
    expect(server.count("PATCH", `/roadmaps/${server.rid()}`)).toBe(1); // 다시 적용만으로는 저장하지 않는다
    await confirmAndSave();
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("3"));
    const last = patchBodies(server).at(-1)!;
    expect(last.expectedVersion).toBe(2);
    expect(last.items.map((i) => i.courseId)).toEqual(["SYN-COURSE-02", "SYN-COURSE-03"]);
  });

  it("서버가 저장을 거부하면 오류(코드·요청 ID)를 보여 주고 편집본을 그대로 둔다", async () => {
    const server = roadmapServer(A, {
      [`PATCH /roadmaps/RM-${A.studentId}`]: () => apiError(400, "UNKNOWN_COURSE", "과목 목록에 없는 과목입니다.", "req-course"),
    });
    renderAt(server, "/roadmap");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    await addCourse("SYN-COURSE-03", "2027-2");
    await confirmAndSave();
    const alert = await screen.findByText(/저장하지 못했습니다/);
    expect(alert.closest("[role=alert]")!.textContent).toMatch(/UNKNOWN_COURSE.*req-course/);
    expect(screen.getByText("새 항목 · 저장 전")).toBeTruthy();
    expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("1");
    // 학생이 고치면(잘못 넣은 항목을 빼면) 이전 저장 오류는 사라진다.
    click("진로 프로젝트 실습 (SYN-COURSE-03) 2027-2 삭제");
    expect(screen.queryByText(/저장하지 못했습니다/)).toBeNull();
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
  });

  it("저장 중 네트워크 실패: 실패로 표시하고 편집본을 보존한다(저장 여부 불확실 안내)", async () => {
    const server = roadmapServer(A, {
      [`PATCH /roadmaps/RM-${A.studentId}`]: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    renderAt(server, "/roadmap");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    click(`${course01} 2027-1 삭제`);
    await confirmAndSave();
    expect((await screen.findByText(/저장하지 못했습니다/)).closest("[role=alert]")!.textContent).toContain("NETWORK_ERROR");
    expect(screen.getByText(/저장됐는지 확인하지 못했습니다/)).toBeTruthy();
    expect(screen.getByText("삭제 예정")).toBeTruthy();
    expect(screen.queryByText(/으로 저장했습니다/)).toBeNull();
  });

  it("저장 버튼을 여러 번 눌러도 PATCH는 한 번만 보낸다", async () => {
    const gate = deferred<Response>();
    const server = roadmapServer(A, { [`PATCH /roadmaps/RM-${A.studentId}`]: () => gate.promise });
    renderAt(server, "/roadmap");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    click(`${course01} 2027-1 삭제`);
    click("저장하기");
    doubleClick(screen.getByRole("button", { name: "확인하고 저장" }));
    expect(screen.getByRole("button", { name: "저장하는 중…" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "저장하는 중…" }));
    expect(server.count("PATCH", `/roadmaps/${server.rid()}`)).toBe(1);
    await act(async () => gate.resolve(json(200, { ...server.stores[A.studentId].roadmap, version: 2, items: [] })));
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("2"));
  });

  it("불러오기 실패는 오류로 보여 주고 다시 시도할 수 있다", async () => {
    let fail = true;
    const server = roadmapServer(A, {
      "GET /catalog": () => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : json(200, { courses, rules, calendar: [] })),
    });
    renderAt(server, "/roadmap");
    expect((await screen.findByText("로드맵을 불러오지 못했습니다")).closest("[role=alert]")!.textContent).toContain("INTERNAL_ERROR");
    expect(screen.queryByTestId("roadmap-items")).toBeNull();
    fail = false;
    click("다시 시도");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
  });

  it("남은 학기 0을 입력하면 서버 결과대로 '남은 학기 없음'과 평균 계산 불가를 보여 준다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    expect(screen.getByTestId("progress-status").textContent).toBe("남은 학기를 입력하면 학기당 필요량을 계산합니다");
    fireEvent.change(screen.getByRole("spinbutton", { name: "남은 학기 수 (선택)" }), { target: { value: "0" } });
    click("이 조건으로 다시 점검");
    await waitFor(() => expect(screen.getByTestId("progress").dataset.status).toBe("no_remaining_terms"));
    expect(screen.getByTestId("progress-status").textContent).toBe("남은 학기 없음 — 목표까지 부족");
    expect(screen.getByTestId("average-per-term").textContent).toBe("계산할 수 없음 (남은 학기 0)");
    const checkCalls = server.calls.filter((c) => c.method === "POST" && c.path.endsWith("/checks"));
    expect(checkCalls.at(-1)!.body).toEqual({ remainingTerms: 0 });
    expect(screen.getByText(/승인된 기록만 합산합니다. 예정이거나 확인되지 않은 기록은/)).toBeTruthy();
  });

  it("목표가 확정되지 않으면(needs_review, targetPoints=null) 충족으로 표시하지 않는다", async () => {
    const server = roadmapServer(A, {
      [`POST /roadmaps/RM-${A.studentId}/checks`]: () =>
        json(200, {
          studentId: A.studentId,
          roadmapId: `RM-${A.studentId}`,
          version: 1,
          checks: { issues: [], credits: { plannedCredits: 6, plannedCreditsByTerm: { "2027-1": 6 }, earnedCredits: 0, issues: [] }, assessmentStatus: "checked", coverage: "loaded_rules_only", graduationDecision: "not_evaluated" },
          progress: { targetPoints: null, approvedPoints: 300, remainingPoints: null, plannedPoints: 40, projectedRemainingPoints: null, remainingTerms: 2, averagePerTerm: null, status: "needs_review" },
        }),
    });
    renderAt(server, "/roadmap");
    await waitFor(() => expect(screen.getByTestId("progress-status").textContent).toBe("목표 미확인 — 계산 보류"));
    expect(screen.queryByText(/충족/)).toBeNull();
    expect(screen.getByText("300pt")).toBeTruthy();
    expect(screen.getByTestId("progress").textContent).toContain("계획한 비교과의 예정 포인트40pt계획대로 받으면 남는 양계산 보류");
  });

  it("다른 탭에서 학생이 바뀌면 이전 학생의 늦은 로드맵 응답이 새 학생 화면을 덮어쓰지 않는다", async () => {
    const lateA = deferred<Response>();
    let firstA = true;
    const server = roadmapServer(A, {
      "GET /roadmaps": () => {
        if (server.box.current === A && firstA) {
          firstA = false;
          return lateA.promise;
        }
        return json(200, [server.stores[server.box.current.studentId].roadmap]);
      },
    });
    renderAt(server, "/roadmap");
    await screen.findByText("로드맵을 불러오는 중…");
    server.box.current = B; // 다른 탭에서 B로 전환
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.roadmap).toBe(`RM-${B.studentId}`));
    await act(async () => lateA.resolve(json(200, [server.stores[A.studentId].roadmap])));
    const table = screen.getByTestId("roadmap-items");
    expect([...table.querySelectorAll<HTMLElement>("[data-course-id]")].map((item) => item.dataset.courseId)).toEqual(["SYN-COURSE-03", "SYN-COURSE-04"]); // A의 SYN-COURSE-01은 없다
    expect(screen.getByTestId("roadmap-meta").dataset.roadmap).toBe(`RM-${B.studentId}`);
  });
});

describe("2027-1 이후 계획 (W2-GH-02)", () => {
  const course03 = "진로 프로젝트 실습 (SYN-COURSE-03)";
  const ready = () => waitFor(() => expect(screen.getByTestId("roadmap-meta")).toBeTruthy());
  const items = () => screen.getByTestId("roadmap-items");
  const formError = () => within(screen.getByRole("form", { name: "과목 추가" })).queryByRole("alert")?.textContent ?? null;
  const savedVersion = (version: string) => waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe(version));
  const viewTerm = (term: string) => fireEvent.change(screen.getByRole("combobox", { name: "학기별 보기" }), { target: { value: term } });

  it("2027-1·2027-2 계획을 저장하고 학기를 바꿔 보거나 다시 접속해도 저장 상태가 그대로다", async () => {
    const server = roadmapServer();
    const first = renderAt(server, "/roadmap");
    await ready();
    await addCourse("SYN-COURSE-03", "2027-1");
    await addCourse("SYN-COURSE-04", "2027-2");
    await confirmAndSave();
    await savedVersion("2");

    viewTerm("2027-2");
    expect(first.state.location.search).toBe("?term=2027-2");
    expect(items().textContent).toContain("SYN-COURSE-04");
    expect(items().textContent).not.toContain("SYN-COURSE-03");
    viewTerm("");
    expect(items().textContent).toContain("SYN-COURSE-03");

    cleanup(); // 다시 접속: 화면 상태 없이 서버 자료만으로 복원한다
    renderAt(server, "/roadmap?term=2027-2");
    await ready();
    expect(items().textContent).toContain("SYN-COURSE-04");
    expect(items().textContent).not.toContain("SYN-COURSE-01");
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
  });

  it("학기 보기를 바꿔도 저장 전 편집본은 그대로이고, 다른 학기에 넣은 항목은 바로 보인다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap?term=2027-1");
    await ready();
    await addCourse("SYN-COURSE-03", "2027-2");
    expect((screen.getByRole("combobox", { name: "학기별 보기" }) as HTMLSelectElement).value).toBe("2027-2");
    expect(within(items()).getByText("새 항목 · 저장 전")).toBeTruthy();
    viewTerm("2027-1");
    expect(items().textContent).not.toContain("SYN-COURSE-03");
    expect(screen.getByText(/저장하지 않은 변경: 추가 1개, 삭제 0개/)).toBeTruthy();
  });

  it.each([
    ["2027-3", /'2027-3'은\(는\) 쓸 수 없는 학기입니다/],
    ["2026-2", /2027-1부터 계획할 수 있습니다/],
    ["", /학기를 입력하세요/],
  ])("잘못된 학기 %j는 편집본에 넣기 전에 거부하고 서버에 보내지 않는다", async (term, message) => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await ready();
    await addCourse("SYN-COURSE-03", term);
    expect(formError()).toMatch(message);
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
    expect(patchBodies(server)).toHaveLength(0);
    // 고쳐서 다시 넣으면 오류가 사라지고, 고른 과목은 그대로 남아 있다.
    fireEvent.change(within(screen.getByRole("form", { name: "과목 추가" })).getByRole("combobox", { name: "학기" }), { target: { value: "2027-2" } });
    click("편집본에 추가");
    expect(formError()).toBeNull();
    expect(within(items()).getByText("새 항목 · 저장 전")).toBeTruthy();
  });

  it("이미 들은 과목은 인정이 확인되기 전이면 그렇다고 적고, 아직 듣지 않은 계획에는 적지 않는다", async () => {
    const server = roadmapServer();
    server.stores[A.studentId].roadmap.items[0].status = "completed";
    renderAt(server, "/roadmap");
    await ready();
    const row = (courseId: string) => items().querySelector(`[data-course-id="${courseId}"] small`)!.textContent;
    expect(row("SYN-COURSE-01")).toContain("이수 · 인정 확인 전");
    expect(row("SYN-COURSE-02")).not.toContain("인정");
  });

  it("같은 학기에 있는 과목은 다시 넣지 못하지만, 삭제 표시한 뒤 재추가는 할 수 있다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await ready();
    await addCourse("SYN-COURSE-01", "2027-1");
    expect(formError()).toContain("2027-1 계획에 이미 있습니다");
    click(`${course01} 2027-1 삭제`);
    await addCourse("SYN-COURSE-01", "2027-1");
    expect(formError()).toBeNull();
    await confirmAndSave();
    await savedVersion("2");
    const { items: sent } = patchBodies(server)[0];
    expect(sent.filter((i) => i.courseId === "SYN-COURSE-01")).toEqual([
      { courseId: "SYN-COURSE-01", term: "2027-1", kind: "course", status: "planned" },
    ]);
  });

  it("학기를 고치면 같은 itemId로 저장하고, 확인 화면에 바꾸기 전후를 보여 준다", async () => {
    const server = roadmapServer();
    const itemId = server.stores[A.studentId].roadmap.items[0].itemId;
    renderAt(server, "/roadmap");
    await ready();
    click(`${course01} 2027-1 수정`);
    const form = screen.getByRole("form", { name: `${course01} 2027-1 수정` });
    const input = within(form).getByRole("combobox", { name: "새 학기" });
    fireEvent.change(input, { target: { value: "2026-2" } });
    fireEvent.click(within(form).getByRole("button", { name: "편집본에 반영" }));
    expect(within(form).getByRole("alert").textContent).toContain("2027-1부터 계획할 수 있습니다");
    fireEvent.change(input, { target: { value: "2027-2" } });
    fireEvent.click(within(form).getByRole("button", { name: "편집본에 반영" }));
    expect(within(items()).getByText("수정 · 저장 전 (2027-1에서 바꿈)")).toBeTruthy();
    expect(patchBodies(server)).toHaveLength(0);

    click("저장하기");
    expect(screen.getByTestId("confirm-changes").textContent).toContain(`수정: 2027-1 · ${course01} → 2027-2 · ${course01} — 2027-2 개설 미확인`);
    click("확인하고 저장");
    await savedVersion("2");
    expect(patchBodies(server)[0].items[0]).toEqual({ itemId, courseId: "SYN-COURSE-01", term: "2027-2", kind: "course", status: "planned" });
  });

  it("수정 취소는 저장된 학기로 되돌리고 저장할 변경을 남기지 않는다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await ready();
    click(`${course01} 2027-1 수정`);
    fireEvent.change(screen.getByRole("combobox", { name: "새 학기" }), { target: { value: "2028-1" } });
    click("편집본에 반영");
    click(`${course01} 2028-1 수정 취소`);
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
    expect(within(items()).queryByText(/수정 · 저장 전/)).toBeNull();
  });

  it("409 뒤 학기 수정도 최신본 위에 다시 올려 확인을 받는다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await ready();
    const other = server.stores[A.studentId].roadmap;
    server.stores[A.studentId].roadmap = { ...other, version: 2, items: other.items.slice(0, 1) }; // 다른 탭이 두 번째 과목을 지웠다
    click(`${course01} 2027-1 수정`);
    fireEvent.change(screen.getByRole("combobox", { name: "새 학기" }), { target: { value: "2027-2" } });
    click("편집본에 반영");
    await confirmAndSave();
    await screen.findByTestId("latest-items");
    click("서버 최신본에 내 변경 다시 적용");
    expect(screen.getByText(/서버 저장본 2 위에 내 변경\(추가 0개, 수정 1개, 삭제 0개\)/)).toBeTruthy();
    expect(patchBodies(server)).toHaveLength(1);
    await confirmAndSave();
    await savedVersion("3");
    expect(patchBodies(server)[1]).toMatchObject({ expectedVersion: 2, items: [{ courseId: "SYN-COURSE-01", term: "2027-2" }] });
  });

  it("개설 자료가 없으면 저장하고 다시 접속해도 '2027-1 개설 미확인'이 남는다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await ready();
    await addCourse("SYN-COURSE-03", "2027-1");
    click("저장하기");
    expect(screen.getByTestId("confirm-changes").textContent).toContain(`추가: 2027-1 · ${course03} — 2027-1 개설 미확인`);
    click("확인하고 저장");
    await savedVersion("2");
    cleanup();
    renderAt(server, "/roadmap");
    await ready();
    expect(within(items()).getAllByText("2027-1 개설 미확인")).toHaveLength(3);
    expect(items().querySelector('[data-offering="confirmed"]')).toBeNull();
  });

  it("지난 학기 개설만 있으면 참고로만 적고, 그 학기의 공식 근거가 있을 때만 개설 확인으로 표시한다", async () => {
    const official = (term: string) => ({ term, status: "confirmed", sourceUrl: "https://www.hansung.ac.kr/timetable" });
    const catalog = [
      { ...courses[0], sourceStatus: "verified", offerings: [official("2026-2")] },
      { ...courses[1], sourceStatus: "verified", offerings: [official("2026-2"), official("2027-1")] },
    ];
    const server = roadmapServer(A, { "GET /catalog": () => json(200, { courses: catalog, rules: [], calendar: [] }) });
    renderAt(server, "/roadmap");
    await ready();
    expect(within(items()).getByText("2027-1 개설 미확인 (2026-2 개설 참고)")).toBeTruthy();
    expect(within(items()).getByText("2027-1 개설 확인").querySelector("a")!.getAttribute("href")).toBe("https://www.hansung.ac.kr/timetable");
  });

  it("서버가 활동 저장을 지원하지 않으면 이유를 알리고, 활동을 요청에 넣지 않는다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await ready();
    expect(screen.getByTestId("activities-unsupported").textContent).toContain("아직 비교과·학사제도·교외 활동 계획을 저장하지 못합니다");
    expect(screen.queryByRole("form", { name: "활동 추가" })).toBeNull();
    await addCourse("SYN-COURSE-03", "2027-2");
    await confirmAndSave();
    await savedVersion("2");
    expect("activities" in patchBodies(server)[0]).toBe(false);
  });

  it("지원하는 서버에서는 비교과·교외 활동을 학기별로 추가·수정·삭제하고 과목과 같은 version으로 저장한다", async () => {
    const server = roadmapServer();
    const store = server.stores[A.studentId];
    store.roadmap = { ...store.roadmap, activities: [{ activityId: "A1", kind: "program", title: "발표 실습 워크숍", term: "2027-1" }] };
    renderAt(server, "/roadmap");
    await ready();
    const form = screen.getByRole("form", { name: "활동 추가" });
    const fill = (kind: string, title: string, term: string) => {
      fireEvent.change(within(form).getByRole("combobox", { name: "종류" }), { target: { value: kind } });
      fireEvent.change(within(form).getByRole("textbox", { name: "활동 이름" }), { target: { value: title } });
      fireEvent.change(within(form).getByRole("combobox", { name: "학기" }), { target: { value: term } });
      fireEvent.click(within(form).getByRole("button", { name: "편집본에 활동 추가" }));
    };
    fill("external", "  ", "2027-2");
    expect(within(form).getByRole("alert").textContent).toBe("활동 이름을 입력하세요.");
    fill("program", "발표 실습 워크숍", "2027-1");
    expect(within(form).getByRole("alert").textContent).toContain("이미 있습니다");
    fill("external", "공모전 준비", "2027-2");
    expect(within(form).queryByRole("alert")).toBeNull();

    click("발표 실습 워크숍 2027-1 수정");
    fireEvent.change(screen.getByRole("combobox", { name: "새 학기" }), { target: { value: "2027-2" } });
    click("편집본에 반영");
    await confirmAndSave();
    await savedVersion("2");
    expect(patchBodies(server)[0].activities).toEqual([
      { activityId: "A1", kind: "program", title: "발표 실습 워크숍", term: "2027-2" },
      { kind: "external", title: "공모전 준비", term: "2027-2" },
    ]);
    expect(patchBodies(server)[0].items).toHaveLength(2);

    click("발표 실습 워크숍 2027-2 삭제");
    await confirmAndSave();
    await savedVersion("3");
    expect(screen.getByTestId("roadmap-activities").textContent).not.toContain("발표 실습 워크숍");
    expect(patchBodies(server)[1].activities).toHaveLength(1);
  });

  it("비교과의 예정 포인트는 인정된 포인트와 나누어 계산하고, 저장하지 않은 계획에서도 바로 보인다", async () => {
    const server = roadmapServer();
    const store = server.stores[A.studentId];
    store.roadmap = { ...store.roadmap, activities: [{ activityId: "A1", kind: "program", title: "발표 실습 워크숍", term: "2027-1", points: null }] };
    renderAt(server, "/roadmap");
    await ready();
    const progress = () => screen.getByTestId("progress").textContent;
    expect((await screen.findByTestId("progress")).textContent).not.toContain("예정 포인트"); // 적은 포인트가 없으면 0을 늘어놓지 않고 적는 법을 알린다
    expect(screen.getByText(/계획한 비교과에 예정 포인트를 적으면/)).toBeTruthy();

    const form = screen.getByRole("form", { name: "활동 추가" });
    const pointsBox = () => within(form).queryByRole<HTMLInputElement>("spinbutton", { name: "예정 포인트 (선택)" });
    const fill = (kind: string, title: string) => {
      fireEvent.change(within(form).getByRole("combobox", { name: "종류" }), { target: { value: kind } });
      fireEvent.change(within(form).getByRole("textbox", { name: "활동 이름" }), { target: { value: title } });
      fireEvent.change(within(form).getByRole("combobox", { name: "학기" }), { target: { value: "2027-1" } });
    };
    const add = () => fireEvent.click(within(form).getByRole("button", { name: "편집본에 활동 추가" }));
    fill("program", "합성 공모전");
    fireEvent.change(pointsBox()!, { target: { value: "50" } });
    add();
    expect(screen.getByText("2027년 1학기 · 비교과 · 예정 50pt")).toBeTruthy();
    expect(pointsBox()!.value).toBe(""); // 다음 활동에 앞의 포인트가 남지 않는다
    fireEvent.change(pointsBox()!, { target: { value: "30" } });
    fill("external", "합성 봉사");
    expect(pointsBox()).toBeNull(); // 교외 활동에는 학교 포인트가 없다
    add();
    await waitFor(() => expect(progress()).toContain("남은 양800pt계획한 비교과의 예정 포인트50pt계획대로 받으면 남는 양750pt"));
    expect(screen.getByText(/졸업에 얼마나 인정되는지는 학교가 정합니다/)).toBeTruthy();

    const setPoints = (value: string) => {
      click("발표 실습 워크숍 2027-1 수정");
      const edit = screen.getByRole("form", { name: "발표 실습 워크숍 2027-1 수정" });
      fireEvent.change(within(edit).getByRole("spinbutton", { name: "예정 포인트 (선택)" }), { target: { value } });
      click("편집본에 반영");
    };
    click("합성 봉사 2027-1 수정");
    expect(within(screen.getByRole("form", { name: "합성 봉사 2027-1 수정" })).queryByRole("spinbutton")).toBeNull();
    click("닫기");
    setPoints("20");
    expect(screen.getByText("수정 · 저장 전 (2027-1 · 예정 포인트 없음에서 바꿈)")).toBeTruthy();
    click("저장하기");
    expect(screen.getByTestId("confirm-changes").textContent).toContain("추가: 2027-1 · 합성 공모전 (예정 50pt)추가: 2027-1 · 합성 봉사수정: 2027-1 · 발표 실습 워크숍 → 2027-1 · 발표 실습 워크숍 (예정 20pt)");
    click("확인하고 저장");
    await savedVersion("2");
    expect(patchBodies(server)[0].activities).toEqual([
      { activityId: "A1", kind: "program", title: "발표 실습 워크숍", term: "2027-1", points: 20 },
      { kind: "program", title: "합성 공모전", term: "2027-1", points: 50 },
      { kind: "external", title: "합성 봉사", term: "2027-1" },
    ]);
    await waitFor(() => expect(progress()).toContain("예정 포인트70pt"));

    // 지우면 모른다는 뜻이라 보내지 않고, 수정을 취소하면 저장된 값으로 돌아온다.
    setPoints("");
    expect(screen.getByText("수정 · 저장 전 (2027-1 · 예정 20pt에서 바꿈)")).toBeTruthy();
    click("발표 실습 워크숍 2027-1 수정 취소");
    expect(screen.getByText("2027년 1학기 · 비교과 · 예정 20pt")).toBeTruthy();
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
  });

  it("다른 곳에서 먼저 저장했어도 고친 예정 포인트를 지키고, 서버 최신본의 예정 포인트를 함께 보여 준다", async () => {
    const server = roadmapServer();
    const store = server.stores[A.studentId];
    const workshop = { activityId: "A1", kind: "program", title: "발표 실습 워크숍", term: "2027-1", points: 20 };
    store.roadmap = { ...store.roadmap, activities: [workshop] };
    renderAt(server, "/roadmap");
    await ready();
    store.roadmap = { ...store.roadmap, version: 2, activities: [workshop, { ...workshop, activityId: "A2", title: "합성 공모전", points: 50 }, { activityId: "A3", kind: "after", title: "합성 대학원", term: "G2" }] };
    click("발표 실습 워크숍 2027-1 수정");
    fireEvent.change(within(screen.getByRole("form", { name: "발표 실습 워크숍 2027-1 수정" })).getByRole("spinbutton"), { target: { value: "30" } });
    click("편집본에 반영");
    await confirmAndSave();
    const latest = await screen.findByTestId("latest-items");
    expect(latest.textContent).toContain("2027-1 · 비교과 · 합성 공모전 (예정 50pt)");
    expect(latest.textContent).toContain("졸업 2년 차 · 졸업 후 · 합성 대학원");
    click("서버 최신본에 내 변경 다시 적용");
    await confirmAndSave();
    await savedVersion("3");
    expect(patchBodies(server)[1].activities!.map(({ title, points }) => [title, points])).toEqual([["발표 실습 워크숍", 30], ["합성 공모전", 50], ["합성 대학원", undefined]]);
  });

  const schoolSystems = {
    checkedOn: "2027-01-02",
    systems: [
      { id: "leave", name: "합성 휴학", about: "한 학기를 쉽니다.", who: "재학생입니다.", amount: "여섯 학기까지입니다.", apply: "방학 중에 신청합니다.", noCourses: true, url: "https://www.hansung.ac.kr/leave" },
      { id: "early", name: "합성 조기졸업", about: "먼저 졸업합니다.", who: "평점 기준이 있습니다.", amount: null, apply: "학기 중에 신청합니다.", noCourses: false, url: "https://www.hansung.ac.kr/early" },
    ],
  };

  it("학사제도를 학교 안내를 보며 골라 넣고, 과목을 들을 수 없는 제도가 담은 과목과 겹치면 알린다", async () => {
    const server = roadmapServer(A, { "GET /catalog": () => json(200, { courses, rules, calendar: [], schoolSystems }) });
    const store = server.stores[A.studentId];
    store.roadmap = { ...store.roadmap, activities: [{ activityId: "A1", kind: "system", title: "합성 휴학", term: "2027-1" }] };
    renderAt(server, "/roadmap");
    await ready();
    const row = (title: string) => within(screen.getByTestId("roadmap-activities")).getByText(title).closest("li")!;
    expect(row("합성 휴학").textContent).toContain("2027년 1학기 · 학사제도이 학기에 담은 과목이 있음");
    expect(within(row("합성 휴학")).getByText("대상과 신청 보기").closest("details")!.textContent).toContain("방학 중에 신청합니다.");
    click("합성 휴학 2027-1 삭제");
    expect(row("합성 휴학").textContent).not.toContain("담은 과목이 있음");
    click("합성 휴학 2027-1 삭제 취소");

    const form = within(screen.getByRole("form", { name: "활동 추가" }));
    const add = () => fireEvent.click(form.getByRole("button", { name: "편집본에 활동 추가" }));
    const pick = (label: string, value: string) => fireEvent.change(form.getByRole("combobox", { name: label }), { target: { value } });
    expect(form.queryByRole("combobox", { name: "제도" })).toBeNull(); // 비교과는 이름을 적는다
    pick("종류", "system");
    expect(form.queryByRole("textbox", { name: "활동 이름" })).toBeNull();
    expect(form.queryByRole("spinbutton")).toBeNull(); // 포인트는 비교과에만 있다
    pick("학기", "2027-1");
    add();
    expect(form.getByRole("alert").textContent).toBe("학사제도를 고르세요.");
    pick("제도", "leave");
    expect(form.getAllByRole("definition").map(({ textContent }) => textContent)).toEqual(["재학생입니다.", "여섯 학기까지입니다.", "방학 중에 신청합니다."]);
    expect(form.getByRole("link", { name: "학교 안내" }).getAttribute("href")).toBe("https://www.hansung.ac.kr/leave");
    expect(form.getByText(/2027-01-02에 확인한 내용입니다. 신청할 수 있는지는 앱이 판정하지 않습니다/)).toBeTruthy();
    add();
    expect(form.getByRole("alert").textContent).toBe("2027-1 계획에 이미 있습니다: 합성 휴학");
    pick("제도", "early");
    expect(form.getAllByRole("term").map(({ textContent }) => textContent)).toEqual(["대상", "신청"]); // 모르는 칸은 비워 두지 않고 뺀다
    add();
    expect(form.queryByRole("definition")).toBeNull(); // 다음에 고를 수 있게 비운다
    expect(row("합성 조기졸업").textContent).not.toContain("담은 과목이 있음"); // 과목을 들으면서 하는 제도다
    pick("제도", "own");
    fireEvent.change(form.getByRole("textbox", { name: "활동 이름" }), { target: { value: "합성 창업휴학" } });
    add();
    expect(row("합성 창업휴학").querySelector("details")).toBeNull(); // 목록에 없는 제도는 안내가 없다
    click("합성 휴학 2027-1 수정");
    fireEvent.change(screen.getByRole("combobox", { name: "새 학기" }), { target: { value: "2027-2" } });
    click("편집본에 반영");
    expect(row("합성 휴학").textContent).not.toContain("담은 과목이 있음");
    await confirmAndSave();
    await savedVersion("2");
    expect(patchBodies(server)[0].activities).toEqual([
      { activityId: "A1", kind: "system", title: "합성 휴학", term: "2027-2" },
      { kind: "system", title: "합성 조기졸업", term: "2027-1" },
      { kind: "system", title: "합성 창업휴학", term: "2027-1" },
    ]);
  });

  it("졸업 후 5년 계획을 해마다 글로 적고, 학기 목록에 섞지 않는다", async () => {
    const server = roadmapServer();
    const store = server.stores[A.studentId];
    store.roadmap = { ...store.roadmap, activities: [{ activityId: "A1", kind: "after", title: "합성 이직 준비", term: "G4" }, { activityId: "A2", kind: "after", title: "합성 유학", term: "G5" }] };
    renderAt(server, "/roadmap");
    await ready();
    expect(screen.getByText("계획한 활동이 없습니다. 비워 두어도 됩니다.", { exact: false })).toBeTruthy();
    const form = within(screen.getByRole("form", { name: "졸업 후 계획 추가" }));
    const text = () => form.getByRole("textbox", { name: "하고 싶은 일" }) as HTMLTextAreaElement;
    const add = () => fireEvent.click(form.getByRole("button", { name: "편집본에 계획 추가" }));
    add();
    expect(form.getByRole("alert").textContent).toBe("계획을 적으세요.");
    fireEvent.click(form.getByRole("button", { name: "추가 자격증" }));
    expect([text().value, document.activeElement]).toEqual(["추가 자격증: ", text()]);
    fireEvent.change(text(), { target: { value: "추가 자격증: 합성 기사 " } });
    fireEvent.click(form.getByRole("button", { name: "시험 응시" }));
    expect(text().value).toBe("추가 자격증: 합성 기사\n시험 응시: ");
    fireEvent.change(text(), { target: { value: "추가 자격증: 합성 기사\n시험 응시: 합성 영어와 합성 컴퓨터 활용 능력 시험" } });
    add();
    expect([form.queryByRole("alert"), text().value]).toEqual([null, ""]);
    const short = "추가 자격증: 합성 기사 시험 응시: 합성 영어와 합성 컴퓨터 활용 능력…"; // 긴 글은 단추 이름과 바뀐 내용에 앞부분만 쓴다
    expect(screen.getByRole("button", { name: `${short} 졸업 1년 차 삭제` })).toBeTruthy();
    expect(screen.getByText(short)).toBeTruthy();
    fireEvent.change(form.getByRole("combobox", { name: "언제" }), { target: { value: "G4" } });
    fireEvent.change(text(), { target: { value: "합성 이직 준비" } });
    add();
    expect(form.getByRole("alert").textContent).toBe("졸업 4년 차 계획에 이미 있습니다: 합성 이직 준비");

    const rows = () => within(screen.getByTestId("roadmap-after")).getAllByRole("listitem").map((row) => row.querySelector(".row-text")!.textContent);
    expect(rows()).toEqual(["추가 자격증: 합성 기사\n시험 응시: 합성 영어와 합성 컴퓨터 활용 능력 시험졸업 1년 차새 항목 · 저장 전", "합성 이직 준비졸업 4년 차", "합성 유학졸업 5년 차"]);
    expect([...(screen.getByRole("combobox", { name: "학기별 보기" }) as HTMLSelectElement).options].map(({ value }) => value)).toEqual(["", "2027-1"]);

    click("합성 이직 준비 졸업 4년 차 수정");
    const edit = within(screen.getByRole("form", { name: "합성 이직 준비 졸업 4년 차 수정" }));
    fireEvent.change(edit.getByRole("textbox"), { target: { value: " " } }); // 글을 적는 칸은 하나다
    fireEvent.click(edit.getByRole("button", { name: "편집본에 반영" }));
    expect(edit.getByRole("alert").textContent).toBe("계획을 적으세요.");
    fireEvent.change(edit.getByRole("textbox", { name: "하고 싶은 일" }), { target: { value: "합성 대학원 진학" } });
    fireEvent.change(edit.getByRole("combobox", { name: "언제" }), { target: { value: "G2" } });
    fireEvent.click(edit.getByRole("button", { name: "편집본에 반영" }));
    expect(screen.getByText("수정 · 저장 전 (졸업 4년 차 · 합성 이직 준비에서 바꿈)")).toBeTruthy();
    viewTerm("2027-1"); // 학기를 골라 보아도 졸업 후 계획은 그대로 보인다
    expect(rows()).toHaveLength(3);
    click("합성 유학 졸업 5년 차 삭제");
    click("저장하기");
    expect(screen.getByTestId("confirm-changes").textContent).toContain("추가: 졸업 1년 차 · 추가 자격증: 합성 기사\n시험 응시: 합성 영어와 합성 컴퓨터 활용 능력 시험수정: 졸업 4년 차 · 합성 이직 준비 → 졸업 2년 차 · 합성 대학원 진학삭제: 졸업 5년 차 · 합성 유학");
    click("확인하고 저장");
    await savedVersion("2");
    expect(patchBodies(server)[0].activities).toEqual([
      { activityId: "A1", kind: "after", title: "합성 대학원 진학", term: "G2" },
      { kind: "after", title: "추가 자격증: 합성 기사\n시험 응시: 합성 영어와 합성 컴퓨터 활용 능력 시험", term: "G1" },
    ]);
  });

  it("저장 전 편집이 있으면 다른 메뉴로 옮기기 전에 묻고, 남으면 편집본을 지킨다", async () => {
    const server = roadmapServer();
    const router = renderAt(server, "/roadmap");
    await ready();
    fireEvent.click(screen.getByRole("link", { name: "이번 주" })); // 편집이 없으면 바로 옮긴다
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    fireEvent.click(screen.getByRole("link", { name: "로드맵" }));
    await ready();
    await addCourse("SYN-COURSE-03", "2027-2");
    fireEvent.click(screen.getByRole("link", { name: "이번 주" }));
    expect(await screen.findByRole("alertdialog", { name: "저장하지 않은 변경" })).toBeTruthy();
    click("여기 남기");
    expect(router.state.location.pathname).toBe("/roadmap");
    expect(screen.getByText("새 항목 · 저장 전")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "이번 주" }));
    fireEvent.click(await screen.findByRole("button", { name: "변경을 버리고 이동" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    expect(patchBodies(server)).toHaveLength(0);
  });
});

describe("빈 로드맵 만들기 (W2-GH-02)", () => {
  /** 로드맵이 없는 학생. 만들면 현재 학생의 로드맵이 생긴다. */
  function emptyServer() {
    const created: string[] = [];
    const server: ReturnType<typeof roadmapServer> = roadmapServer(A, {
      "GET /roadmaps": () => json(200, created.includes(server.box.current.studentId) ? [{ ...server.stores[server.box.current.studentId].roadmap, items: [] }] : []),
      "POST /roadmaps": ({ body }) => {
        // 실제 서버처럼, 화면이 보던 학생과 지금 학생이 다르면 만들지 않는다.
        if ((body as { studentId: string }).studentId !== server.box.current.studentId) return apiError(409, "STUDENT_CHANGED", "학생이 바뀌었습니다.");
        created.push(server.box.current.studentId);
        return json(201, { ...server.stores[server.box.current.studentId].roadmap, items: [] });
      },
    });
    return { ...server, created };
  }

  it("빠르게 두 번 눌러도 하나만 만든다", async () => {
    const server = emptyServer();
    renderAt(server, "/roadmap");
    doubleClick(await screen.findByRole("button", { name: "빈 로드맵 만들기" }));
    expect(screen.getByRole("link", { name: "다른 로드맵에서 시작하기" }).getAttribute("href")).toBe("/explore");
    await screen.findByTestId("roadmap-meta");
    expect(server.created).toEqual([A.studentId]);
  });

  it("다른 탭에서 학생이 바뀐 것을 화면이 아직 몰라도, 다른 학생 쪽에 로드맵을 만들지 않는다", async () => {
    const server = emptyServer();
    renderAt(server, "/roadmap");
    const button = await screen.findByRole("button", { name: "빈 로드맵 만들기" });
    server.box.current = B; // 신호 없이 서버 학생만 바뀐 상태
    fireEvent.click(button);
    await screen.findByText(/서버의 현재 학생으로 다시 맞췄습니다/);
    expect(server.created).toEqual([]);
  });
});

describe("졸업 점검 (W2-GH-02, 재겸 계약 week2-v1)", () => {
  const area = (areaId: string, extra: Partial<GraduationArea>): GraduationArea => ({
    areaId, label: areaId, ruleId: null, metric: null, minimum: null, confirmed: null, projected: null, remaining: null, projectedRemaining: null,
    status: "needs_review", reason: "학번·소속·트랙·졸업시점 또는 예외 적용 여부를 확인해야 합니다.", sourceStatus: "needs_review", sources: [], ...extra,
  });
  const graduation = (extra: Partial<Graduation> = {}): Graduation => ({
    basis: { historyVersion: 1, roadmapVersion: 1 },
    status: "needs_review",
    pendingRecognitionCourseCodes: [],
    missingRequirements: [],
    areas: [
      area("total", { label: "시연 총학점", ruleId: "SYN-TOTAL-24", metric: "credits", minimum: 24, confirmed: 6, projected: 11, remaining: 18, projectedRemaining: 13, status: "missing", reason: "시연 총학점 요건을 아직 충족하지 못했습니다.", sourceStatus: "synthetic" }),
      area("liberal", { label: "공식 규칙 교양", ruleId: "R-LIB", metric: "credits", minimum: 6, confirmed: 6, projected: 6, remaining: 0, projectedRemaining: 0, status: "met", reason: "확정 이수·증빙으로 기준을 충족했습니다.", sourceStatus: "verified", sources: ["https://example.ac.kr/rule", "javascript:alert(1)"] }),
      area("cert", { label: "시연 프로젝트 증빙" }),
    ],
    ...extra,
  });
  const route = `GET /graduation?roadmapId=RM-${A.studentId}`;
  const areaRow = (id: string) => screen.getByTestId("graduation").querySelector(`tr[data-area="${id}"]`) as HTMLElement;
  const cells = (id: string) => within(areaRow(id)).getAllByRole("cell").map((cell) => cell.textContent);

  it("영역별 판정·숫자·이유·출처를 서버 값 그대로 보여 주고, 확인되지 않은 숫자를 0이나 충족으로 바꾸지 않는다", async () => {
    const missing = [{ ruleId: "SYN-BASIC-REGULAR", courseCode: "SYN-BASIC-01", courseTitle: "시연 전공기초 입문" }];
    const server = roadmapServer(A, { [route]: () => json(200, graduation({ missingRequirements: missing, pendingRecognitionCourseCodes: ["SYN-OLD-01"] })) });
    renderAt(server, "/roadmap");
    const view = await screen.findByTestId("graduation");
    const headings = within(view).getAllByRole("columnheader").map((th) => th.textContent);
    expect(headings).toEqual(["영역", "판정", "기준", "확정", "확정 잔여", "계획 포함 예상", "예상 잔여", "이유·출처"]);
    expect(cells("total").slice(0, 7)).toEqual(["시연 총학점", "부족", "24학점", "6학점", "18학점", "11학점", "13학점"]);
    expect(cells("total")[7]).toMatch(/아직 충족하지 못했습니다.*합성.*SYN-TOTAL-24/);
    expect(cells("cert").slice(0, 7)).toEqual(["시연 프로젝트 증빙", ...Array(6).fill("확인 필요")]);
    expect(cells("cert")[7]).toContain("적용할 규칙을 아직 정하지 못했습니다");
    // 공식 안내는 http(s) 링크만, 새 탭으로 연다
    const links = within(areaRow("liberal")).getAllByRole("link");
    expect(links.map((link) => [link.getAttribute("href"), link.getAttribute("rel")])).toEqual([["https://example.ac.kr/rule", "noreferrer"]]);
    expect(screen.getByTestId("missing-required").textContent).toContain("시연 전공기초 입문 (SYN-BASIC-01)");
    expect(view.textContent).toContain("확정에 넣지 않은 과목: SYN-OLD-01");
    expect(view.textContent).toContain("이력 저장본 1과 로드맵 저장본 1 기준");
    expect(view.textContent).toContain("실제 졸업 요건이 아닙니다");
    expect(screen.queryByTestId("graduation-modeled")).toBeNull();
  });

  it("계산한 항목이 모두 충족이어도 졸업 가능으로 적지 않는다", async () => {
    renderAt(roadmapServer(A, { [route]: () => json(200, graduation({ status: "modeled_requirements_met" })) }), "/roadmap");
    expect((await screen.findByTestId("graduation-modeled")).textContent).toMatch(/계산한 항목을 모두 충족했습니다.*졸업 가능 여부는 학과에 확인/);
  });

  it("계획을 저장하면 저장한 version으로 다시 점검한다", async () => {
    const server: ReturnType<typeof roadmapServer> = roadmapServer(A, {
      [route]: () => json(200, graduation({ basis: { historyVersion: 1, roadmapVersion: server.stores[A.studentId].roadmap.version } })),
    });
    renderAt(server, "/roadmap");
    await screen.findByText(/로드맵 저장본 1 기준/);
    click(`${course01} 2027-1 삭제`);
    await confirmAndSave();
    await screen.findByText(/로드맵 저장본 2 기준/);
  });

  it("졸업 점검이 없는 서버(week2-v1 전)에서는 구역을 보여 주지 않고, 기존 점검은 그대로다", async () => {
    const server = roadmapServer();
    renderAt(server, "/roadmap");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    await waitFor(() => expect(within(screen.getByRole("main")).queryByRole("heading", { name: "졸업 점검" })).toBeNull());
    expect(server.count("GET", `/graduation?roadmapId=RM-${A.studentId}`)).toBe(1);
  });

  it("점검에 실패하면 충족으로 보이지 않게 오류로 알리고 다시 시도할 수 있다", async () => {
    let fail = true;
    renderAt(roadmapServer(A, { [route]: () => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : json(200, graduation())) }), "/roadmap");
    const alert = (await screen.findByText("졸업 요건을 점검하지 못했습니다")).closest("[role=alert]") as HTMLElement;
    expect(screen.queryByTestId("graduation")).toBeNull();
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    await screen.findByTestId("graduation");
  });

  it("로드맵이 없는 예외 학생도 이력만으로 점검하고, 확인이 필요한 학적을 적는다", async () => {
    const transfer: Student = { ...A, studentId: "SYN-STU-03", cohortYear: null, admissionType: "transfer", exceptionStatus: null, graduationMonth: 202902 };
    const server = roadmapServer(A, {
      "GET /demo/sessions/current": () => json(200, { student: transfer }),
      "GET /roadmaps": () => json(200, []),
      "GET /graduation": () => json(200, graduation({ basis: { historyVersion: 0, roadmapVersion: null }, areas: [area("total", { label: "시연 총학점" })] })),
    });
    renderAt(server, "/roadmap");
    const view = await screen.findByTestId("graduation");
    expect(view.textContent).toContain("이력 저장본 0만으로 점검했습니다(로드맵 없음)");
    expect(view.textContent).toContain("입학연도 미확인, 편입, 대체인정 등 예외 여부 미확인, 졸업 예정 2029-02");
    expect(cells("total")[1]).toBe("확인 필요");
    expect(screen.getByRole("button", { name: "빈 로드맵 만들기" })).toBeTruthy();
  });

  it("대체인정이 승인된 학생을 '미확인'으로 적지 않는다", async () => {
    const approved: Student = { ...A, admissionType: "freshman", exceptionStatus: "approved_substitution" };
    renderAt(roadmapServer(A, { "GET /demo/sessions/current": () => json(200, { student: approved }), [route]: () => json(200, graduation()) }), "/roadmap");
    expect((await screen.findByTestId("graduation")).textContent).toContain("2026학번, 신입, 대체인정 승인, 졸업 예정 미확인");
  });
});

describe("세션 범위와 편집본 (GH-R3-01)", () => {
  it("동일 범위 유지: 같은 범위로 화면에 돌아오면 저장 전 편집본을 지키고, 범위가 바뀌면 비운다", async () => {
    const scope = { id: "scope-1" };
    const server = roadmapServer(A, {
      "GET /demo/sessions/current": () => json(200, { student: A, scopeId: scope.id }),
    });
    renderAt(server, "/roadmap");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    await addCourse("SYN-COURSE-03", "2027-2");
    expect(screen.getByText("새 항목 · 저장 전")).toBeTruthy();

    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(server.count("GET", "/demo/sessions/current")).toBe(2));
    expect(screen.getByText("새 항목 · 저장 전")).toBeTruthy(); // 같은 범위: 편집본 유지

    scope.id = "scope-2"; // 같은 학생을 고른 새 세션(새 소유자)
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await screen.findByText("같은 학생이지만 세션이 새로 시작되어, 이전 세션의 화면 자료를 비웠습니다.");
    await waitFor(() => expect(plannedCredits()).toBe("6학점"));
    expect(screen.queryByText("새 항목 · 저장 전")).toBeNull(); // 이전 범위의 편집본은 비운다
    expect(server.count("PATCH", `/roadmaps/${server.rid()}`)).toBe(0);
  });
});

describe("이번 주 할 일 (W1-FIX-GH-02)", () => {
  it("첫 행동·이어서·나중 목록을 나눠 보여 주고, 합성 일정의 빈 출처를 링크로 꾸미지 않는다", async () => {
    const server = roadmapServer();
    server.stores[A.studentId].roadmap.items = server.stores[A.studentId].roadmap.items.slice(1); // 필수과목 없음
    const router = renderAt(server, "/today");
    const top = await screen.findByTestId("top-action-card");
    expect(top.dataset.actionId).toBe("SYN-ACTION-01");
    expect(top.textContent).toContain("마감 2026. 12. 18. 23:59 (한국 시간)");
    expect(top.textContent).toContain("합성 일정 — 출처 링크 없음");
    expect(within(top).queryByRole("link", { name: "출처" })).toBeNull();
    const next = screen.getByTestId("next-actions");
    expect(within(next).getByText(/계획에 필수과목을 추가하거나/)).toBeTruthy();
    expect(within(next).getByRole("link", { name: "로드맵에서 고치기" })).toBeTruthy();
    expect(screen.getByTestId("later-actions-empty")).toBeTruthy();
    expect(screen.getByTestId("excluded-actions").textContent).toContain("1개");
    await waitFor(() => expect(screen.getByTestId("issues")).toBeTruthy());
    fireEvent.click(within(next).getByRole("link", { name: "로드맵에서 고치기" })); // 로드맵의 문제와 수정안으로 바로 간다
    await waitFor(() => expect([router.state.location.pathname, router.state.location.state]).toEqual(["/roadmap", { problems: true }]));
  });

  it("학습 행동의 '문항 풀러 가기'는 그 과목의 풀이 화면(mode=play, courseId)으로 간다 (W1-FIX-GH-04)", async () => {
    const learning = (actionId: string, courseId: string | null) => ({
      actionId,
      kind: "learning",
      reason: "합성 학습 자료로 문항 풀기",
      sourceStatus: "synthetic",
      sourceUrl: null,
      dueAt: null,
      status: "pending",
      priority: "learning",
      courseId,
    });
    const server = roadmapServer(B, {
      [`GET /today?roadmapId=RM-${B.studentId}`]: () =>
        json(200, {
          studentId: B.studentId,
          roadmapId: `RM-${B.studentId}`,
          version: 1,
          today: {
            asOf: "2026-12-17T09:00:00+09:00",
            timezone: "Asia/Seoul",
            topAction: learning("SYN-LEARN-01", "SYN-COURSE-02"),
            nextActions: [learning("SYN-LEARN-02", null)],
            laterActions: [],
            excludedActionIds: [],
          },
        }),
    });
    renderAt(server, "/today");
    const top = await screen.findByTestId("top-action-card");
    expect(within(top).getByRole("link", { name: "문항 풀러 가기" }).getAttribute("href")).toBe("/quests?mode=play&courseId=SYN-COURSE-02");
    const next = screen.getByTestId("next-actions");
    expect(within(next).getByRole("link", { name: "문항 풀러 가기" }).getAttribute("href")).toBe("/quests?mode=play");
  });

  it("topAction이 없으면 할 일이 없다고 표시한다", async () => {
    const server = roadmapServer(B, {
      [`GET /today?roadmapId=RM-${B.studentId}`]: () =>
        json(200, {
          studentId: B.studentId,
          roadmapId: `RM-${B.studentId}`,
          version: 1,
          today: { asOf: "2026-12-20T09:00:00+09:00", timezone: "Asia/Seoul", topAction: null, nextActions: [], laterActions: [], excludedActionIds: ["SYN-ACTION-01", "SYN-ACTION-EXPIRED"] },
        }),
    });
    renderAt(server, "/today");
    expect(await screen.findByTestId("no-top-action")).toBeTruthy();
    expect(screen.getByTestId("next-actions-empty")).toBeTruthy();
    expect(screen.getByTestId("excluded-actions").textContent).toContain("2개");
  });

  it("서버가 코드만 보낸 점검은 문장으로 보여 주고, 같은 점검은 한 줄로 묶는다", async () => {
    const check = (ruleId: string, reason: string) => ({
      actionId: `check:${ruleId}:${reason}:`,
      kind: "plan_check",
      reason,
      sourceStatus: "needs_review",
      sourceUrl: null,
      dueAt: null,
      status: "needs_review",
      priority: "later",
    });
    const server = roadmapServer(B, {
      [`GET /today?roadmapId=RM-${B.studentId}`]: () =>
        json(200, {
          studentId: B.studentId,
          roadmapId: `RM-${B.studentId}`,
          version: 1,
          today: {
            asOf: "2026-12-20T09:00:00+09:00",
            timezone: "Asia/Seoul",
            topAction: null,
            nextActions: [],
            laterActions: [check("SYN-RULE-01", "RULE_NEEDS_REVIEW"), check("SYN-RULE-02", "RULE_NEEDS_REVIEW"), check("SYN-RULE-03", "RECOGNITION_NEEDS_REVIEW")],
            excludedActionIds: [],
          },
        }),
    });
    renderAt(server, "/today");
    const rows = within(await screen.findByTestId("later-actions")).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("적용 여부를 판단하지 않았습니다.");
    expect(rows[0].textContent).toContain("같은 점검 2개");
    expect(rows[1].textContent).toContain("취득 학점에 넣지 않았습니다.");
    expect(rows[1].textContent).not.toContain("같은 점검");
    expect(screen.getByTestId("later-actions").textContent).not.toContain("NEEDS_REVIEW");
  });

  it("세션이 없으면 자료를 요청하지 않고 시작 화면으로 안내한다", async () => {
    const server = createFakeServer({
      "GET /demo/sessions/current": () => apiError(401, "SESSION_REQUIRED", "가상 세션을 먼저 시작하세요."),
    });
    renderAt(server, "/today");
    expect(await screen.findByRole("link", { name: "시작 화면에서 가상 학생 고르기" })).toBeTruthy();
    expect(server.calls.some((c) => c.path.startsWith("/today") || c.path.startsWith("/roadmaps"))).toBe(false);
  });
});
