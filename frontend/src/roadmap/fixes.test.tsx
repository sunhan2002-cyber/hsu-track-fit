import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, doubleClick, json, students, type Handler } from "../test/fakeServer";
import type { CheckItem, CheckOptions, Fix, FixChange, Issue, Roadmap, RoadmapChange, RoadmapVersion } from "./roadmapApi";

/*
 * 계획 문제와 수정안, 학점 상한, 저장본 이력의 화면.
 * 문제를 찾고 수정안을 만드는 일은 서버가 한다(tests/server/test_plan_checks.py). 여기서는 받은 안을 편집본에 옮기고 되돌리는 것만 확인한다.
 */

afterEach(cleanup);

const A = students.noGoal;
const ID = `RM-${A.studentId}`;
const source = { sourceStatus: "needs_review", applicabilityStatus: "applies" };
const courses = [
  { courseId: "C-MUST", title: "필수 실습", credits: 3, curriculumTerms: ["2-2"], ...source },
  { courseId: "C-PICK", title: "선택 실습", credits: 3, ...source },
  { courseId: "C-FREE", title: "교양 실습", credits: 2, ...source },
];
const LATE = { timeout: 3000 }; // 편집본은 고치기를 잠시 멈춘 뒤에 점검한다

type Row = Pick<CheckItem, "itemId" | "courseId" | "term">;

const issue = (code: string, extra: Partial<Issue> = {}): Issue => ({
  code, ruleId: "HSU-REG-T1-REQUIRED-15", sourceStatus: "needs_review", itemIds: [], status: "needs_review", severity: "warning", message: code, key: code, fixes: [], ...extra,
});
const change = (op: FixChange["op"], courseId: string, itemId: string | null, from: string | null, to: string | null): FixChange => ({
  op, courseId, itemId, from, to, text: `${courseId} ${op}`, note: `${courseId} 까닭`, sourceUrl: null,
});
const fix = (id: string, title: string, changes: FixChange[], extra: Partial<Fix> = {}): Fix => ({
  id, title, changes, left: [], solved: true, alsoSolved: [], newIssues: [], terms: [], requirement: null, ...extra,
});

/** 필수 과목이 빠지면 두 안을 준다. 2027-2에 선택 과목이 있으면 그 과목을 옮기는 안이 먼저다. */
function problems(rows: readonly Row[]): Issue[] {
  if (rows.some(({ courseId }) => courseId === "C-MUST")) return [];
  const pick = rows.find(({ courseId, term }) => courseId === "C-PICK" && term === "2027-2");
  const move = pick ? [change("move", "C-PICK", pick.itemId, "2027-2", "2028-2")] : [];
  return [
    issue("REQUIRED_COURSE_MISSING", {
      key: "must",
      message: "제1트랙 전공필수가 모자랍니다.",
      sourceUrl: "https://www.hansung.ac.kr/curriculum",
      fixes: [
        fix("A", "2027년 2학기에 필수 실습 넣고 선택 실습 옮기기", [...move, change("add", "C-MUST", null, null, "2027-2")], {
          terms: [{ term: "2027-2", before: 3, after: 3 }, { term: "2028-2", before: 2, after: 5 }],
          requirement: { label: "제1트랙 전공필수", minimum: 15, before: 12, after: 15 },
        }),
        fix("B", "2028년 2학기에 필수 실습 넣기", [{ ...change("add", "C-MUST", null, null, "2028-2"), text: "2028년 2학기에 필수 실습 넣기" }], { solved: false, newIssues: ["새 문제입니다."] }),
      ],
    }),
  ];
}

const item = (itemId: string, courseId: string, term: string) => ({ itemId, courseId, term, kind: "course", status: "planned", recognitionStatus: "needs_review" });

