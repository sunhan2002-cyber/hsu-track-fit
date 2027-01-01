import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, doubleClick, json, students, type Handler } from "../test/fakeServer";
import type { ComparedPlan, NewPlan, Roadmap, RoadmapChange } from "./roadmapApi";

/*
 * 계획을 여러 안으로 두는 화면. 이름 중복, 개수 제한, 대표가 지워질 때의 순서는 서버가 정한다(tests/server/test_plans.py).
 * 여기서는 무엇을 보내는지, 고치고 있던 편집본이 지켜지는지, 어느 안을 보고 있는지를 확인한다.
 */

afterEach(cleanup);

const A = students.noGoal;
const source = { sourceStatus: "needs_review", applicabilityStatus: "applies" };
const courses = [
  { courseId: "C-DATA", title: "데이터 실습", credits: 3, ...source },
  { courseId: "C-WEB", title: "웹 실습", credits: 3, ...source },
  { courseId: "C-ART", title: "디자인 실습", credits: 2, ...source },
];
const item = (itemId: string, courseId: string, term: string) => ({ itemId, courseId, term, kind: "course", status: "planned", recognitionStatus: "needs_review" });
const plan = (roadmapId: string, name: string, isMain: boolean, items: Roadmap["items"]): Roadmap => ({
  roadmapId, studentId: A.studentId, version: 1, name, isMain, sourceRoadmapId: null, updatedAt: "2026-12-16T02:00:00+00:00", maxCredits: null, activities: [], items,
});

/** 대표는 맨 앞이다. P1은 데이터 중심, P2는 웹 중심 계획이다. */
function plansServer(count = 2, overrides: Record<string, Handler> = {}) {
  const store = {
    plans: [
      plan("P1", "1안", true, [item("I1", "C-DATA", "2027-1"), item("I2", "C-WEB", "2027-2")]),
      plan("P2", "웹 중심", false, [item("I3", "C-WEB", "2027-1")]),
      plan("P3", "3안", false, []),
      plan("P4", "4안", false, []),
    ].slice(0, count),
  };
  const one = (id: string) => store.plans.find(({ roadmapId }) => roadmapId === id)!;
  const put = (next: Roadmap) => {
    store.plans = store.plans.map((other) => (other.roadmapId === next.roadmapId ? next : other));
    return json(200, next);
  };
  const routes: Record<string, Handler> = {
    "GET /demo/sessions/current": () => json(200, { student: A }),
    "GET /students/me": () => json(200, A),
    "GET /catalog": () => json(200, { courses, rules: [], calendar: [] }),
    "GET /roadmaps": () => json(200, store.plans),
    "POST /roadmaps": ({ body }) => {
      const { name, copyFrom, items } = body as NewPlan;
      const id = `N${store.plans.length + 1}`;
      const next = plan(id, name ?? `${store.plans.length + 1}안`, false, (items ?? (copyFrom ? one(copyFrom).items : [])).map(({ courseId, term }, index) => item(`${id}-${index}`, courseId, term)));
      store.plans = [...store.plans, next];
      wire(id);
      return json(201, next);
    },
    ...overrides,
  };
  const remove = (id: string, version: number) => () => {
    if (one(id).version !== version) return apiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 수정됐습니다.");
    store.plans = store.plans.filter(({ roadmapId }) => roadmapId !== id).map((other, index) => ({ ...other, isMain: index === 0 }));
    return json(204, undefined);
  };
  const wire = (id: string) =>
    Object.assign(routes, {
      [`GET /roadmaps/${id}`]: () => json(200, one(id)),
      [`GET /roadmaps/${id}/versions`]: () => json(200, []),
      [`PATCH /roadmaps/${id}`]: ({ body }) => put({ ...one(id), version: one(id).version + 1, items: (body as RoadmapChange).items.map((row, index) => ({ recognitionStatus: "needs_review", itemId: `S-${index}`, ...row })) }),
      [`PATCH /roadmaps/${id}/settings`]: ({ body }) => {
        const change = body as Partial<Roadmap>;
        if (change.isMain) store.plans = [one(id), ...store.plans.filter(({ roadmapId }) => roadmapId !== id).map((other) => ({ ...other, isMain: false }))];
        return put({ ...one(id), ...change });
      },
      [`DELETE /roadmaps/${id}?expectedVersion=1`]: remove(id, 1),
      [`DELETE /roadmaps/${id}?expectedVersion=2`]: remove(id, 2),
      [`POST /roadmaps/${id}/checks`]: () =>
        json(200, {
          studentId: A.studentId, roadmapId: id, version: one(id).version,
          checks: {
            issues: [], credits: { plannedCredits: 0, plannedCreditsByTerm: {}, earnedCredits: 0, issues: [] },
            assessmentStatus: "checked", coverage: "loaded_rules_only", graduationDecision: "not_evaluated",
          },
          progress: { targetPoints: null, approvedPoints: 0, remainingPoints: null, plannedPoints: 0, projectedRemainingPoints: null, remainingTerms: null, averagePerTerm: null, status: "needs_review" },
        }),
      ...overrides,
    } satisfies Record<string, Handler>);
  store.plans.forEach(({ roadmapId }) => wire(roadmapId));
  const server = createFakeServer(routes);
  const bodies = (method: string, path: string) => server.calls.filter((call) => call.method === method && call.path === path).map((call) => call.body);
  return { ...server, store, bodies };
}

