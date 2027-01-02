import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { createFakeServer, deferred, json, students } from "../test/fakeServer";
import type { CheckOptions, Roadmap, RoadmapChange } from "./roadmapApi";

/*
 * 과목을 잡아 다른 학기로 끌어다 놓는 화면.
 * 이 검사에는 화면 배치가 없어 포인터 아래에 무엇이 있는지를 검사가 정한다(under).
 * 실제 마우스와 손가락으로 끄는 것은 브라우저 시험(e2e/week2.mjs의 W2-DRAG)에서 확인한다.
 */

let under: Element | null = null;
beforeEach(() => {
  under = null;
  document.elementFromPoint = () => under;
});
afterEach(cleanup);

const A = students.noGoal;
const ID = `RM-${A.studentId}`;
const source = { sourceStatus: "needs_review", applicabilityStatus: "applies" };
const courses = [
  { courseId: "C-PICK", title: "선택 실습", credits: 3, ...source },
  { courseId: "C-FREE", title: "교양 실습", credits: 2, ...source },
  { courseId: "C-MUST", title: "필수 실습", credits: 3, ...source },
  { courseId: "C-DONE", title: "들은 실습", credits: 3, ...source },
];
const item = (itemId: string, courseId: string, term: string, status = "planned") => ({ itemId, courseId, term, kind: "course", status, recognitionStatus: "needs_review" });
const activity = (activityId: string, kind: string, title: string, term: string) => ({ activityId, kind, title, term, points: null });

/** C-MUST가 계획에 없으면 2027-1에 넣으라는 점검을 함께 보낸다. missed는 듣지 못했다고 표시한 항목이다. */
async function open(items: Roadmap["items"], activities: Roadmap["activities"] = [], missed: string[] = []) {
  const store: { roadmap: Roadmap; hold: Promise<unknown> | null } = {
    roadmap: { roadmapId: ID, studentId: A.studentId, version: 1, name: "1안", isMain: true, sourceRoadmapId: null, updatedAt: "2026-12-16T02:00:00+00:00", maxCredits: null, items, activities },
    hold: null,
  };
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: A }),
    "GET /students/me": () => json(200, A),
    "GET /catalog": () => json(200, { courses, rules: [], calendar: [] }),
    "GET /roadmaps": () => json(200, [store.roadmap]),
    [`GET /roadmaps/${ID}`]: () => json(200, store.roadmap),
    [`PATCH /roadmaps/${ID}`]: async ({ body }) => {
      await store.hold;
      const change = body as RoadmapChange;
      store.roadmap = { ...store.roadmap, version: 2, items: change.items.map((row, index) => ({ recognitionStatus: "needs_review", itemId: `N${index}`, ...row })) };
      return json(200, store.roadmap);
    },
    [`POST /roadmaps/${ID}/checks`]: ({ body }) => {
      const missing = !((body as CheckOptions).items ?? store.roadmap.items).some(({ courseId }) => courseId === "C-MUST");
      const change = { op: "add", courseId: "C-MUST", itemId: null, from: null, to: "2027-1", text: "필수 실습 넣기", note: "필수", sourceUrl: null };
      const fix = { id: "A", title: "필수 실습 넣기", changes: [change], left: [], solved: true, alsoSolved: [], newIssues: [], terms: [], requirement: null };
      const issue = { code: "REQUIRED_COURSE_MISSING", ruleId: "R", key: "must", itemIds: [], status: "needs_review", severity: "warning", message: "필수 실습이 없습니다.", fixes: [fix], ...source };
      return json(200, {
        studentId: A.studentId, roadmapId: ID, version: store.roadmap.version,
        checks: {
          issues: [...(missing ? [issue] : []), ...missed.map((itemId) => ({ ...issue, code: "COURSE_MISSED", key: itemId, itemIds: [itemId], fixes: [] }))], credits: { plannedCredits: 0, plannedCreditsByTerm: {}, earnedCredits: 0, issues: [] },
          assessmentStatus: "checked", coverage: "loaded_rules_only", graduationDecision: "not_evaluated",
        },
        progress: { targetPoints: null, approvedPoints: 0, remainingPoints: null, plannedPoints: 0, projectedRemainingPoints: null, remainingTerms: null, averagePerTerm: null, status: "needs_review" },
      });
    },
  });
  render(<RouterProvider router={createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/roadmap"] })} />);
  await screen.findByTestId("check-result");
  return { ...server, store, sent: () => server.calls.filter(({ method }) => method === "PATCH").map(({ body }) => body as RoadmapChange) };
}

const plan = () => screen.getByTestId("roadmap-items");
const card = (term: string) => plan().querySelector<HTMLElement>(`[data-term="${term}"]`)!;
const titles = (term: string) => [...card(term).querySelectorAll("li b")].map((b) => b.textContent);
const cards = () => [...plan().querySelectorAll<HTMLElement>("[data-term]")].map(({ dataset }) => dataset.term);
const strip = () => screen.queryByTestId("drop-terms");
const chip = (term: string) => strip()!.querySelector(`[data-drop="${term}"]`)!;
const row = (title: string) => screen.getAllByText(title).map((found) => found.closest("li")).find((li) => li !== null)!;
const grip = (title: string) => row(title).querySelector(".grip");

const grab = (title: string, extra = {}) => fireEvent.pointerDown(grip(title)!, { pointerId: 1, button: 0, buttons: 1, clientX: 10, clientY: 10, ...extra });
const move = (extra = {}) => fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: 90, clientY: 90, ...extra });
/** 끌어다 그 위로 가져간다. 학기 줄은 끌기 시작해야 나타나므로 함수로 받는다. */
const over = (place: () => Element | null) => {
  move();
  under = place();
  move({ clientX: 120 });
};
const release = (extra = {}) => fireEvent.pointerUp(window, { pointerId: 1, clientX: 120, clientY: 90, ...extra });
const nothingToSave = () => expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