/** hold를 주면 그 약속이 풀릴 때까지 점검 결과를 보내지 않는다. */
function planServer(overrides: Record<string, Handler> = {}, find: (rows: readonly Row[]) => Issue[] = problems, hold?: Promise<unknown>) {
  const store: { roadmap: Roadmap; versions: RoadmapVersion[] } = {
    roadmap: {
      roadmapId: ID, studentId: A.studentId, version: 1, name: "1안", isMain: true, sourceRoadmapId: null, updatedAt: "2026-12-16T02:00:00+00:00", maxCredits: null, activities: [],
      items: [item("I1", "C-MUST", "2027-2"), item("I2", "C-PICK", "2027-2"), item("I3", "C-FREE", "2028-2")],
    },
    versions: [],
  };
  const keep = (reason: string | null) => {
    const { version, updatedAt, items } = store.roadmap;
    store.versions = [{ version, savedAt: updatedAt, reason, items, activities: [] }, ...store.versions];
  };
  keep(null);
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: A }),
    "GET /students/me": () => json(200, A),
    "GET /catalog": () => json(200, { courses, rules: [], calendar: [] }),
    "GET /roadmaps": () => json(200, [store.roadmap]),
    [`GET /roadmaps/${ID}`]: () => json(200, store.roadmap),
    [`GET /roadmaps/${ID}/versions`]: () => json(200, store.versions),
    [`PATCH /roadmaps/${ID}`]: ({ body }) => {
      const { items, reason } = body as RoadmapChange;
      store.roadmap = { ...store.roadmap, version: store.roadmap.version + 1, items: items.map((row, index) => ({ recognitionStatus: "needs_review", itemId: `N${store.roadmap.version}-${index}`, ...row })) };
      keep(reason ?? null);
      return json(200, store.roadmap);
    },
    [`PATCH /roadmaps/${ID}/settings`]: ({ body }) => {
      store.roadmap = { ...store.roadmap, maxCredits: (body as { maxCredits: number | null }).maxCredits };
      return json(200, store.roadmap);
    },
    [`POST /roadmaps/${ID}/checks`]: async ({ body }) => {
      await hold;
      const rows = (body as CheckOptions).items ?? store.roadmap.items;
      const byTerm: Record<string, number> = {};
      for (const row of rows) byTerm[row.term] = (byTerm[row.term] ?? 0) + (courses.find(({ courseId }) => courseId === row.courseId)?.credits ?? 0);
      return json(200, {
        studentId: A.studentId, roadmapId: ID, version: store.roadmap.version,
        checks: {
          issues: find(rows),
          credits: { plannedCredits: Object.values(byTerm).reduce((sum, value) => sum + value, 0), plannedCreditsByTerm: byTerm, earnedCredits: 0, issues: [] },
          assessmentStatus: "checked", coverage: "loaded_rules_only", graduationDecision: "not_evaluated",
          limits: { own: store.roadmap.maxCredits, school: 18, extra: 3, sourceTitle: "학업이수가이드", sourceUrl: "https://www.hansung.ac.kr/guide" },
        },
        progress: { targetPoints: null, approvedPoints: 0, remainingPoints: null, plannedPoints: 0, projectedRemainingPoints: null, remainingTerms: null, averagePerTerm: null, status: "needs_review" },
      });
    },
    ...overrides,
  });
  const bodies = (method: string, path: string) => server.calls.filter((call) => call.method === method && call.path === path).map((call) => call.body);
  return { ...server, store, bodies };
}

