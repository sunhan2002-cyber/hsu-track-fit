import { careerFixture } from "../test/careerFixture";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { loadDemoRecommendations, programs as samplePrograms } from "../features/recommendations/data";
import type { PlanCandidate, Program, RecommendationData, RecommendationLoader } from "../features/recommendations/model";
import type { History } from "../history/historyApi";
import type { Catalog, Course, Roadmap, RoadmapChange } from "../roadmap/roadmapApi";
import { RequireSession } from "../session/RequireSession";
import { SessionProvider } from "../session/SessionProvider";
import { apiError, createFakeServer, deferred, doubleClick, json, students, type Handler } from "../test/fakeServer";
import { reviewPreview, toRoadmapChange, type ApprovalInput } from "./approval";
import { RecommendationWorkspace } from "./RecommendationWorkspace";
import type { Recommendation } from "./recommendationsApi";

/*
 * '(표본)' 후보는 화면에서 켠 우영 합성 표본이고, 추천 API 응답은 재겸 week2-v1 서버를 호출해 확인한 모양에 맞춘 가짜다.
 * 실제 서버·DB 저장 근거는 E2E에 따로 남긴다.
 */

afterEach(cleanup);

const A = students.noGoal;
const B = students.withGoal;

const course = (courseId: string, title: string, extra: Partial<Course> = {}): Course => ({
  courseId,
  title,
  credits: 3,
  sourceStatus: "synthetic",
  applicabilityStatus: "applies",
  ...extra,
});
const catalog: Catalog = {
  courses: [course("SYN-COURSE-01", "자료구조 학습 실습"), course("SYN-COURSE-02", "소프트웨어 검증 실습"), course("SYN-COURSE-03", "진로 프로젝트 실습")],
  rules: [],
  calendar: [],
};
const roadmapOf = (studentId: string, version: number, items: [string, string][], activities?: Roadmap["activities"]): Roadmap => ({
  roadmapId: `RM-${studentId}`,
  studentId,
  version,
  name: "1안", isMain: true, sourceRoadmapId: null,
  updatedAt: "2026-12-26T00:00:00+00:00",
  items: items.map(([courseId, term], i) => ({ itemId: `I${i + 1}`, courseId, term, kind: "course", status: "planned", recognitionStatus: "needs_review" })),
  ...(activities && { activities }),
});