const PLAN = [item("I1", "C-PICK", "2027-1"), item("I2", "C-MUST", "2027-1"), item("I3", "C-FREE", "2027-2")];

describe("끌어다 놓기", () => {
  it("학기 카드에 놓으면 편집본에서 그 학기로 옮기고, 저장할 때 같은 번호로 보낸다", async () => {
    const server = await open(PLAN);
    expect(screen.getByText("과목 이름 앞의 점을 잡아 끌면 다른 학기로 옮겨집니다.")).toBeTruthy();
    grab("선택 실습");
    expect(strip()).toBeNull(); // 아직 누르기만 했다
    over(() => card("2027-2").querySelector("h3"));
    expect([card("2027-1"), card("2027-2")].map(({ dataset }) => dataset.target)).toEqual(["false", "true"]);
    expect(within(document.querySelector<HTMLElement>(".drag-name")!).getByText("선택 실습")).toBeTruthy();
    expect([...strip()!.querySelectorAll("li")].map((li) => li.textContent).slice(0, 3)).toEqual(["2027-16학점", "2027-22학점", "2028-10학점"]);
    expect(strip()!.querySelectorAll("li")).toHaveLength(8);
    expect(titles("2027-1")).toEqual(["선택 실습", "필수 실습"]); // 놓기 전에는 그대로다
    under = card("2027-1");
    move({ clientX: 11, clientY: 11 }); // 처음 잡은 자리로 돌아와도 따라온다
    expect([card("2027-1"), card("2027-2")].map(({ dataset }) => dataset.target)).toEqual(["true", "false"]);

    over(() => card("2027-2"));
    release();
    expect(strip()).toBeNull();
    expect([titles("2027-1"), titles("2027-2")]).toEqual([["필수 실습"], ["선택 실습", "교양 실습"]]);
    expect(card("2027-2").dataset.target).toBe("false");
    expect(row("선택 실습").textContent).toContain("수정 · 저장 전 (2027-1에서 바꿈)");
    expect(screen.getByText("선택 실습 옮김: 2027년 1학기에서 2027년 2학기로. 저장하기를 눌러야 남습니다.").getAttribute("role")).toBe("status");

    click("저장하기");
    click("확인하고 저장");
    await screen.findByText(/저장했습니다\(저장본 2\)/);
    expect(server.sent()[0].items).toEqual(PLAN.map(({ recognitionStatus: _, ...sent }) => (sent.itemId === "I1" ? { ...sent, term: "2027-2" } : sent)));
  });

  it("카드가 없는 학기에는 아래 학기 줄에 놓는다. 활동도 옮기고, 바꾼 내용에서 되돌린다", async () => {
    await open(PLAN, [activity("P1", "program", "진로 캠프", "2027-1")]);
    expect(cards()).toEqual(["2027-1", "2027-2"]);
    grab("선택 실습");
    over(() => chip("2029-2"));
    expect([...strip()!.querySelectorAll<HTMLElement>('[data-target="true"]')].map(({ dataset }) => dataset.drop)).toEqual(["2029-2"]);
    release();
    expect(cards()).toEqual(["2027-1", "2027-2", "2029-2"]);
    expect(titles("2029-2")).toEqual(["선택 실습"]);
    grab("진로 캠프");
    over(() => chip("2028-1"));
    expect(chip("2027-1").textContent).toBe("2027-13학점"); // 활동은 학점에 세지 않는다
    release();
    expect(row("진로 캠프").textContent).toContain("2028년 1학기 · 비교과");
    click("선택 실습 되돌리기");
    click("진로 캠프 되돌리기");
    expect(titles("2027-1")).toEqual(["선택 실습", "필수 실습"]);
    nothingToSave();
  });

  it("듣지 못했다고 표시한 과목은 학기 줄의 학점에서도 뺀다", async () => {
    await open(PLAN, [], ["I1"]);
    grab("교양 실습");
    over(() => card("2027-1"));
    expect([chip("2027-1"), chip("2027-2")].map((term) => term.textContent)).toEqual(["2027-13학점", "2027-22학점"]);
  });

  it("제자리나 학기가 아닌 곳에 놓거나, 도중에 그만두면 아무것도 바뀌지 않는다", async () => {
    await open(PLAN);
    const stops: [string, () => Element | null, () => void][] = [
      ["제자리", () => card("2027-1"), release],
      ["학기가 아닌 곳", () => screen.getByTestId("save-dock"), release],
      ["화면 밖", () => null, release],
      ["Esc", () => card("2027-2"), () => (fireEvent.keyDown(window, { key: "Escape" }), release())],
      ["브라우저가 끊음", () => card("2027-2"), () => (fireEvent.pointerCancel(window, { pointerId: 1 }), release())],
      ["창 밖에서 손을 뗌", () => card("2027-2"), () => (move({ buttons: 0 }), release())],
    ];
    for (const [name, place, stop] of stops) {
      grab("선택 실습");
      over(place);
      expect(strip(), name).toBeTruthy();
      stop();
      expect(strip(), name).toBeNull();
      expect(card("2027-2").dataset.target, name).toBe("false");
      expect(titles("2027-1"), name).toEqual(["선택 실습", "필수 실습"]);
    }
    expect(screen.queryByText(/옮김/)).toBeNull();
    nothingToSave();
  });

  it("끄는 손가락만 따른다. 다른 키를 누르거나 다른 손가락이 닿아도 놓치지 않는다", async () => {
    await open(PLAN);
    grab("선택 실습");
    over(() => card("2027-2"));
    under = card("2027-1");
    move({ pointerId: 2, buttons: 0 });
    release({ pointerId: 2 });
    fireEvent.pointerCancel(window, { pointerId: 2 });
    fireEvent.keyDown(window, { key: "Shift" });
    expect(card("2027-2").dataset.target).toBe("true");
    under = card("2027-2");
    release();
    expect(titles("2027-2")).toEqual(["선택 실습", "교양 실습"]);
  });

  it("옮길 수 없는 학기에 놓으면 그대로 두고 까닭을 알린다", async () => {
    await open([...PLAN, item("I4", "C-PICK", "2027-2"), item("I5", "C-DONE", "2026-2", "completed")]);
    grab("교양 실습");
    over(() => card("2026-2"));
    release();
    expect(screen.getByText(/2027-1부터 계획할 수 있습니다/).getAttribute("role")).toBe("status");
    grab("선택 실습"); // 먼저 나오는 2027-1의 것
    over(() => card("2027-2"));
    release();
    expect(screen.getByText("2027-2 계획에 이미 있습니다: 선택 실습 (C-PICK)")).toBeTruthy();
    expect(titles("2027-2")).toEqual(["교양 실습", "선택 실습"]);
    nothingToSave();
  });

  it("빠진 필수 과목은 점검이 권한 학기가 아니어도 끌어다 넣는다", async () => {
    const server = await open([item("I3", "C-FREE", "2027-2"), item("I5", "C-DONE", "2026-2", "completed")]);
    expect(row("필수 실습").className).toBe("gap");
    grab("필수 실습");
    over(() => card("2026-2"));
    release();
    expect(screen.getByText(/2027-1부터 계획할 수 있습니다/)).toBeTruthy();
    expect(row("필수 실습").className).toBe("gap");
    grab("필수 실습");
    release();
    expect(row("필수 실습").className).toBe("gap"); // 누르기만 했다

    grab("필수 실습");
    over(() => card("2027-2"));
    release();
    expect(titles("2027-2")).toEqual(["교양 실습", "필수 실습"]);
    expect(screen.getByText("필수 실습 넣음: 2027년 2학기. 저장하기를 눌러야 남습니다.")).toBeTruthy();
    click("저장하기");
    click("확인하고 저장");
    await waitFor(() => expect(server.sent()).toHaveLength(1));
    expect(server.sent()[0].items.at(-1)).toEqual({ courseId: "C-MUST", term: "2027-2", kind: "course", status: "planned" });
  });

  it("끌지 않고 누르면 수정 양식을 연다. 손이 조금 떨린 것은 누른 것이다", async () => {
    await open(PLAN);
    grab("선택 실습", { button: 2 }); // 오른쪽 단추로는 잡히지 않는다
    release();
    expect(screen.queryByRole("form", { name: /선택 실습/ })).toBeNull();
    grab("선택 실습");
    move({ clientX: 13, clientY: 12 });
    expect(strip()).toBeNull();
    under = card("2027-2");
    release({ clientX: 13, clientY: 12 });
    expect(screen.getByRole("form", { name: "선택 실습 (C-PICK) 2027-1 수정" })).toBeTruthy();
    nothingToSave();
  });

  it("들은 과목, 지울 과목, 졸업 후 계획에는 손잡이가 없고, 저장하는 동안에는 잡히지 않는다", async () => {
    const server = await open([...PLAN, item("I5", "C-DONE", "2026-2", "completed")], [activity("G", "after", "대학원 준비", "G2")]);
    click("교양 실습 (C-FREE) 2027-2 삭제");
    expect(["선택 실습", "들은 실습", "교양 실습", "대학원 준비"].map((title) => grip(title) !== null)).toEqual([true, false, false, false]);
    const answer = deferred<void>();
    server.store.hold = answer.promise;
    click("저장하기");
    grab("필수 실습");
    over(() => card("2027-2"));
    click("확인하고 저장"); // 끄는 도중에 저장을 시작하면 그만둔다
    await screen.findByText("저장하는 중…");
    expect(strip()).toBeNull();
    release();
    grab("선택 실습");
    over(() => card("2027-2"));
    expect([strip(), row("선택 실습").querySelector<HTMLElement>(".grip")!.dataset.held]).toEqual([null, "false"]);
    release();
    expect(titles("2027-1")).toEqual(["선택 실습", "필수 실습"]);
    await act(async () => answer.resolve());
    await screen.findByText(/저장했습니다\(저장본 2\)/);
    over(() => card("2027-2")); // 그만둔 것은 저장이 끝나도 다시 끌리지 않는다
    expect(strip()).toBeNull();
    grab("선택 실습");
    over(() => card("2027-1"));
    expect(strip()).toBeTruthy();
  });
});