async function open(server: ReturnType<typeof planServer>) {
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/roadmap"] });
  render(<RouterProvider router={router} />);
  await screen.findByTestId("check-result");
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const removeMust = () => click("필수 실습 (C-MUST) 2027-2 삭제");
const plan = () => screen.getByTestId("roadmap-items");
const card = (term: string) => plan().querySelector<HTMLElement>(`[data-term="${term}"]`)!;
const option = (id: string) => screen.getByTestId("issues").querySelector<HTMLElement>(`[data-fix="${id}"]`)!;
const applyA = "2027년 2학기에 필수 실습 넣고 선택 실습 옮기기 적용";

describe("계획 문제와 수정안", () => {
  it("저장하지 않은 계획을 점검하고, 고른 안을 편집본에 옮기면 문제가 사라진다. 이유와 함께 저장한다", async () => {
    const server = planServer();
    await open(server);
    expect(screen.getByTestId("no-issues")).toBeTruthy();
    expect(server.bodies("POST", `/roadmaps/${ID}/checks`)).toEqual([{}]); // 저장본은 과목을 보내지 않고 점검한다

    removeMust();
    await screen.findByTestId("issues", {}, LATE);
    expect(server.bodies("POST", `/roadmaps/${ID}/checks`).at(-1)).toEqual({
      items: [
        { itemId: "I2", courseId: "C-PICK", term: "2027-2", kind: "course", status: "planned" },
        { itemId: "I3", courseId: "C-FREE", term: "2028-2", kind: "course", status: "planned" },
      ],
      activities: [],
    });
    expect(screen.getByTestId("issues").textContent).toContain("제1트랙 전공필수가 모자랍니다.");
    expect(within(screen.getByTestId("issues")).getByRole("link", { name: "공식 안내 열기" }).getAttribute("href")).toBe("https://www.hansung.ac.kr/curriculum");
    expect(option("A").textContent).toMatch(/2027년 2학기3학점 그대로.*2028년 2학기2학점에서 5학점으로.*제1트랙 전공필수12학점에서 15학점으로 \(기준 15학점\).*적용하면 이 문제가 사라집니다/);
    expect(option("B").textContent!.split("2028년 2학기에 필수 실습 넣기")).toHaveLength(2); // 바꿀 것이 하나면 제목과 같은 말을 다시 적지 않는다
    expect(option("B").textContent).toMatch(/적용해도 이 문제의 일부가 남습니다.*새로 생기는 문제: 새 문제입니다/);

    click(applyA);
    expect(screen.getByTestId("fix-applied").textContent).toContain("2027년 2학기에 필수 실습 넣고 선택 실습 옮기기 안을 계획에 옮겼습니다");
    await screen.findByTestId("no-issues", {}, LATE);
    expect(within(card("2028-2")).getByText("수정 · 저장 전 (2027-2에서 바꿈)")).toBeTruthy();
    expect(screen.getByTestId("planned-credits").textContent).toBe("8학점");
    expect(server.count("PATCH", `/roadmaps/${ID}`)).toBe(0); // 적용만으로는 저장하지 않는다

    click("저장하기");
    const reason = screen.getByRole("textbox", { name: "바꾼 이유 (선택)" }) as HTMLInputElement;
    expect(reason.value).toBe("2027년 2학기에 필수 실습 넣고 선택 실습 옮기기");
    fireEvent.change(reason, { target: { value: " 필수 과목을 되살림 " } });
    click("확인하고 저장");
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("2"));
    expect(server.bodies("PATCH", `/roadmaps/${ID}`)).toEqual([
      {
        expectedVersion: 1, activities: [], reason: "필수 과목을 되살림",
        items: [
          { itemId: "I1", courseId: "C-MUST", term: "2027-2", kind: "course", status: "planned" }, // 뺐던 항목을 되살려 번호를 지킨다
          { itemId: "I2", courseId: "C-PICK", term: "2028-2", kind: "course", status: "planned" },
          { itemId: "I3", courseId: "C-FREE", term: "2028-2", kind: "course", status: "planned" },
        ],
      },
    ]);
  });

  it("적용은 바로 되돌릴 수 있고, 그 뒤에 다른 것을 고치면 되돌리기를 거둔다", async () => {
    await open(planServer());
    removeMust();
    await screen.findByTestId("issues", {}, LATE);
    click(applyA);
    click("적용 되돌리기");
    expect(screen.queryByTestId("fix-applied")).toBeNull();
    expect(within(card("2027-2")).getByText("삭제 예정")).toBeTruthy();
    expect(screen.getByText(/저장하지 않은 변경: 추가 0개, 삭제 1개/)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: applyA }).hasAttribute("disabled")).toBe(false), LATE);
    click("저장하기");
    expect((screen.getByRole("textbox", { name: "바꾼 이유 (선택)" }) as HTMLInputElement).value).toBe(""); // 적용하며 적은 이유도 거둔다
    click("계속 편집");

    click(applyA);
    expect(screen.getByTestId("fix-applied")).toBeTruthy();
    click("교양 실습 (C-FREE) 2028-2 삭제");
    expect(screen.queryByTestId("fix-applied")).toBeNull();
  });

  it("그대로 두기로 하면 안을 접고 다시 볼 수 있다. 계획은 바뀌지 않는다", async () => {
    await open(planServer());
    removeMust();
    await screen.findByTestId("issues", {}, LATE);
    click("그대로 두기");
    expect(screen.getByTestId("issues").textContent).toContain("그대로 두기로 했습니다.");
    expect(option("A")).toBeNull();
    expect(screen.getByText(/저장하지 않은 변경: 추가 0개, 삭제 1개/)).toBeTruthy();
    click("수정안 2개 다시 보기");
    expect(option("A")).toBeTruthy();
  });

  it("앞 문제와 같은 수정안은 되풀이하지 않고, 고칠 방법이 없으면 문제만 보여 준다", async () => {
    const find = (rows: readonly Row[]) => [...problems(rows.filter(({ courseId }) => courseId !== "C-MUST")), issue("OFFERING_MISMATCH", { fixedWith: "must", itemIds: ["I2"] }), issue("RULE_NEEDS_REVIEW")];
    await open(planServer({}, find));
    const rows = within(screen.getByTestId("issues")).getAllByRole("listitem").filter((row) => row.dataset.code);
    expect(rows[1].textContent).toContain("위 문제의 수정안을 적용하면 함께 풀립니다.");
    expect(rows[1].textContent).toContain("관련 항목: 선택 실습 (C-PICK) · 2027-2");
    expect(within(rows[2]).queryByRole("button")).toBeNull();
    expect(rows[2].textContent).not.toContain("미확인"); // '확인 필요'와 같은 뜻의 표시를 겹쳐 붙이지 않는다
  });

  it("점검하지 못하면 문제가 없다고 하지 않고 다시 시도할 수 있다", async () => {
    let fail = true;
    const plain = planServer().routes[`POST /roadmaps/${ID}/checks`];
    const server = planServer({ [`POST /roadmaps/${ID}/checks`]: (request) => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : plain(request)) });
    const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/roadmap"] });
    render(<RouterProvider router={router} />);
    const box = await screen.findByRole("region", { name: "계획 문제와 수정안" });
    await within(box).findByText("점검하지 못했습니다");
    expect(screen.queryByTestId("no-issues")).toBeNull();
    fail = false;
    fireEvent.click(within(box).getByRole("button", { name: "다시 시도" }));
    await screen.findByTestId("no-issues");
  });
});