describe("승인 전 확인 (W2-GH-03)", () => {
  const major: PlanCandidate = { kind: "major", id: "demo-major", title: "자료구조 기초 (표본)", courseId: "SYN-COURSE-01", sourceKind: "synthetic", offeredTerm: "2027-1", offering: "unverified" };
  const general: PlanCandidate = { kind: "general", id: "demo-general", title: "소프트웨어 검증 실습", courseId: "SYN-COURSE-02", sourceKind: "official", offeredTerm: "2026-2", offering: "past" };
  const source = { kind: "synthetic", label: "합성 표본", checkedOn: "2026-12-24" } as const;
  const workshop: Program = {
    id: "P1", title: "발표 실습 워크숍", organizer: "합성 기관", eligibility: "all", tags: ["presentation"], source,
    application: { opensAt: "2026-12-24T09:00:00+09:00", closesAt: "2027-01-04T18:00:00+09:00" },
  };
  const program: PlanCandidate = { kind: "program", id: "P1", title: "발표 실습 워크숍", sourceKind: "synthetic" };
  const data: RecommendationData = {
    kind: "synthetic",
    observed: [],
    graduation: null,
    courses: [{ id: "demo-major", courseId: "SYN-COURSE-01", title: major.title, kind: "major", term: "2027-1", offering: "unverified", tags: [], reason: "문제 해결 과정을 구조화합니다.", source }],
  };
  const review = (items: PlanCandidate[], extra: Partial<ApprovalInput> = {}) =>
    reviewPreview({
      preview: { studentId: A.studentId, term: "2027-1", goal: null, items },
      roadmap: roadmapOf(A.studentId, 3, []),
      catalog,
      history: null,
      profile: { studentId: A.studentId, trackIds: [], cohortYear: 2026, goal: null },
      data,
      programs: [workshop],
      choices: {},
      now: Date.parse("2026-12-26T12:00:00+09:00"),
      ...extra,
    });

  it("추천 이유·출처와 확인할 조건을 보여 주고, 저장 이름은 과목 목록 이름을 쓴다", () => {
    const [first, second] = review([major, general]).items;
    expect(first).toMatchObject({ name: "자료구조 학습 실습 (SYN-COURSE-01)", blocked: null, reason: "문제 해결 과정을 구조화합니다.", source });
    expect(first.checks.join(" ")).toContain("2027-1 개설 미확인: 그 학기 공식 시간표");
    expect(first.checks.join(" ")).toContain("추천에 나온 이름은 '자료구조 기초 (표본)'입니다");
    expect(first.checks.join(" ")).toContain("합성 표본입니다");
    expect(second.checks.join(" ")).toContain("2027-1 개설 미확인 (2026-2 개설 참고)");
    expect(second.checks.join(" ")).not.toContain("추천에 나온 이름은"); // 이름이 같으면 적지 않는다
    expect(second.reason).toBeNull(); // 자료에 없는 이유를 지어내지 않는다
  });

  it("추천이 알려 준 졸업 요건만 과목에 연결하고, 없으면 지어내지 않는다", () => {
    const linked = { ...data, courses: [{ ...data.courses[0], ruleId: "R-1" }] };
    const rule = { ruleId: "R-1", area: "전공기초", status: "부족", remainingCredits: null, explanation: "아직 부족합니다." };
    const requirement = (given: Recommendation) => review([major], { data: given }).items[0].requirement;
    expect(requirement({ ...linked, graduation: [rule] })).toMatchObject({ ruleId: "R-1", area: "전공기초", status: "부족" });
    expect(requirement({ ...linked, graduation: [{ ...rule, ruleId: "R-2" }] })).toBeNull();
    expect(requirement({ ...data, graduation: [rule] })).toBeNull();
  });

  it("개설이 확인되지 않은 추천 학기는 다른 학기로 바꿔도 '개설 참고'로 쓰지 않는다", () => {
    const checks = (candidate: PlanCandidate) => review([candidate], { choices: { "major:demo-major": { term: "2027-2" } } }).items[0].checks[0];
    expect(checks(major)).toContain("2027-2 개설 미확인: ");
    expect(checks({ ...major, offeredTerm: "2026-2", offering: "past" })).toContain("2027-2 개설 미확인 (2026-2 개설 참고)");
  });

  it("승인하면 저장할 편집본에는 기존 계획과, 고른 것 중 저장할 수 있는 것만 들어간다", () => {
    const roadmap = roadmapOf(A.studentId, 3, [["SYN-COURSE-03", "2027-2"]]);
    const { draft } = review([major, general], { roadmap, choices: { "general:demo-general": { excluded: true }, "major:demo-major": { term: "2027-2" } } });
    expect(toRoadmapChange(draft)).toEqual({
      expectedVersion: 3,
      items: [
        { itemId: "I1", courseId: "SYN-COURSE-03", term: "2027-2", kind: "course", status: "planned" },
        { courseId: "SYN-COURSE-01", term: "2027-2", kind: "course", status: "planned" },
      ],
      activities: undefined,
      reason: "추천에서 고른 항목을 넣음", // 저장본 이력에 남는다
    });
  });

  it.each([
    ["과목 목록에 없는 과목", { ...major, courseId: "UNKNOWN" }, {}, "과목 목록에 없는 과목"],
    ["과목코드가 없는 후보", { ...major, courseId: undefined }, {}, "과목코드 없음"],
    ["이미 계획한 과목", major, { roadmap: roadmapOf(A.studentId, 3, [["SYN-COURSE-01", "2027-1"]]) }, "2027-1 계획에 이미 있습니다"],
    ["지난 학기", major, { choices: { "major:demo-major": { term: "2026-2" } } }, "2027-1부터 계획할 수 있습니다"],
    ["활동을 저장하지 못하는 서버의 비교과", program, {}, "아직 비교과 계획을 저장하지 못합니다"],
  ] as const)("%s은(는) 이유와 함께 막고 저장할 편집본에서 뺀다", (_, candidate, extra, message) => {
    const { items, draft } = review([candidate], extra);
    expect(items[0].blocked).toContain(message);
    expect(draft.items.filter((item) => !item.itemId)).toHaveLength(0);
  });

  it("같은 과목을 전공·교양 후보로 두 번 골라도 한 번만 넣는다", () => {
    const { items, draft } = review([major, { ...general, courseId: "SYN-COURSE-01" }]);
    expect(items.map((item) => item.blocked)).toEqual([null, "2027-1 계획에 이미 있습니다."]);
    expect(draft.items).toHaveLength(1);
  });

  it("이미 들은 과목·다른 학기 계획·적용 미확인은 막지 않고 확인할 조건으로 알린다", () => {
    const history: History = {
      studentId: A.studentId, version: 1, goal: null, interests: [], activities: [],
      courses: [{ recordId: "R1", courseCode: "syn-course-01", term: "2026-1", title: "자료구조", credits: 3, category: null, trackSlot: null, status: "completed", recognitionStatus: "approved" }],
    };
    const { items } = review([major], {
      history,
      roadmap: roadmapOf(A.studentId, 3, [["SYN-COURSE-01", "2028-1"]]),
      catalog: { ...catalog, courses: [course("SYN-COURSE-01", "자료구조 학습 실습", { applicabilityStatus: "needs_review", sourceStatus: "needs_review" })] },
    });
    const checks = items[0].checks.join(" ");
    expect(items[0].blocked).toBeNull();
    expect(checks).toContain("내 이력에 있는 과목입니다(2026-1 이수)");
    expect(checks).toContain("다른 학기(2028-1) 계획에도 있는 과목");
    expect(checks).toContain("내 학번·대학·트랙에 적용되는 과목인지 확인이 필요합니다");
  });

  it("활동을 저장하는 서버에서는 비교과를 활동으로 넣되, 마감·대상 불일치는 승인할 때 다시 막는다", () => {
    const roadmap = roadmapOf(A.studentId, 3, [], []);
    const open = review([program], { roadmap });
    expect(toRoadmapChange(open.draft).activities).toEqual([{ kind: "program", title: "발표 실습 워크숍", term: "2027-1" }]);
    expect(open.items[0].reason).toBe("관련 역량: 발표");
    const reasonOf = (change: object) => review([program], { roadmap, programs: [{ ...workshop, ...change }] }).items[0].reason;
    expect(reasonOf({ tags: [], matchReason: "참여 활동과 관련된 프로그램 주제 탐색" })).toBe("참여 활동과 관련된 프로그램 주제 탐색");
    expect(reasonOf({ tags: [] })).toBeNull();
    expect(review([program], { roadmap, now: Date.parse("2027-01-05T00:00:00+09:00") }).items[0].blocked).toBe("모집이 끝난 프로그램입니다.");
    const onlyB = { ...workshop, eligibility: { trackIds: ["SYN-TRACK-02"] } };
    const profile = { studentId: A.studentId, trackIds: ["SYN-TRACK-01"], cohortYear: 2026, goal: null };
    expect(review([program], { roadmap, programs: [onlyB], profile }).items[0].blocked).toBe("신청 대상이 아닌 프로그램입니다.");
    const unknown = review([program], { roadmap, programs: [{ ...workshop, application: null }] }).items[0];
    expect(unknown.blocked).toBeNull();
    expect(unknown.checks.join(" ")).toContain("신청 일정과 대상이 확인되지 않았습니다");
  });

  it("공고에 적힌 포인트는 예정으로 함께 넣고, 적혀 있지 않으면 지어내지 않는다", () => {
    const roadmap = roadmapOf(A.studentId, 3, [], []);
    const known = review([program], { roadmap, programs: [{ ...workshop, points: 20 }] });
    expect(toRoadmapChange(known.draft).activities).toEqual([{ kind: "program", title: "발표 실습 워크숍", term: "2027-1", points: 20 }]);
    expect(known.items[0].points).toBe(20);
    expect(known.items[0].checks.join(" ")).toContain("예정 포인트는 공고에 적힌 값입니다. 졸업에 얼마나 인정되는지는 학교가 정합니다.");
    const silent = review([program], { roadmap, programs: [{ ...workshop, points: null }] });
    expect(silent.items[0].points).toBeNull();
    expect(silent.items[0].checks.join(" ")).not.toContain("예정 포인트");
  });
});

