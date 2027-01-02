import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, json, students, type Handler } from "../test/fakeServer";
import { ticksFor } from "./Columns";
import type { Operations } from "./operationsApi";

/*
 * 운영 현황 화면. 무엇을 세고 무엇을 비우는지는 서버가 정한다(tests/server/test_operations.py).
 * 여기서는 누구에게 보이는지, 받은 수를 그대로 옮기는지, 그림의 값을 글로도 읽을 수 있는지를 확인한다. 수와 이름은 모두 합성이다.
 */
afterEach(cleanup);

const found: Operations = {
  sample: true, asOf: "2027-03-12", people: 1400, planned: 1114, lately: 926, used: 1022,
  years: [{ year: 1, people: 900, fresh: 500, stale: 200 }, { year: 2, people: 400, fresh: 150, stale: 150 }, { year: 3, people: 97, fresh: 0, stale: 0 }, { year: null, people: 3, fresh: 3, stale: 0 }],
  weeks: [{ start: "2027-02-22", made: 76, edited: 51 }, { start: "2027-03-01", made: 304, edited: 280 }, { start: "2027-03-08", made: 133, edited: 374 }],
  terms: [
    { term: "2027-1", people: 978, courses: 2000, taken: 1660, missed: 200, top: [{ name: "합성 입문", people: 77 }] },
    { term: "2027-2", people: 469, courses: 1450, taken: 0, missed: 0, top: [{ name: "합성 자료구조", people: 41 }, { name: "합성 글쓰기", people: 36 }] },
    { term: "2028-1", people: 30, courses: 60, taken: 0, missed: 0, top: [] },
  ],
  combos: [{ name: "합성 가트랙 + 합성 나트랙", people: 30 }], goals: [{ name: "합성 기획자", people: 51 }], gaps: [{ name: "2027학번 이후", people: 868 }],
  days: [{ day: "2027-03-11", people: 214 }, { day: "2027-03-12", people: 0 }], pages: [{ name: "로드맵", people: 720 }], often: [{ name: "하루", people: 266 }, { name: "2~4일", people: 487 }],
};
const nothing: Operations = { ...found, sample: false, people: 2, planned: 0, lately: 0, used: 0, years: [{ year: 1, people: 2, fresh: 0, stale: 0 }], weeks: found.weeks.map(({ start }) => ({ start, made: 0, edited: 0 })), terms: [], combos: [], goals: [], gaps: [], days: [], pages: [], often: [] };

function open(operator: unknown, overrides: Record<string, Handler> = {}, path = "/operations") {
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: students.noGoal, scopeId: "scope-1", operator }),
    "GET /students/me": () => json(200, students.noGoal),
    "GET /operations": () => json(200, found),
    ...overrides,
  });
  render(<RouterProvider router={createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [path] })} />);
  return server;
}
const bars = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((row) => row.textContent);
const figure = (name: string) => screen.getByRole("heading", { level: 3, name }).parentElement!;
/** 첫 줄의 막대가 나뉜 몫. */
const parts = (name: string) => [...figure(name).querySelectorAll("li:first-child > .bar > i")].map((bar) => Number((bar as HTMLElement).style.flexGrow));

describe("누구에게 보이는지", () => {
  it("다른 학생에게는 메뉴가 없고, 주소로 들어와도 자료를 부르지 않는다", async () => {
    const server = open(null);
    expect(await screen.findByText("운영자로 정한 계정만 볼 수 있는 화면입니다.")).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "주요 메뉴" })).queryByRole("link", { name: "운영" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: /안의 화면$/ })).toBeNull();
    expect(server.count("GET", "/operations")).toBe(0);
  });

  it.each(["real", "sample"])("%s이면 메뉴가 하나 더 있고, 한 학생의 계획은 보이지 않는다", async (operator) => {
    open(operator);
    expect(await screen.findByText("가상 학생 1,400명 가운데 1,114명이 로드맵을 만들었어요")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "운영 현황" })).toBeTruthy();
    const menu = within(screen.getByRole("navigation", { name: "주요 메뉴" }));
    expect(menu.getAllByRole("link").map((link) => link.textContent)).toEqual(["물어보기", "로드맵", "이번 주", "공부", "내 기록", "운영"]);
    expect(menu.getByRole("link", { name: "운영" }).getAttribute("aria-current")).toBe("page");
    expect(within(screen.getByRole("navigation", { name: "운영 안의 화면" })).getAllByRole("link").map((link) => link.textContent)).toEqual(["운영 현황", "자료 올리기"]);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("모르는 값이 오면 세션 오류로 알린다", async () => {
    open("everyone");
    expect(await screen.findByText("세션을 확인하지 못했습니다")).toBeTruthy();
  });
});