describe("듣지 못한 과목", () => {
  /** 2027-2에 둔 필수 실습은 수강신청에 실패했다고 표시한 과목이다. */
  const missed = (rows: readonly Row[]): Issue[] =>
    rows.filter(({ courseId, term }) => courseId === "C-MUST" && term === "2027-2").map(({ itemId }) =>
      issue("COURSE_MISSED", {
        key: "missed", ruleId: "PLAN-RESULT", sourceStatus: "verified", status: "action_required", itemIds: [itemId], message: "2027년 2학기에 필수 실습을 수강신청하지 못했습니다.",
        fixes: [
          fix("A", "2028년 2학기로 미루기", [change("move", "C-MUST", itemId, "2027-2", "2028-2")]),
          fix("B", "빈자리에 교양 실습 넣기", [change("remove", "C-MUST", itemId, "2027-2", null), change("add", "C-FREE", null, null, "2027-2")]),
          fix("C", "계획에서 빼기", [change("remove", "C-MUST", itemId, "2027-2", null)]),
        ],
      }));

  it("학기의 학점에서 빼고 표시한다. 대안을 적용하면 표시가 사라지고 학점도 바뀐다", async () => {
    await open(planServer({}, missed));
    const row = () => within(card("2027-2")).getByText("필수 실습").closest("li")!;
    expect(within(row()).getByText("듣지 못함 · 학점에서 뺌")).toBeTruthy();
    expect(card("2027-2").querySelector("header span")!.textContent).toBe("3학점");
    expect(within(card("2028-2")).queryByText("듣지 못함 · 학점에서 뺌")).toBeNull();
    const problem = within(screen.getByTestId("issues"));
    expect(problem.getByText(/로드맵 현황에 표시한 결과 · 관련 항목: 필수 실습 \(C-MUST\) · 2027-2/)).toBeTruthy();
    expect(problem.getByText(/^남은 자리와 수업 시간은 이 앱이 알 수 없습니다/)).toBeTruthy();
    expect(problem.queryByText("검증")).toBeNull(); // 학생이 스스로 표시한 결과다
    expect(screen.getByRole("button", { name: "세 안의 차이 설명 듣기" })).toBeTruthy();
    removeMust();
    expect(screen.queryByText("듣지 못함 · 학점에서 뺌")).toBeNull(); // 지울 과목에는 지운다는 표시만 남긴다
    click("필수 실습 (C-MUST) 2027-2 삭제 취소");
    await within(row()).findByText("듣지 못함 · 학점에서 뺌");
    click("2028년 2학기로 미루기 적용");
    await screen.findByTestId("no-issues", {}, LATE);
    expect(screen.queryByText("듣지 못함 · 학점에서 뺌")).toBeNull();
    expect([card("2027-2"), card("2028-2")].map((one) => one.querySelector("header span")!.textContent)).toEqual(["3학점", "5학점"]);
  });

  it("다른 과목을 넣는 안이 없으면 남은 자리를 확인하라고 하지 않는다", async () => {
    await open(planServer({}, (rows) => missed(rows).map((one) => ({ ...one, fixes: one.fixes!.filter(({ id }) => id !== "B") }))));
    expect(screen.queryByText(/^남은 자리와 수업 시간은/)).toBeNull();
    cleanup();
    await open(planServer()); // 앞으로 들을 과목을 넣는 수정안에도 적지 않는다
    removeMust();
    await screen.findByTestId("issues", {}, LATE);
    expect(screen.queryByText(/^남은 자리와 수업 시간은/)).toBeNull();
  });

  it("로드맵 현황에서 대안을 보러 왔으면 점검이 끝난 뒤 수정안이 있는 곳을 한 번만 보인다", async () => {
    const shown = vi.fn();
    Element.prototype.scrollIntoView = shown; // jsdom에는 없다
    onTestFinished(() => void delete (Element.prototype as Partial<Element>).scrollIntoView);
    await open(planServer({}, missed));
    expect(shown).not.toHaveBeenCalled(); // 그냥 로드맵을 연 것이면 그대로 둔다
    cleanup();
    const held = deferred<void>();
    const server = planServer({}, missed, held.promise);
    const at = { pathname: "/roadmap", state: { problems: true } };
    const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [at] });
    render(<RouterProvider router={router} />);
    await screen.findByTestId("roadmap-items");
    expect(shown).not.toHaveBeenCalled();
    held.resolve();
    await screen.findByTestId("check-result");
    await waitFor(() => expect(shown.mock.contexts.map((element) => (element as Element).id)).toEqual(["plan-problems"]));
    click("2028년 2학기로 미루기 적용");
    await screen.findByTestId("no-issues", {}, LATE);
    expect(shown).toHaveBeenCalledTimes(1);
  });
});