async function open(server: ReturnType<typeof plansServer>, path = "/roadmap") {
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  await screen.findByTestId("check-result");
  return router;
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const shownPlan = () => screen.getByTestId("roadmap-meta").dataset.roadmap;
const items = () => screen.getByTestId("roadmap-items");
const chips = () => within(screen.getByRole("navigation", { name: "계획안 고르기" })).getAllByText(/./, { selector: "a" });
const names = () => chips().map((chip) => chip.textContent);
const chip = (name: string) => chips().find((found) => found.textContent!.startsWith(name))!;
const removeData = () => click("데이터 실습 (C-DATA) 2027-1 삭제");

describe("계획을 여러 안으로 두기", () => {
  it("계획이 하나면 고르는 자리를 두지 않고, 새 안을 만들면 그 안을 연다", async () => {
    const server = plansServer(1);
    const router = await open(server);
    expect(screen.queryByRole("navigation", { name: "계획안 고르기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "나란히 비교" })).toBeNull();
    expect(screen.getByText(/지금은 계획이 하나입니다/)).toBeTruthy();
    const share = () => screen.getByRole("link", { name: "익명으로 공개" }).getAttribute("href");
    expect([screen.getByRole("link", { name: "다른 로드맵을 찾아" }).getAttribute("href"), share()]).toEqual(["/explore", "/explore?share=P1"]);

    click("다른 안 만들기");
    const form = screen.getByRole("form", { name: "다른 안 만들기" });
    fireEvent.change(within(form).getByLabelText("이름 (선택)"), { target: { value: " 창업 준비 " } });
    doubleClick(within(form).getByRole("button", { name: "만들기" }));
    await waitFor(() => expect(shownPlan()).toBe("N2"));
    expect(server.bodies("POST", "/roadmaps")).toEqual([{ studentId: A.studentId, name: "창업 준비", copyFrom: "P1" }]); // 빠르게 두 번 눌러도 하나
    expect(router.state.location.search).toBe("?plan=N2");
    expect(names()).toEqual(["1안대표", "창업 준비"]);
    expect(chip("창업 준비").getAttribute("aria-current")).toBe("page");
    expect(items().textContent).toContain("데이터 실습"); // 저장된 계획을 그대로 복사했다
    expect(screen.getByTestId("main-plan").textContent).toContain("대표 계획은 '1안'입니다.");
    expect(share()).toBe("/explore?share=N2");
    expect(screen.queryByRole("form", { name: "다른 안 만들기" })).toBeNull();
  });

  it("이름을 적지 않고 빈 계획으로도 만든다. 만들지 못하면 서버의 까닭을 보인다", async () => {
    let full = true;
    const server = plansServer(1);
    const make = server.routes["POST /roadmaps"];
    server.routes["POST /roadmaps"] = (request) => (full ? apiError(409, "PLAN_LIMIT", "계획은 10개까지 둘 수 있습니다.") : make(request));
    await open(server);
    click("다른 안 만들기");
    fireEvent.change(screen.getByLabelText("시작할 내용"), { target: { value: "empty" } });
    click("만들기");
    expect((await screen.findByText("계획안을 바꾸지 못했습니다")).closest("[role=alert]")!.textContent).toContain("계획은 10개까지 둘 수 있습니다.");
    expect(shownPlan()).toBe("P1");
    full = false;
    click("만들기");
    await waitFor(() => expect(shownPlan()).toBe("N2"));
    expect(server.bodies("POST", "/roadmaps").at(-1)).toEqual({ studentId: A.studentId });
    expect(items().textContent).not.toContain("데이터 실습");
  });

  it("편집본을 새 안으로 저장하면 지금 계획은 그대로 남고, 묻지 않고 새 안을 연다", async () => {
    const server = plansServer(1);
    await open(server);
    removeData();
    click("저장하기");
    fireEvent.change(screen.getByRole("textbox", { name: "바꾼 이유 (선택)" }), { target: { value: "웹에 집중" } });
    doubleClick(screen.getByRole("button", { name: "새 안으로 저장" }));
    await waitFor(() => expect(shownPlan()).toBe("N2"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(server.bodies("POST", "/roadmaps")).toEqual([
      { studentId: A.studentId, copyFrom: "P1", items: [{ itemId: "I2", courseId: "C-WEB", term: "2027-2", kind: "course", status: "planned" }], activities: [], reason: "웹에 집중" },
    ]);
    expect(server.calls.filter(({ method }) => method === "PATCH")).toEqual([]);
    expect(screen.getByText(/새 안으로 저장했습니다: 2안/)).toBeTruthy();
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
    expect(items().textContent).not.toContain("데이터 실습");

    fireEvent.click(chip("1안"));
    await waitFor(() => expect(shownPlan()).toBe("P1"));
    expect(items().textContent).toContain("데이터 실습");
    expect(screen.queryByText(/새 안으로 저장했습니다/)).toBeNull();
  });

  it("새 안으로 저장하지 못하면 편집본을 그대로 둔다", async () => {
    const server = plansServer(1, { "POST /roadmaps": () => apiError(409, "PLAN_LIMIT", "계획은 10개까지 둘 수 있습니다.") });
    await open(server);
    removeData();
    click("저장하기");
    click("새 안으로 저장");
    expect(await screen.findByText(/계획은 10개까지 둘 수 있습니다/)).toBeTruthy();
    expect(shownPlan()).toBe("P1");
    expect(screen.getByText("삭제 예정")).toBeTruthy();
    expect(screen.queryByTestId("version-conflict")).toBeNull();
  });

  it("저장하지 않은 변경이 있으면 다른 안으로 옮기기 전에 묻는다. 학기만 바꿔 볼 때는 묻지 않는다", async () => {
    const server = plansServer();
    const router = await open(server);
    removeData();
    fireEvent.change(screen.getByRole("combobox", { name: "학기별 보기" }), { target: { value: "2027-1" } });
    expect(router.state.location.search).toBe("?term=2027-1");
    expect(screen.queryByRole("alertdialog")).toBeNull();

    fireEvent.click(chip("웹 중심"));
    expect(await screen.findByRole("alertdialog", { name: "저장하지 않은 변경" })).toBeTruthy();
    click("여기 남기");
    expect(shownPlan()).toBe("P1");
    expect(screen.getByText("삭제 예정")).toBeTruthy();
    fireEvent.click(chip("웹 중심"));
    fireEvent.click(await screen.findByRole("button", { name: "변경을 버리고 이동" }));
    await waitFor(() => expect(shownPlan()).toBe("P2"));
    expect(items().textContent).toContain("웹 실습");
  });

  it("주소에 적힌 안을 바로 열고, 없는 안이면 대표를 연다", async () => {
    await open(plansServer(), "/roadmap?plan=P2");
    expect(shownPlan()).toBe("P2");
    cleanup();
    await open(plansServer(), "/roadmap?plan=GONE");
    expect(shownPlan()).toBe("P1");
  });

  it("대표와 이름을 바꿔도 고치고 있던 내용은 그대로이고, '내 계획' 패널이 새 대표를 따른다", async () => {
    const server = plansServer();
    await open(server, "/roadmap?plan=P2");
    expect((await screen.findByTestId("plan-main")).textContent).toContain("대표 계획 '1안' 기준");
    click("웹 실습 (C-WEB) 2027-1 삭제");

    click("대표로 정하기");
    await waitFor(() => expect(names()).toEqual(["웹 중심대표", "1안"]));
    expect(server.bodies("PATCH", "/roadmaps/P2/settings")).toEqual([{ isMain: true }]);
    expect(screen.queryByRole("button", { name: "대표로 정하기" })).toBeNull();
    expect(screen.getByText("삭제 예정")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("plan-main").textContent).toContain("대표 계획 '웹 중심' 기준"));

    click("이름 바꾸기");
    const form = screen.getByRole("form", { name: "계획 이름 바꾸기" });
    expect(within(form).getByRole("button", { name: "이름 저장" }).hasAttribute("disabled")).toBe(true); // 같은 이름
    fireEvent.change(within(form).getByLabelText("계획 이름"), { target: { value: "웹 개발 " } });
    fireEvent.click(within(form).getByRole("button", { name: "이름 저장" }));
    await waitFor(() => expect(names()).toEqual(["웹 개발대표", "1안"]));
    expect(server.bodies("PATCH", "/roadmaps/P2/settings").at(-1)).toEqual({ name: "웹 개발" });
    expect(screen.getByText("삭제 예정")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "계획 이름 바꾸기" })).toBeNull();
  });

  it("지우기는 한 번 더 확인하고, 지운 뒤에는 서버가 정한 대표를 연다", async () => {
    const server = plansServer(3);
    await open(server);
    click("지우기");
    const box = screen.getByRole("group", { name: "계획 지우기 확인" });
    expect(box.textContent).toMatch(/'1안'.*되돌릴 수 없습니다.*공개한 것도 함께 내려갑니다.*다른 안이 대표가 됩니다/);
    fireEvent.click(within(box).getByRole("button", { name: "지우지 않기" }));
    expect(server.calls.some(({ method }) => method === "DELETE")).toBe(false);

    removeData();
    click("저장하기");
    click("확인하고 저장");
    await waitFor(() => expect(screen.getByTestId("roadmap-meta").dataset.version).toBe("2"));
    click("지우기");
    fireEvent.click(within(screen.getByRole("group", { name: "계획 지우기 확인" })).getByRole("button", { name: "지우기" }));
    await waitFor(() => expect(shownPlan()).toBe("P2"));
    expect(server.calls.filter(({ method }) => method === "DELETE").map(({ path }) => path)).toEqual(["/roadmaps/P1?expectedVersion=2"]); // 방금 저장한 것까지 본 뒤 지운다
    expect(names()).toEqual(["웹 중심대표", "3안"]);
  });

  it("지우는 사이 다른 곳에서 고쳤으면 지우지 않고 알린다", async () => {
    const server = plansServer(2, { "DELETE /roadmaps/P1?expectedVersion=1": () => apiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 수정됐습니다.") });
    await open(server);
    click("지우기");
    fireEvent.click(within(screen.getByRole("group", { name: "계획 지우기 확인" })).getByRole("button", { name: "지우기" }));
    expect(await screen.findByText(/다른 곳에서 먼저 수정됐습니다/)).toBeTruthy();
    expect(names()).toEqual(["1안대표", "웹 중심"]);
  });
});

describe("계획을 나란히 비교하기", () => {
  const areas = (major: number, liberal: number | null, points = 250) => [
    { areaId: "major1", label: "제1트랙", metric: "credits", minimum: 39, projected: major },
    { areaId: "liberal", label: "교양", metric: "credits", minimum: 35, projected: liberal },
    { areaId: "major3", label: "연계전공", metric: "credits", minimum: null, projected: 3 },
    { areaId: "points", label: "비교과", metric: "points", minimum: 800, projected: points },
  ];
  const compared = (server: ReturnType<typeof plansServer>): ComparedPlan[] => {
    const [first, second] = ["P1", "P2"].map((id) => server.store.plans.find(({ roadmapId }) => roadmapId === id)!);
    return [
      { roadmap: first!, plannedCredits: 6, plannedCreditsByTerm: { "2027-1": 3, "2027-2": 3 }, issues: [], areas: areas(21, null) },
      { roadmap: second!, plannedCredits: 3, plannedCreditsByTerm: { "2027-1": 3 }, issues: [{ message: "필수 과목이 빠졌습니다.", status: "action_required" }], areas: areas(18, null, 200) },
    ];
  };
  const cell = (row: string, id: string) => within(screen.getByRole("row", { name: new RegExp(`^${row}`) })).getAllByRole("cell").find((found) => found.dataset.column === id)!;

  it("학점, 문제, 서로 다른 영역, 대표와 다른 점을 나란히 놓고, 같은 영역은 접어 둔다", async () => {
    const server = plansServer();
    server.routes["GET /roadmaps/comparison?id=P1&id=P2"] = () => json(200, { studentId: A.studentId, plans: compared(server) });
    await open(server);
    expect(server.calls.some(({ path }) => path.startsWith("/roadmaps/comparison"))).toBe(false); // 펼칠 때만 계산한다
    click("나란히 비교");
    const table = await screen.findByTestId("plan-table");
    expect(within(table).getAllByRole("rowheader").map((row) => row.textContent)).toEqual(["계획 학점", "확인할 문제", "제1트랙", "비교과", "대표와 다른 점", "고르기"]);
    expect(cell("계획 학점", "P1").textContent).toBe("6학점2027-1 3학점2027-2 3학점");
    expect(cell("계획 학점", "P2").textContent).toBe("3학점2027-1 3학점2027-2 0학점");
    expect(cell("확인할 문제", "P1").textContent).toBe("없음");
    expect(cell("확인할 문제", "P2").textContent).toContain("필수 과목이 빠졌습니다.");
    expect([cell("제1트랙", "P1"), cell("제1트랙", "P2")].map(({ textContent }) => textContent)).toEqual(["21 / 39학점", "18 / 39학점"]);
    expect([cell("비교과", "P1"), cell("비교과", "P2")].map(({ textContent }) => textContent)).toEqual(["250 / 800pt", "200 / 800pt"]);
    expect(cell("대표와 다른 점", "P1").textContent).toBe("기준");
    expect(cell("대표와 다른 점", "P2").textContent).toBe("웹 실습 옮김(2027년 2학기에서 2027년 1학기로), 데이터 실습 뺌");
    expect(screen.getByText("모든 안이 같은 졸업 기준 1개").closest("details")!.textContent).toContain("교양 확인 필요"); // 모르는 값을 0으로 적지 않는다
    expect(screen.getByText(/졸업 판정이 아닙니다/)).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "웹 중심 열기" }));
    await waitFor(() => expect(shownPlan()).toBe("P2"));
    expect(screen.getByTestId("plan-table")).toBeTruthy(); // 비교를 펼친 채로 옮겨 다닌다
    click("웹 중심 대표로 정하기");
    await waitFor(() => expect(cell("대표와 다른 점", "P2").textContent).toBe("기준"));
    expect(server.bodies("PATCH", "/roadmaps/P2/settings")).toEqual([{ isMain: true }]);
  });

  it("비교를 펼친 채 한 안을 지우면, 다시 계산하는 동안에도 지운 안을 보여 주지 않는다", async () => {
    const server = plansServer(3);
    const third = (): ComparedPlan => ({ roadmap: server.store.plans.at(-1)!, plannedCredits: 0, plannedCreditsByTerm: {}, issues: [], areas: areas(0, null) });
    server.routes["GET /roadmaps/comparison?id=P1&id=P2&id=P3"] = () => json(200, { studentId: A.studentId, plans: [...compared(server), third()] });
    server.routes["GET /roadmaps/comparison?id=P2&id=P3"] = () => deferred<Response>().promise;
    await open(server);
    click("나란히 비교");
    await screen.findByTestId("plan-table");
    click("지우기");
    fireEvent.click(within(screen.getByRole("group", { name: "계획 지우기 확인" })).getByRole("button", { name: "지우기" }));
    await waitFor(() => expect(names()).toEqual(["웹 중심대표", "3안"]));
    expect(within(screen.getByTestId("plan-table")).getAllByRole("columnheader").map(({ textContent }) => textContent!.trim())).toEqual(["항목", "웹 중심 대표", "3안"]);
  });

  it("넷 이상이면 대표와 지금 보는 안을 먼저 놓고, 세 개까지 고른다", async () => {
    const server = plansServer(4);
    const asked: string[] = [];
    for (const ids of [["P1", "P2", "P4"], ["P1", "P4"], ["P1", "P3", "P4"]]) {
      server.routes[`GET /roadmaps/comparison?${new URLSearchParams(ids.map((id) => ["id", id]))}`] = () => {
        asked.push(ids.join());
        return json(200, { studentId: A.studentId, plans: ids.map((id) => ({ roadmap: server.store.plans.find(({ roadmapId }) => roadmapId === id)!, plannedCredits: 0, plannedCreditsByTerm: {}, issues: [], areas: [] })) });
      };
    }
    await open(server, "/roadmap?plan=P4");
    click("나란히 비교");
    await waitFor(() => expect(asked).toEqual(["P1,P2,P4"]));
    const box = (name: string) => screen.getByRole("checkbox", { name });
    expect(box("3안").hasAttribute("disabled")).toBe(true); // 이미 세 개다
    fireEvent.click(box("웹 중심"));
    await waitFor(() => expect(asked.at(-1)).toBe("P1,P4"));
    fireEvent.click(box("3안"));
    await waitFor(() => expect(asked.at(-1)).toBe("P1,P3,P4"));
  });

  it("비교하지 못하면 알리고 다시 시도한다", async () => {
    const server = plansServer();
    let fail = true;
    server.routes["GET /roadmaps/comparison?id=P1&id=P2"] = () => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : json(200, { studentId: A.studentId, plans: compared(server) }));
    await open(server);
    click("나란히 비교");
    const alert = (await screen.findByText("계획을 비교하지 못했습니다")).closest("[role=alert]") as HTMLElement;
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    await screen.findByTestId("plan-table");
  });
});

describe("대표 계획을 쓰는 다른 화면", () => {
  const today = { asOf: "2026-12-16T11:08:41+09:00", timezone: "Asia/Seoul", topAction: null, nextActions: [], laterActions: [], excludedActionIds: [] };

  it("이번 주 할 일은 계획이 여러 개일 때만 어느 계획인지 적는다", async () => {
    for (const [count, text] of [[2, "대표 계획 '1안' 기준"], [1, "저장한 로드맵 기준"]] as const) {
      const server = plansServer(count, { "GET /today?roadmapId=P1": () => json(200, { studentId: A.studentId, roadmapId: "P1", version: 1, today }) });
      render(<RouterProvider router={createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/today"] })} />);
      expect((await screen.findByTestId("today-meta")).textContent).toContain(text);
      cleanup();
    }
  });

  it("늦게 온 답으로 학생이 바뀐 화면을 고치지 않는다", async () => {
    const gate = deferred<Response>();
    const box = { current: A };
    const server = plansServer(1, {
      "GET /demo/sessions/current": () => json(200, { student: box.current }),
      "POST /roadmaps": () => gate.promise,
    });
    await open(server);
    click("다른 안 만들기");
    click("만들기");
    box.current = students.withGoal;
    server.routes["GET /roadmaps"] = () => json(200, []);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await screen.findByRole("button", { name: "빈 로드맵 만들기" });
    await act(async () => gate.resolve(json(201, plan("N2", "2안", false, []))));
    expect(screen.getByRole("button", { name: "빈 로드맵 만들기" })).toBeTruthy();
    expect(screen.queryByTestId("roadmap-meta")).toBeNull();
  });
});