type ServerOptions = {
  history?: History;
  activities?: Roadmap["activities"];
  /** 추천 API(week2-v1)가 있는 서버일 때의 응답. */
  recommendations?: () => Recommendation | Response;
  overrides?: Record<string, Handler>;
};

/** 학생별 로드맵을 가진 가짜 서버. 이력·추천 API는 week2-v1 전 서버처럼 없는 경로(404)가 기본이다. */
function planServer(options: ServerOptions = {}) {
  const box = { current: A, history: options.history };
  const stores: Record<string, Roadmap> = {
    [A.studentId]: roadmapOf(A.studentId, 1, [["SYN-COURSE-03", "2027-1"]], options.activities),
    [B.studentId]: roadmapOf(B.studentId, 1, []),
  };
  const save: Handler = ({ body }) => {
    const change = body as RoadmapChange;
    const current = stores[A.studentId];
    if (change.expectedVersion !== current.version) {
      return json(409, { code: "VERSION_CONFLICT", message: "다른 곳에서 먼저 수정됐습니다.", requestId: "req-409", details: { currentVersion: current.version } });
    }
    if (change.expectedHistoryVersion !== undefined) {
      if (!options.recommendations) return apiError(400, "INVALID_INPUT", "extra_forbidden"); // week2-v1 전 서버는 모르는 칸을 거부한다
      if (change.expectedHistoryVersion !== (box.history?.version ?? 0)) {
        return json(409, { code: "HISTORY_CHANGED", message: "추천을 만든 뒤 이력이 바뀌었습니다.", requestId: "req-409h", details: { currentHistoryVersion: box.history?.version } });
      }
    }
    stores[A.studentId] = {
      ...current,
      version: current.version + 1,
      items: change.items.map((item, i) => ({ ...item, itemId: item.itemId ?? `N${i}`, recognitionStatus: "needs_review" })),
      activities: current.activities && (change.activities ?? []).map((a, i) => ({ ...a, activityId: a.activityId ?? `NA${i}` })),
    };
    return json(200, stores[A.studentId]);
  };
  const server = createFakeServer({
    "GET /careers": () => json(200,careerFixture(A.studentId,options.history?.version??0)),
    "GET /demo/sessions/current": () => json(200, { student: box.current, scopeId: "scope-1" }),
    "GET /demo/students": () => json(200, [A, B]),
    "GET /catalog": () => json(200, catalog),
    "GET /roadmaps": () => json(200, [stores[box.current.studentId]]),
    [`GET /roadmaps/RM-${A.studentId}`]: () => json(200, stores[A.studentId]),
    [`PATCH /roadmaps/RM-${A.studentId}`]: save,
    ...(options.history && { "GET /history": () => json(200, box.history) }),
    ...(options.recommendations && {
      "GET /recommendations": () => {
        const answer = options.recommendations!();
        return answer instanceof Response ? answer : json(200, answer);
      },
    }),
    ...options.overrides,
  });
  return { ...server, box, stores, save, patches: () => server.calls.filter((c) => c.method === "PATCH").map((c) => c.body as RoadmapChange) };
}