describe("수정안 설명", () => {
  const PATH = `POST /roadmaps/${ID}/fixes/explanation`;
  const told = { mode: "ai", notice: null, usage: null, remainingToday: 7, summary: "두 안은 학기가 다릅니다.", options: [{ id: "A", text: "A안 설명" }, { id: "B", text: "B안 설명" }] };

  it("지금 화면의 계획으로 묻고, 안마다 설명을 붙인다. 두 번 눌러도 한 번만 묻는다", async () => {
    const server = planServer({ [PATH]: () => json(200, told) });
    await open(server);
    removeMust();
    await screen.findByTestId("issues", {}, LATE);
    doubleClick(screen.getByRole("button", { name: "두 안의 차이 설명 듣기" }));
    const box = await screen.findByTestId("fix-explanation");
    expect(server.bodies("POST", `/roadmaps/${ID}/fixes/explanation`)).toEqual([
      {
        key: "must",
        items: [
          { itemId: "I2", courseId: "C-PICK", term: "2027-2", kind: "course", status: "planned" },
          { itemId: "I3", courseId: "C-FREE", term: "2028-2", kind: "course", status: "planned" },
        ],
      },
    ]);
    expect(box.textContent).toMatch(/두 안은 학기가 다릅니다.*AI가 계산 결과를 풀어 쓴 설명입니다.*오늘 AI를 7번 더/);
    expect(option("A").textContent).toContain("A안 설명");
    expect(option("B").textContent).toContain("B안 설명");
  });

  it("AI 없이 쓴 설명이면 그렇다고 알린다. 실패하면 다시 물을 수 있고 수정안은 그대로 남는다", async () => {
    let fail = true;
    const rules = { ...told, mode: "rules", notice: "AI 설명을 쓸 수 없어 계산한 값으로 적었습니다." };
    await open(planServer({ [PATH]: () => (fail ? apiError(503, "AI_UNAVAILABLE", "잠시 뒤 다시 시도하세요.") : json(200, rules)) }));
    removeMust();
    await screen.findByTestId("issues", {}, LATE);
    click("두 안의 차이 설명 듣기");
    const alert = (await screen.findByText("설명을 불러오지 못했습니다")).closest("[role=alert]") as HTMLElement;
    expect(screen.getByRole("button", { name: applyA }).hasAttribute("disabled")).toBe(false);
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    const box = await screen.findByTestId("fix-explanation");
    expect(box.dataset.mode).toBe("rules");
    expect(box.textContent).toMatch(/계산한 값으로 적었습니다.*AI 없이 계산한 값으로 쓴 설명입니다/);
    expect(box.textContent).not.toContain("번 더");
  });
});