describe("모아 센 것", () => {
  it("시연이면 가상 학생의 예시라고 먼저 알린다", async () => {
    open("sample");
    expect((await screen.findByText("시연용 예시입니다.")).parentElement!.textContent).toBe("시연용 예시입니다. 가상 학생 1,400명의 기록을 2027년 3월 12일에 보는 것처럼 꾸몄습니다. 실제 학생의 기록은 들어 있지 않습니다.");
    expect(screen.getByTestId("operations-tiles").textContent).toBe("로드맵을 만든 학생80%최근 30일에 로드맵을 저장한 학생926명최근 30일에 앱을 쓴 학생1,022명");
  });

  it("학년마다 만든 학생과 그대로 둔 학생을 적고, 그대로 둔 몫이 큰 학년을 알린다", async () => {
    open("sample");
    await screen.findByText("시연용 예시입니다.");
    expect(bars("학년마다 로드맵을 만든 학생")).toEqual([
      "1학년900명 가운데 700명최근 30일에 저장한 학생 500명, 30일 넘게 그대로인 학생 200명, 아직 만들지 않은 학생 200명",
      "2학년400명 가운데 300명최근 30일에 저장한 학생 150명, 30일 넘게 그대로인 학생 150명, 아직 만들지 않은 학생 100명",
      "3학년97명 가운데 0명최근 30일에 저장한 학생 0명, 30일 넘게 그대로인 학생 0명, 아직 만들지 않은 학생 97명",
      "학년 모름3명 가운데 3명최근 30일에 저장한 학생 3명, 30일 넘게 그대로인 학생 0명, 아직 만들지 않은 학생 0명",
    ]);
    expect(parts("학년마다 로드맵을 만든 학생")).toEqual([500, 200, 200]);
    expect(screen.getByText(/^2학년은 만든 로드맵의 50%가 30일 넘게 그대로입니다\./)).toBeTruthy();
  });

  it("막대를 가리키거나 누르면 그때의 값을, 벗어나면 가장 많았던 때를 적는다", async () => {
    open("sample");
    await screen.findByText("시연용 예시입니다.");
    const weeks = within(figure("지난 12주"));
    const said = () => weeks.getByTestId("picked").textContent;
    const columns = figure("지난 12주").querySelectorAll(".cols > li");
    expect(said()).toBe("가장 많았던 때는 3월 1일부터 한 주처음 만든 학생 304명, 고친 학생 280명");
    fireEvent.pointerEnter(columns[0]!);
    expect(said()).toBe("2월 22일부터 한 주처음 만든 학생 76명, 고친 학생 51명");
    expect(columns[0]!.hasAttribute("data-picked")).toBe(true);
    fireEvent.pointerLeave(columns[0]!.parentElement!);
    expect(said()).toContain("가장 많았던 때는");
    fireEvent.click(columns[2]!);
    expect(said()).toBe("3월 8일부터 한 주처음 만든 학생 133명, 고친 학생 374명");
  });

  it("그림의 모든 값은 표로도 읽을 수 있다", async () => {
    open("sample");
    await screen.findByText("시연용 예시입니다.");
    const text = (name: string) => within(within(figure(name)).getByRole("table", { name, hidden: true })).getAllByRole("row", { hidden: true }).map((row) => [...row.children].map((cell) => cell.textContent));
    expect(text("지난 12주")).toEqual([["한 주의 시작", "처음 만든 학생", "고친 학생"], ["2월 22일부터 한 주", "76명", "51명"], ["3월 1일부터 한 주", "304명", "280명"], ["3월 8일부터 한 주", "133명", "374명"]]);
    expect(text("지난 30일")).toEqual([["날짜", "쓴 학생"], ["3월 11일 목요일", "214명"], ["3월 12일 금요일", "0명"]]);
    expect(screen.getAllByRole("rowheader", { hidden: true })).toHaveLength(5);
    expect([...document.querySelectorAll(".plot")].map((plot) => plot.getAttribute("aria-hidden"))).toEqual(["true", "true"]);
    // 아래에는 지난주와 오늘까지 드문드문 날짜를 적고, 색의 뜻은 두 가지를 견줄 때만 적는다.
    expect(["지난 12주", "지난 30일"].map((name) => [...figure(name).querySelectorAll(".cols span")].map((tick) => tick.textContent))).toEqual([["2/22", "3/8"], ["3/12"]]);
    expect(["지난 12주", "지난 30일"].map((name) => figure(name).querySelectorAll(".bar-legend li").length)).toEqual([2, 0]);
    // 막대의 높이는 눈금의 맨 위(400명)를 기준으로 한다.
    expect([...figure("지난 12주").querySelectorAll(".cols i")].map((bar) => (bar as HTMLElement).style.height)).toEqual(["19%", "12.75%", "76%", "70%", "33.25%", "93.5%"]);
  });

  it("수강신청을 앞둔 학기를 먼저 고르고, 학기를 바꾸면 그 학기에 많이 담은 과목을 적는다", async () => {
    open("sample");
    await screen.findByText("시연용 예시입니다.");
    const pick = screen.getByRole<HTMLSelectElement>("combobox", { name: "많이 담은 과목을 볼 학기" });
    expect(pick.value).toBe("2027-2");
    expect(bars("2027년 2학기에 많이 담은 과목")).toEqual(["합성 자료구조41명", "합성 글쓰기36명"]);
    expect(screen.getByText("2027년 1학기에 계획한 과목의 83%를 신청하거나 이수했고, 10%는 실패하거나 취소했습니다.")).toBeTruthy();
    expect(parts("학기마다 담은 과목의 수")).toEqual([1660, 200, 140]);
    expect(bars("학기마다 담은 과목의 수")[0]).toBe("2027년 1학기2,000개학생 978명이 담음. 신청하거나 이수한 과목 1,660개, 실패하거나 취소한 과목 200개");
    fireEvent.change(pick, { target: { value: "2027-1" } });
    expect(bars("2027년 1학기에 많이 담은 과목")).toEqual(["합성 입문77명"]);
    fireEvent.change(pick, { target: { value: "2028-1" } });
    expect(screen.getByText("이 학기에는 다섯 명이 함께 담은 과목이 아직 없습니다.")).toBeTruthy();
  });

  it("결과가 거의 표시되지 않은 학기와 그대로 둔 몫이 작은 학년은 문장으로 말하지 않는다", async () => {
    const early = { ...found, terms: [{ ...found.terms[0]!, taken: 9, missed: 1 }], years: [{ year: 1, people: 900, fresh: 91, stale: 9 }] };
    open("real", { "GET /operations": () => json(200, early) });
    expect((await screen.findByRole<HTMLSelectElement>("combobox", { name: "많이 담은 과목을 볼 학기" })).value).toBe("2027-1");
    expect(screen.queryByText(/신청하거나 이수했고/)).toBeNull();
    expect(screen.queryByText(/30일 넘게 그대로입니다/)).toBeNull();
  });

  it("실제 기록이면 기준일을 적고, 세지 못한 묶음은 자리를 만들지 않는다", async () => {
    open("real", { "GET /operations": () => json(200, nothing) });
    expect(await screen.findByText("아직 로드맵을 만든 학생이 없어요")).toBeTruthy();
    expect(screen.queryByText("시연용 예시입니다.")).toBeNull();
    expect(screen.getByText(/^2027년 3월 12일 기준입니다\./)).toBeTruthy();
    expect(screen.getByText("최근 30일의 사용 기록이 아직 없습니다.")).toBeTruthy();
    expect(within(screen.getByRole("main")).getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["로드맵을 만들고 고친 때", "앱을 쓴 때와 화면", "표로 내려받기"]);
    expect(screen.queryByRole("heading", { name: "지난 12주" })).toBeNull();
    expect(screen.queryByText(/30일 넘게 그대로입니다/)).toBeNull();
  });

  it("불러오지 못하면 알리고 다시 시도한다", async () => {
    let broken = true;
    open("real", { "GET /operations": () => (broken ? apiError(503, "DATABASE_UNAVAILABLE", "잠시 뒤 다시 시도하세요.") : json(200, found)) });
    expect(await screen.findByText("운영 현황을 불러오지 못했습니다")).toBeTruthy();
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("시연용 예시입니다.")).toBeTruthy();
  });

  it("두 표는 누르면 파일로 내려받는다", async () => {
    open("sample");
    await screen.findByText("시연용 예시입니다.");
    for (const [name, href] of [["로드맵 표 받기", "/api/operations/roadmaps.csv"], ["사용 기록 표 받기", "/api/operations/usage.csv"]] as const) {
      const link = screen.getByRole("link", { name });
      expect([link.getAttribute("href"), link.hasAttribute("download")]).toEqual([href, true]);
    }
  });
});

it.each([
  [0, [0, 1]], [1, [0, 1]], [3, [0, 1, 2, 3]], [5, [0, 2, 4, 6]], [14, [0, 5, 10, 15]], [99, [0, 50, 100]], [237, [0, 100, 200, 300]], [374, [0, 100, 200, 300, 400]], [400, [0, 100, 200, 300, 400]], [1022, [0, 500, 1000, 1500]],
])("가장 큰 값이 %i이면 눈금은 %j", (most, ticks) => {
  expect(ticksFor(most)).toEqual(ticks);
});