function open(server: ReturnType<typeof createFakeServer>, load?: RecommendationLoader) {
  const router = createMemoryRouter(
    load
      ? [{
          path: "*",
          element: (
            <SessionProvider api={server.api}>
              <RequireSession>{(student, epoch) => <RecommendationWorkspace key={`${student.studentId}:${epoch}`} student={student} load={load} />}</RequireSession>
            </SessionProvider>
          ),
        }]
      : buildRoutes({ labEnabled: false, api: server.api }),
    { initialEntries: ["/recommendations"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
const pick = {
  major: "자료구조 기초 (표본) 담기",
  general: "발표와 글쓰기 (표본) 담기",
  program: "발표 실습 워크숍 담기",
};

const sampleBox = () => screen.queryByRole("checkbox", { name: /합성 표본 과목도 보기/ }) as HTMLInputElement | null;
/** 합성 표본 과목은 기본으로 꺼져 있다. 선택·승인 화면을 확인하는 검사에서만 켠다. */
async function showSamples() {
  await waitFor(() => expect(sampleBox()).toBeTruthy());
  if (!sampleBox()!.checked) fireEvent.click(sampleBox()!);
  await screen.findByRole("button", { name: pick.general });
}

/** 우영 화면에서 후보를 고르고 '로드맵에 넣기'를 누른다. */
async function preview(...names: string[]) {
  if (names.some((name) => name.includes("(표본)"))) await showSamples();
  for (const name of names) await click(name);
  await click(/로드맵에 넣기$/);
  return screen.findByTestId("approval");
}
const items = () => screen.findByTestId("approval-items");

describe("추천 승인 화면 (W2-GH-03)", () => {
  it("미리보기·취소는 저장 0회이고, 변경 전후·이유·학기·조건을 보여 준다", async () => {
    const server = planServer();
    open(server);
    await preview(pick.major, pick.general);
    expect((await items()).textContent).toContain("문제 해결 과정을 구조화하는 전공 후보입니다.");
    expect((await items()).textContent).toContain("2027-1 개설 미확인 (2026-2 개설 참고)");
    const diff = screen.getByTestId("approval-diff").textContent!;
    expect(diff).toContain("변경 전 (저장본 1)");
    expect(diff).toContain("진로 프로젝트 실습"); // 지금 계획
    expect(diff).toContain("자료구조 학습 실습 (SYN-COURSE-01), 소프트웨어 검증 실습 (SYN-COURSE-02)"); // 추가될 것
    expect(document.activeElement?.textContent).toBe("로드맵에 넣기 전 확인"); // 키보드·화면낭독기 위치를 옮긴다
    await click("승인 취소");
    expect(screen.queryByTestId("approval")).toBeNull();
    expect(screen.getByText(/승인을 취소했습니다. 저장한 것은 없습니다/)).toBeTruthy();
    expect(server.patches()).toHaveLength(0);
    expect(server.stores[A.studentId].version).toBe(1);
  });

  it("빠르게 두 번 눌러도 고른 항목만 한 번 저장하고, 기존 계획은 그대로 둔다", async () => {
    const server = planServer();
    open(server);
    await preview(pick.major, pick.general);
    fireEvent.change(within(await items()).getByRole("combobox", { name: "자료구조 학습 실습 (SYN-COURSE-01) 학기" }), { target: { value: "2027-2" } });
    fireEvent.click(within(await items()).getByRole("checkbox", { name: "소프트웨어 검증 실습 (SYN-COURSE-02) 넣기" }));
    doubleClick(screen.getByRole("button", { name: "승인하고 1개 저장" }));
    const done = await screen.findByTestId("approval-done");
    expect(done.textContent).toContain("2027-2 · 자료구조 학습 실습 (SYN-COURSE-01)");
    expect(server.patches()).toEqual([
      {
        expectedVersion: 1,
        items: [
          { itemId: "I1", courseId: "SYN-COURSE-03", term: "2027-1", kind: "course", status: "planned" },
          { courseId: "SYN-COURSE-01", term: "2027-2", kind: "course", status: "planned" },
        ],
        reason: "추천에서 고른 항목을 넣음",
      },
    ]);
    expect(screen.queryByRole("button", { name: /승인하고/ })).toBeNull(); // 저장한 승인을 다시 보낼 수 없다
  });

  it("계획이 여러 안이면 대표 계획에 넣는다는 것과 그 이름을 알리고, 대표 계획에만 저장한다", async () => {
    const other = { ...roadmapOf(A.studentId, 7, [["SYN-COURSE-02", "2028-1"]]), roadmapId: "RM-OTHER", name: "2안", isMain: false };
    const server = planServer({ overrides: { "GET /roadmaps": () => json(200, [{ ...server.stores[A.studentId], name: "빅데이터 중심" }, other]) } });
    open(server);
    await preview(pick.major);
    expect(screen.getByTestId("approval-plan").textContent).toBe("대표 계획 '빅데이터 중심'에 넣습니다. 대표는 로드맵에서 바꿀 수 있습니다.");
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    expect(screen.getByTestId("approval-plan").textContent).toContain("'빅데이터 중심'에 넣었습니다");
    expect(server.calls.filter(({ method }) => method === "PATCH").map(({ path }) => path)).toEqual([`/roadmaps/RM-${A.studentId}`]);
    cleanup();
    open(planServer());
    await preview(pick.major);
    expect(screen.queryByTestId("approval-plan")).toBeNull(); // 하나뿐이면 어느 계획인지 적지 않는다
  });

  it("저장한 뒤 같은 후보를 다시 골라도 이미 있는 계획이라 다시 저장하지 않는다", async () => {
    const server = planServer();
    open(server);
    await preview(pick.major);
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    await click(pick.major); // 저장하면 담은 것을 비우므로 다시 담는다
    await click(/로드맵에 넣기$/);
    expect((await items()).textContent).toContain("저장 안 함: 2027-1 계획에 이미 있습니다.");
    expect(screen.queryByTestId("approval-stale")).toBeNull(); // 내가 방금 저장한 것은 낡은 추천이 아니다
    expect(screen.getByRole("button", { name: "승인하고 0개 저장" }).hasAttribute("disabled")).toBe(true);
    expect(server.patches()).toHaveLength(1);
  });

  it("추천을 고르는 동안 로드맵이 바뀌었으면 알리고, 최신본 기준으로 비교·저장한다", async () => {
    const server = planServer();
    open(server);
    await showSamples();
    server.stores[A.studentId] = roadmapOf(A.studentId, 4, [["SYN-COURSE-02", "2027-1"]]); // 다른 탭에서 저장
    await preview(pick.major, pick.general);
    expect((await screen.findByTestId("approval-stale")).textContent).toContain("저장본 1에서 4(으)로");
    expect((await items()).querySelector('[data-key="general:demo-general"]')!.textContent).toContain("이미 있습니다");
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    expect(server.patches()).toHaveLength(1);
    expect(server.patches()[0]).toMatchObject({ expectedVersion: 4, items: [{ courseId: "SYN-COURSE-02" }, { courseId: "SYN-COURSE-01" }] });
  });

  it("승인 순간 409면 저장하지 않고, 최신본과 다시 비교해 다시 승인받는다", async () => {
    const server = planServer();
    open(server);
    await preview(pick.major);
    await items();
    server.stores[A.studentId] = roadmapOf(A.studentId, 2, [["SYN-COURSE-03", "2027-1"], ["SYN-COURSE-02", "2027-1"]]);
    await click("승인하고 1개 저장");
    expect((await screen.findByTestId("approval-conflict")).textContent).toContain("저장하지 않았습니다");
    expect(server.stores[A.studentId].items).toHaveLength(2); // 이전 변경이 적용되지 않았다
    expect(screen.getByRole("button", { name: "승인하고 1개 저장" }).hasAttribute("disabled")).toBe(true);
    await click("최신본과 다시 비교");
    await waitFor(() => expect(screen.getByTestId("approval-diff").textContent).toContain("소프트웨어 검증 실습"));
    expect(server.patches()).toHaveLength(1); // 다시 비교만으로는 저장하지 않는다
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    expect(server.patches()[1]).toMatchObject({ expectedVersion: 2 });
    expect(server.stores[A.studentId].items).toHaveLength(3);
  });

  it("저장 응답이 늦는 사이 학생이 바뀌면 이전 학생의 승인 화면과 결과를 남기지 않는다", async () => {
    const late = deferred<Response>();
    const server = planServer({ overrides: { [`PATCH /roadmaps/RM-${A.studentId}`]: () => late.promise } });
    open(server);
    await preview(pick.major);
    await click("승인하고 1개 저장");
    await waitFor(() => expect(server.patches()).toHaveLength(1));
    server.box.current = B;
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await screen.findByText(new RegExp(`학생 ${B.studentId} · 현재 목표`));
    await act(async () => late.resolve(json(200, roadmapOf(A.studentId, 2, [["SYN-COURSE-01", "2027-1"]]))));
    expect(screen.queryByTestId("approval")).toBeNull();
    expect(screen.queryByTestId("approval-done")).toBeNull();
    expect(screen.queryByText(new RegExp(`학생 ${A.studentId}`))).toBeNull();
  });

  it("다른 탭에서 학생이 바뀐 것을 화면이 아직 몰라도, 승인할 때 확인해 저장하지 않는다", async () => {
    const server = planServer();
    open(server);
    await preview(pick.major);
    await items();
    server.box.current = B; // 신호 없이 서버 학생만 바뀐 상태
    await click("승인하고 1개 저장");
    await screen.findByText(new RegExp(`학생 ${B.studentId} · 현재 목표`));
    expect(server.patches()).toHaveLength(0);
    expect(screen.queryByTestId("approval")).toBeNull();
  });

  it("저장 응답을 못 받으면 성공으로 보이지 않게 하고, 다시 비교하면 이미 저장된 것을 알아본다", async () => {
    const server = planServer();
    server.routes[`PATCH /roadmaps/RM-${A.studentId}`] = async (request) => {
      await server.save(request); // 서버에는 저장됐지만 응답이 끊겼다
      throw new TypeError("Failed to fetch");
    };
    open(server);
    await preview(pick.major);
    await click("승인하고 1개 저장");
    expect((await screen.findByText("승인한 항목을 저장하지 못했습니다")).closest("[role=alert]")!.textContent).toContain("NETWORK_ERROR");
    expect(screen.queryByTestId("approval-done")).toBeNull();
    await click("최신본과 다시 비교");
    await waitFor(async () => expect((await items()).textContent).toContain("2027-1 계획에 이미 있습니다"));
    expect(server.patches()).toHaveLength(1);
  });

  it("추천을 받지 못하면(AI 실패 포함) 오류로 알리고, 다시 받을 수 있으며 로드맵은 바뀌지 않는다", async () => {
    const server = planServer();
    let fail = true;
    const data: RecommendationData = { kind: "synthetic", observed: [], courses: [], graduation: null };
    open(server, async () => {
      if (fail) throw new Error("추천 생성에 실패했습니다.");
      return data;
    });
    expect((await screen.findByText("추천 자료를 불러오지 못했습니다")).closest("[role=alert]")!.textContent).toContain("추천 생성에 실패했습니다.");
    expect(screen.queryByRole("button", { name: /로드맵에 넣기$/ })).toBeNull();
    fail = false;
    await click("다시 시도");
    expect((await screen.findAllByText("조건에 맞는 교과 후보가 없습니다.")).length).toBe(2); // 추천할 과목이 없는 경우
    expect(server.patches()).toHaveLength(0);
  });

  it("로드맵 자료를 불러오지 못하면 후보만 보여 주고 승인으로 넘어가지 않는다", async () => {
    const server = planServer({ overrides: { "GET /catalog": () => apiError(500, "INTERNAL_ERROR", "서버 오류") } });
    open(server);
    await screen.findByText("로드맵을 불러오지 못해 지금은 후보만 볼 수 있습니다");
    await showSamples();
    await click(pick.major);
    expect(screen.getByRole("button", { name: /로드맵에 넣기$/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("로드맵이 있어야 담은 후보를 넣을 수 있습니다.")).toBeTruthy();
    expect(screen.queryByTestId("approval")).toBeNull();
    expect(server.patches()).toHaveLength(0);
  });

  it("활동을 저장하지 못하는 서버(week2-v1 전)에서는 비교과가 저장되지 않는다고 밝히고 과목만 저장한다", async () => {
    const server = planServer();
    open(server);
    await preview(pick.major, pick.program);
    expect((await items()).querySelector('[data-key="program:SYN-SPEECH-LAB"]')!.textContent).toContain("저장 안 함: 이 서버는 아직 비교과 계획을 저장하지 못합니다.");
    await click("승인하고 1개 저장");
    expect((await screen.findByTestId("approval-done")).textContent).not.toContain("발표 실습 워크숍");
    expect(server.patches()[0].items).toHaveLength(2);
    expect("activities" in server.patches()[0]).toBe(false);
  });

  it("활동을 저장하는 서버(week2-v1)에서는 전공·교양·비교과를 한 번에 저장한다", async () => {
    const server = planServer({ activities: [] });
    open(server);
    await preview(pick.major, pick.general, pick.program);
    await click("승인하고 3개 저장");
    await screen.findByTestId("approval-done");
    expect(server.patches()).toHaveLength(1);
    expect(server.patches()[0].activities).toEqual([{ kind: "program", title: "발표 실습 워크숍", term: "2027-1" }]);
  });

  it("비교과 카드와 승인 화면에 공고의 포인트를 예정으로 보이고, 승인하면 그대로 저장한다", async () => {
    const server = planServer({ activities: [{ activityId: "A1", kind: "program", title: "합성 독서 모임", term: "2027-1", points: 10 }] });
    open(server, async (profile, signal) => ({
      ...(await loadDemoRecommendations(profile, signal)),
      programs: samplePrograms.map((found) => (found.id === "SYN-SPEECH-LAB" ? { ...found, points: 20 } : found)),
    }));
    const card = (await screen.findByRole("button", { name: pick.program })).closest("article")!;
    expect(card.textContent).toContain("예정 20pt");
    await preview(pick.program);
    expect((await items()).textContent).toContain("예정 20pt");
    expect(screen.getByTestId("approval-diff").textContent).toContain("진로 프로젝트 실습, 합성 독서 모임 (예정 10pt)발표 실습 워크숍 (예정 20pt)");
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    expect(server.patches()[0].activities).toEqual([
      { activityId: "A1", kind: "program", title: "합성 독서 모임", term: "2027-1", points: 10 },
      { kind: "program", title: "발표 실습 워크숍", term: "2027-1", points: 20 },
    ]);
  });
});

describe("저장 이력에서 추천 시작 (W2-GH-01·03)", () => {
  const history: History = {
    studentId: A.studentId,
    version: 2,
    goal: "UX 리서처",
    interests: [],
    courses: [{ recordId: "R1", courseCode: "SYN-COURSE-01", term: "2026-1", title: "자료구조", credits: 3, category: null, trackSlot: null, status: "completed", recognitionStatus: "approved" }],
    activities: [
      { recordId: "R2", type: "contest", title: "합성 발표 대회", term: null, url: null, summary: null, skill: "presentation", level: "needs-practice" },
      { recordId: "R3", type: "club", title: "합성 산악 동아리", term: null, url: null, summary: null, skill: null, level: null },
    ],
  };

  it("저장한 목표와 학생이 고른 역량을 추천에 넘기고, 역량을 고르지 않은 활동은 쓰지 않는다", async () => {
    open(planServer({ history }));
    expect((await screen.findByTestId("history-basis")).textContent).toContain("과목 1개, 활동 2개(저장본 2)");
    expect(await screen.findByText(`학생 ${A.studentId} · 현재 목표 UX 리서처`)).toBeTruthy();
    expect(await screen.findByText(/더 연습하고 싶은 역량: 발표/)).toBeTruthy();
    expect(screen.queryByText(/합성 산악 동아리/)).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /합성 발표 대회/ })); // 저장 이력에서 뺀다
    await waitFor(() => expect(screen.queryByText(/더 연습하고 싶은 역량/)).toBeNull());
  });

  it("이미 들은 과목을 추천에서 고르면 승인 화면에서 알린다", async () => {
    const server = planServer({ history });
    open(server);
    await preview(pick.major);
    expect((await items()).textContent).toContain("내 이력에 있는 과목입니다(2026-1 이수).");
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    expect("expectedHistoryVersion" in server.patches()[0]).toBe(false); // 추천 API가 알려 준 근거가 없으면 보내지 않는다
  });

  it("이력을 바꿔 추천을 새로 받은 뒤, 이전 요청의 늦은 답이 승인 화면의 이유를 덮어쓰지 않는다", async () => {
    const answer = (reason: string): RecommendationData => ({
      kind: "synthetic", observed: [], graduation: null,
      courses: [{ id: "c1", courseId: "SYN-COURSE-01", title: "자료구조 학습 실습", kind: "major", term: "2027-1", offering: "unverified", tags: [], reason, source: { kind: "synthetic", label: "표본", checkedOn: "2026-12-24" } }],
    });
    const late = deferred<RecommendationData>();
    let calls = 0;
    open(planServer({ history }), () => (++calls === 1 ? late.promise : Promise.resolve(answer("지금 이력 기준 이유"))));
    fireEvent.click(await screen.findByRole("checkbox", { name: /합성 발표 대회/ }));
    await screen.findByRole("button", { name: "자료구조 학습 실습 담기" });
    await act(async () => late.resolve(answer("이전 이력 기준 이유")));
    await preview("자료구조 학습 실습 담기");
    expect((await items()).textContent).toContain("지금 이력 기준 이유");
    expect((await items()).textContent).not.toContain("이전 이력 기준 이유");
  });

  it("이력을 불러오지 못해도(500) 이력 근거 없이 추천한다", async () => {
    open(planServer({ overrides: { "GET /history": () => apiError(500, "INTERNAL_ERROR", "서버 오류") } }));
    await screen.findByText("이력을 불러오지 못해 이력 근거 없이 추천합니다");
    expect(await screen.findByRole("button", { name: pick.program })).toBeTruthy();
  });

  it("진로 후보는 로드맵과 함께 저장하지 않고, 내 이력의 목표 칸에 채워 학생이 확인하게 한다", async () => {
    const server = planServer({ history: { ...history, goal: null } });
    open(server);
    await preview("서비스 기획자 목표로 담기");
    expect((await screen.findByTestId("approval-goal")).textContent).toContain("목표 후보: 미정 → 서비스 기획자");
    expect(screen.getByRole("button", { name: "승인하고 0개 저장" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("link", { name: "내 이력에서 목표로 저장하기" }));
    const goal = (await screen.findByLabelText("목표 직무")) as HTMLInputElement;
    expect(goal.value).toBe("서비스 기획자");
    expect(document.activeElement).toBe(goal); // 채워 둔 칸이 바로 보인다
    expect(screen.getByText(/저장하지 않은 변경이 있습니다/)).toBeTruthy();
    expect(server.patches()).toHaveLength(0);
  });
});

describe("추천 API 연결 (W2-GH-03·W2-INT-04, 재겸 계약 week2-v1)", () => {
  const history: History = { studentId: A.studentId, version: 2, goal: null, interests: [], courses: [], activities: [] };
  const required = {
    id: "required:SYN-BASIC-REGULAR", courseId: "SYN-BASIC-01", title: "시연 전공기초 입문", kind: "major", term: "2026-2", offering: "past", tags: [],
    reason: "시연 전공기초 입문 요건을 아직 충족하지 못했습니다.", ruleId: "SYN-BASIC-REGULAR",
    source: { label: "2026-2 과목 목록", checkedOn: "2026-12-24", kind: "synthetic" },
  } as const;
  const answer = (extra: Partial<Recommendation> = {}): Recommendation => ({
    basis: { studentId: A.studentId, historyVersion: 2 },
    engineStatus: "not_connected",
    kind: "synthetic",
    observed: [],
    courses: [required],
    graduation: [{ ruleId: "SYN-BASIC-REGULAR", area: "시연 전공기초", status: "부족", remainingCredits: null, explanation: "기준 1, 확정 0, 계획 포함 예상 0." }],
    ...extra,
  });
  const ruleServer = (recommendations: ServerOptions["recommendations"] = answer, extra: ServerOptions = {}) =>
    planServer({
      history,
      recommendations,
      ...extra,
      overrides: { "GET /catalog": () => json(200, { ...catalog, courses: [...catalog.courses, course("SYN-BASIC-01", "시연 전공기초 입문")] }), ...extra.overrides },
    });
  const pickRequired = "시연 전공기초 입문 담기";
  const engine = async () => (await screen.findByTestId("engine-notice")).dataset.engine;

  it("기본은 지금 학생으로 조회한 결과뿐이고, 합성 표본은 화면을 확인하려고 켰을 때만 더한다", async () => {
    const sample = { ...required, id: "server-01", courseId: "SYN-COURSE-01", title: "자료구조 학습 실습" };
    const server = ruleServer(() => answer({ courses: [required, sample] }));
    open(server);
    expect(await engine()).toBe("not_connected");
    expect(screen.queryByRole("button", { name: "과목 추천 다시 받기" })).toBeNull();
    expect(screen.getByRole("button", { name: pickRequired })).toBeTruthy();
    expect(screen.getByText("기준 1, 확정 0, 계획 포함 예상 0.")).toBeTruthy(); // 졸업 잔여 요약
    expect(screen.queryByRole("button", { name: /\(표본\)/ })).toBeNull();
    expect(sampleBox()!.checked).toBe(false);
    expect(screen.getByTestId("engine-notice").textContent).toContain("'(표본)'은 이 학생의 추천 결과가 아닙니다");

    await preview(pickRequired); // 고르던 중에 켜면 승인 화면을 닫고 처음부터 다시 고르게 한다
    await showSamples();
    expect(screen.queryByTestId("approval")).toBeNull();
    expect(screen.getByRole("button", { name: pickRequired }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: pick.major })).toBeNull(); // 서버가 준 과목과 같은 표본은 뺀다

    fireEvent.click(sampleBox()!);
    await waitFor(() => expect(screen.queryByRole("button", { name: pick.general })).toBeNull());
    expect(await screen.findByRole("button", { name: pickRequired })).toBeTruthy();
    expect(server.patches()).toHaveLength(0);
  });

  it("추천 조회가 없는 서버(week2-v1 전)에서는 과목을 지어내지 않고 알리며, 비교과는 고를 수 있다", async () => {
    open(planServer());
    expect(await engine()).toBe("unavailable");
    expect(screen.getAllByText("조건에 맞는 교과 후보가 없습니다.")).toHaveLength(2); // 전공·교양
    expect(screen.getByText("졸업 잔여 자료를 확인할 수 없습니다.")).toBeTruthy();
    expect(screen.getByRole("button", { name: pick.program })).toBeTruthy();
    await showSamples();
    expect(screen.getByRole("button", { name: pick.major })).toBeTruthy();
  });

  it("승인 화면에 채우는 졸업 요건을 적고, 추천의 근거가 된 이력 version을 함께 보낸다", async () => {
    const server = ruleServer();
    open(server);
    await preview(pickRequired);
    expect((await items()).textContent).toContain("졸업 요건: 시연 전공기초 · 부족 (SYN-BASIC-REGULAR)");
    expect((await items()).textContent).toContain("2027-1 개설 미확인 (2026-2 개설 참고)");
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    expect(server.patches()).toHaveLength(1);
    expect(server.patches()[0]).toMatchObject({ expectedVersion: 1, expectedHistoryVersion: 2 });
  });

  it("추천을 받은 뒤 이력이 바뀌면(409 HISTORY_CHANGED) 저장하지 않고, 바뀐 이력으로 다시 받은 추천에서 고르게 한다", async () => {
    let courses: Recommendation["courses"] = [required];
    const server: ReturnType<typeof planServer> = ruleServer(() => answer({ basis: { studentId: A.studentId, historyVersion: server.box.history!.version }, courses }));
    open(server);
    await preview(pickRequired);
    await items();
    // 다른 탭에서 그 과목을 이수로 적어, 더는 추천되지 않는다
    server.box.history = { ...history, version: 3 };
    courses = [];
    await click("승인하고 1개 저장");
    expect((await screen.findByTestId("approval-history-changed")).textContent).toContain("이력이 바뀌어 저장하지 않았습니다");
    expect(server.stores[A.studentId].version).toBe(1);
    expect(screen.getByRole("button", { name: "승인하고 1개 저장" }).hasAttribute("disabled")).toBe(true);
    await click("바뀐 이력으로 추천 다시 받기");
    await screen.findByText(/바뀐 이력으로 추천을 다시 받았습니다/);
    await screen.findByRole("button", { name: pick.program });
    expect(screen.queryByTestId("approval")).toBeNull();
    expect(screen.queryByRole("button", { name: pickRequired })).toBeNull();
    await preview(pick.major);
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    expect(server.patches().map((change) => change.expectedHistoryVersion)).toEqual([2, 3]);
  });

  it("추천보다 먼저 받은 이력이 낡았으면, 추천이 최신이어도 그 이력 version으로 확인한다", async () => {
    const server = ruleServer(() => answer({ basis: { studentId: A.studentId, historyVersion: 3 } }));
    open(server);
    await preview(pickRequired);
    server.box.history = { ...history, version: 3 }; // 화면은 version 2로 '이미 들은 과목'을 확인했다
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-history-changed");
    expect(server.stores[A.studentId].version).toBe(1);
  });

  it("엔진(AI)이 실패해도 규칙 추천과 근거는 보이고 저장할 수 있으며, 표본을 섞지 않고 다시 받을 수 있다", async () => {
    let status = "failed";
    const server = ruleServer(() => answer({ engineStatus: status }));
    open(server);
    expect(await engine()).toBe("failed");
    expect(screen.getByRole("button", { name: pickRequired })).toBeTruthy();
    expect(screen.getByText("기준 1, 확정 0, 계획 포함 예상 0.")).toBeTruthy();
    expect(sampleBox()).toBeNull(); // 실패를 표본으로 가릴 수 없다
    await preview(pickRequired);
    await click("승인하고 1개 저장");
    await screen.findByTestId("approval-done");
    expect(server.count("GET", "/recommendations")).toBe(1); // 실패해도 자동으로 다시 부르지 않는다
    status = "ready";
    await click("과목 추천 다시 받기");
    await screen.findByText("추천을 다시 받았습니다.");
    await screen.findByRole("button", { name: pickRequired });
    expect(screen.queryByTestId("engine-notice")).toBeNull();
  });

  it.each(["failed", "ready"])("표본을 켠 뒤 엔진 상태가 %s가 되면 표본을 섞지 않는다", async (status) => {
    let current = "not_connected";
    const server = ruleServer(() => answer({ engineStatus: current }));
    open(server);
    await preview(pickRequired, pick.general);
    await click("승인하고 2개 저장");
    current = status;
    await click("저장한 계획으로 추천 다시 받기");
    await screen.findByText("저장한 계획으로 추천을 다시 받았습니다.");
    await screen.findByRole("button", { name: pickRequired });
    expect(screen.queryByRole("button", { name: /\(표본\)/ })).toBeNull();
    expect(sampleBox()).toBeNull();
  });

  it("저장한 뒤 추천을 다시 받으면, 계획한 필수 과목이 빠진 새 추천을 보여 준다", async () => {
    const server: ReturnType<typeof planServer> = ruleServer(() =>
      answer({ courses: server.stores[A.studentId].items.some((item) => item.courseId === "SYN-BASIC-01") ? [] : [required] }),
    );
    open(server);
    await preview(pickRequired);
    await click("승인하고 1개 저장");
    await click("저장한 계획으로 추천 다시 받기");
    await screen.findByText("저장한 계획으로 추천을 다시 받았습니다.");
    await screen.findByRole("button", { name: pick.program });
    expect(screen.queryByRole("button", { name: pickRequired })).toBeNull();
    expect(server.patches()).toHaveLength(1);
  });

  it("받은 추천이 화면의 학생 것이 아니면 보여 주지 않고 서버의 학생으로 다시 맞춘다", async () => {
    const other = { ...required, title: "다른 학생의 필수 과목" };
    const server: ReturnType<typeof planServer> = ruleServer(() => {
      server.box.current = B; // 이력·로드맵을 받은 뒤, 추천을 받기 전에 바뀐 경우
      return answer({ basis: { studentId: B.studentId, historyVersion: 0 }, courses: [other] });
    }, { history: undefined });
    const seen: string[] = [];
    const watch = new MutationObserver(() => {
      const text = document.body.textContent!;
      if (text.includes(other.title)) seen.push(text.includes(`학생 ${A.studentId} ·`) ? A.studentId : B.studentId);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    open(server);
    await screen.findByText(new RegExp(`학생 ${B.studentId} · 현재 목표`));
    await screen.findByRole("button", { name: `${other.title} 담기` });
    watch.disconnect();
    expect(new Set(seen)).toEqual(new Set([B.studentId])); // 이전 학생 화면에는 한 번도 나오지 않았다
  });

  it.each([
    ["서버 오류(500)", () => apiError(500, "INTERNAL_ERROR", "서버 오류"), "INTERNAL_ERROR"],
    ["계약과 다른 응답", () => answer({ courses: [{ ...required, source: null as never }] }), "INVALID_RESPONSE"],
  ] as const)("%s도 합성 표본으로 가리지 않고 오류로 알린다", async (_, recommendations, code) => {
    open(ruleServer(recommendations));
    expect((await screen.findByText("추천 자료를 불러오지 못했습니다")).closest("[role=alert]")!.textContent).toContain(code);
    expect(screen.queryByRole("button", { name: pick.major })).toBeNull();
  });

  it("저장 이력의 역량은 한 번만 반영하고, 학생이 뺀 역량이 서버 응답으로 되살아나지 않는다", async () => {
    const tagged: History = { ...history, activities: [{ recordId: "R2", type: "contest", title: "합성 발표 대회", term: null, url: null, summary: null, skill: "presentation", level: "needs-practice" }] };
    const observed = [{ type: "activity", label: "합성 발표 대회", tag: "presentation", level: "needs-practice" }] as const;
    open(ruleServer(() => answer({ observed }), { history: tagged }));
    expect(await screen.findAllByText(/활동 · 합성 발표 대회 · 발표/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("checkbox", { name: /합성 발표 대회/ }));
    await screen.findByRole("heading", { name: "비교과 추천" });
    expect(screen.queryByText(/활동 · 합성 발표 대회 · 발표/)).toBeNull();
  });
});