describe("내가 정한 학기당 최대 학점", () => {
  const box = () => screen.getByRole("spinbutton", { name: "내가 정한 학기당 최대 학점" }) as HTMLInputElement;

  it("저장하면 그 학점으로 다시 점검하고, 비우면 학교 상한만 본다. 편집본과 저장본 번호는 그대로다", async () => {
    const server = planServer();
    await open(server);
    expect(box().value).toBe("");
    expect(screen.getByRole("form", { name: "학기당 최대 학점" }).textContent).toContain("학교의 신청 상한(18학점, 조건을 채우면 21학점)");
    removeMust();
    fireEvent.change(box(), { target: { value: "15" } });
    click("이 학점으로 점검");
    await waitFor(() => expect(server.bodies("PATCH", `/roadmaps/${ID}/settings`)).toEqual([{ maxCredits: 15 }]));
    await waitFor(() => expect(box().hasAttribute("disabled")).toBe(false));
    expect(box().value).toBe("15");
    expect(within(card("2027-2")).getByText("삭제 예정")).toBeTruthy();
    expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("1");

    fireEvent.change(box(), { target: { value: "" } });
    click("이 학점으로 점검");
    await waitFor(() => expect(server.bodies("PATCH", `/roadmaps/${ID}/settings`)).toEqual([{ maxCredits: 15 }, { maxCredits: null }]));
  });

  it("저장하지 못하면 적은 값을 남기고 오류를 알린다", async () => {
    await open(planServer({ [`PATCH /roadmaps/${ID}/settings`]: () => apiError(400, "INVALID_INPUT", "1에서 100 사이여야 합니다.") }));
    fireEvent.change(box(), { target: { value: "99" } });
    click("이 학점으로 점검");
    await within(screen.getByRole("form", { name: "학기당 최대 학점" })).findByText("저장하지 못했습니다");
    expect(box().value).toBe("99");
  });
});

describe("학기 카드의 표시", () => {
  it("자리를 만들어야 하는 필수 과목은 수정안으로 안내하고, 자리가 있으면 바로 넣는다", async () => {
    const server = planServer();
    await open(server);
    removeMust();
    const gap = await waitFor(() => {
      const row = card("2027-2").querySelector<HTMLElement>(".gap");
      expect(row).toBeTruthy();
      return row!;
    }, LATE);
    expect(gap.textContent).toContain("필수 과목 · 자리를 만들어야 해요");
    expect(within(gap).getByRole("button", { name: "필수 실습 수정안 보기" })).toBeTruthy();

    click("선택 실습 (C-PICK) 2027-2 삭제"); // 자리가 난다
    await waitFor(() => expect(card("2027-2").querySelector(".gap")!.textContent).toContain("필수 과목 · 아직 안 넣었어요"), LATE);
    click("필수 실습 2027년 2학기에 넣기");
    expect(card("2027-2").querySelector(".gap")).toBeNull();
    expect(screen.getByText(/저장하지 않은 변경: 추가 0개, 삭제 1개/)).toBeTruthy(); // 뺐던 필수 과목은 되살아나고 선택 과목만 빠진다
  });

  it("상한을 넘은 학기와 열리는 학기가 다른 과목을 카드에 표시하고, 문제가 몇 개인지 위에서 알린다", async () => {
    await open(
      planServer({}, () => [
        issue("SCHOOL_LOAD_EXCEEDED", { status: "action_required", itemIds: ["I1", "I2"] }),
        issue("OFFERING_MISMATCH", { itemIds: ["I3"] }),
      ]),
    );
    expect(card("2027-2").querySelector('[data-over="true"]')!.textContent).toBe("6학점 · 상한을 넘었어요");
    expect(card("2028-2").querySelector('[data-over="true"]')).toBeNull();
    expect(within(card("2028-2")).getByText("열리는 학기 확인 필요")).toBeTruthy();
    expect(within(card("2027-2")).queryByText("열리는 학기 확인 필요")).toBeNull();
    expect(screen.getByText(/이 계획에서 확인할 문제가 2개 있습니다/)).toBeTruthy();
  });
});

describe("저장본 이력", () => {
  async function savedTwice() {
    const server = planServer();
    await open(server);
    removeMust();
    click("저장하기");
    fireEvent.change(screen.getByRole("textbox", { name: "바꾼 이유 (선택)" }), { target: { value: "잘못 뺐다" } });
    click("확인하고 저장");
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("2"));
    return server;
  }

  it("열 때만 불러오고, 언제 왜 무엇을 바꿨는지 최근 것부터 보여 준다", async () => {
    const server = await savedTwice();
    expect(server.count("GET", `/roadmaps/${ID}/versions`)).toBe(0);
    click("이전 계획 보기");
    const rows = within(await screen.findByTestId("versions")).getAllByRole("listitem");
    expect(rows.map((row) => row.dataset.version)).toEqual(["2", "1"]);
    expect(rows[0].textContent).toMatch(/저장본 2 · 지금 계획.*한국 시간.*잘못 뺐다.*필수 실습 뺌/);
    expect(rows[1].textContent).toContain("과목 3개");
    expect(within(rows[0]).queryByRole("button")).toBeNull(); // 지금 계획으로는 되돌리지 않는다
  });

  it("되돌리면 편집본에 올리고 학생이 저장해야 새 저장본이 된다. 저장하지 않은 변경이 있으면 막는다", async () => {
    const server = await savedTwice();
    click("이전 계획 보기");
    await screen.findByTestId("versions");
    click("선택 실습 (C-PICK) 2027-2 삭제");
    const restore = () => screen.getByRole("button", { name: "저장본 1의 계획으로 되돌리기" });
    expect(restore().hasAttribute("disabled")).toBe(true);
    click("편집 취소");
    fireEvent.click(restore());
    expect(screen.getByText(/저장본 1의 계획을 올렸습니다/)).toBeTruthy();
    expect(server.count("PATCH", `/roadmaps/${ID}`)).toBe(1);
    click("저장하기");
    click("확인하고 저장");
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("3"));
    const last = server.bodies("PATCH", `/roadmaps/${ID}`).at(-1) as RoadmapChange;
    expect(last).toMatchObject({ expectedVersion: 2, reason: "저장본 1의 계획으로 되돌림" });
    expect(last.items.map(({ itemId, courseId, term }) => [itemId, courseId, term])).toEqual([["I2", "C-PICK", "2027-2"], ["I3", "C-FREE", "2028-2"], [undefined, "C-MUST", "2027-2"]]);
    await waitFor(() => expect(within(screen.getByTestId("versions")).getAllByRole("listitem")).toHaveLength(3)); // 저장하면 이력도 새로 불러온다
  });

  it("불러오지 못하면 알리고 다시 시도할 수 있다", async () => {
    let fail = true;
    const server = planServer();
    const list = server.routes[`GET /roadmaps/${ID}/versions`];
    server.routes[`GET /roadmaps/${ID}/versions`] = (request) => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : list(request));
    await open(server);
    click("이전 계획 보기");
    const alert = (await screen.findByText("저장본 이력을 불러오지 못했습니다")).closest("[role=alert]") as HTMLElement;
    fail = false;
    await act(async () => within(alert).getByRole("button", { name: "다시 시도" }).click());
    await screen.findByTestId("versions");
  });
});
