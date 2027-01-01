import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, json, students, type Handler } from "../test/fakeServer";
import type { Ideas, Notes, Sheet } from "./consultationApi";
import { sheetText } from "./sheetText";

/*
 * 상담 자료 화면. 어떤 질문을 만들고 무엇을 AI에 보내는지는 서버가 정한다(tests/server/test_consultation.py).
 * 여기서는 고른 것만 인쇄와 복사에 들어가는지, 고른 것을 잃지 않고 저장하는지를 확인한다. 이름, 과목, 학점은 모두 합성이다.
 */

const print = vi.fn();
const writeText = vi.fn<(text: string) => Promise<void>>();
beforeEach(() => {
  print.mockReset();
  writeText.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("print", print);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A = students.noGoal;
const sheet: Sheet = {
  studentId: A.studentId, asOf: "2027-01-02T03:10:00+09:00", goal: "합성 서비스 기획", interests: ["데이터", "기획"],
  student: { isSynthetic: true, year: 2, term: "2026-2", cohortYear: 2025, graduationMonth: 202902, tracks: ["합성 가트랙", "합성 나트랙"] },
  plan: {
    roadmapId: "P1", name: "1안", isMain: true, version: 3, updatedAt: "2027-01-01T23:30:00+09:00", plannedCredits: 5,
    terms: [
      { term: "2027-1", credits: 3, courses: [{ title: "합성 데이터", credits: 3, category: "major_required", trackSlot: 1 }], activities: [] },
      { term: "2027-2", credits: 2, courses: [{ title: "합성 글쓰기", credits: 2, category: "liberal_required", trackSlot: null }], activities: [{ kind: "program", title: "합성 발표 모임", points: 20 }, { kind: "external", title: "합성 공모전", points: null }] },
      { term: "G1", credits: 0, courses: [], activities: [{ kind: "after", title: "합성 자격증을 따고\n분석가로 일한다.", points: null }] },
    ],
  },
  record: {
    earnedCredits: 21, fromSchool: true, unconfirmedCredits: 0, gpa: null,
    courses: [
      { term: "2026-1", title: "합성 입문", credits: 3, category: "major_basic", trackSlot: 1, status: "completed", grade: null },
      { term: "2026-2", title: "합성 통계", credits: 3, category: null, trackSlot: null, status: "registered", grade: null },
    ],
    activities: [{ title: "합성 봉사", term: "2026-1" }],
  },
  areas: [
    { areaId: "total", label: "총 졸업학점", metric: "credits", minimum: 130, confirmed: 21, projected: 26, projectedRemaining: 104 },
    { areaId: "basic1", label: "제1트랙 전공기초", metric: "credits", minimum: 3, confirmed: 3, projected: 3, projectedRemaining: 0 },
    { areaId: "points", label: "비교과 포인트", metric: "points", minimum: 800, confirmed: null, projected: null, projectedRemaining: null },
    { areaId: "certification", label: "졸업인증", metric: null, minimum: null, confirmed: null, projected: null, projectedRemaining: null },
  ],
  issues: [{ message: "필수 과목이 빠졌습니다.", status: "action_required" }],
  questions: [
    { id: "required:majorRequired1", text: "합성 설계는 꼭 들어야 하나요?", why: "합성 가트랙 전공필수입니다." },
    { id: "points", text: "비교과 프로그램을 추천해 주실 수 있나요?", why: "포인트가 모자랍니다." },
  ],
  notes: { hidden: [], own: ["휴학해도 되나요?"] },
  sources: [
    { label: "이수 내역: 학교 성적 화면", date: "2026-12-30T10:00:00+09:00", url: null },
    { label: "시간표: 2026년 2학기", date: "2026-12-27", url: "https://example.ac.kr/timetable" },
  ],
  counsel: {
    checkedOn: "2027-01-02", title: "합성 팀상담", message: "상담받는 제도입니다.", sourceTitle: "안내", sourceUrl: "https://example.ac.kr/guide", office: "합성 센터", officeUrl: "https://example.ac.kr/office",
    phone: "00-000-0000", place: "합성관", listUrl: "https://example.ac.kr/programs", listedOn: null, notices: [],
  },
};
const ideas: Ideas = { mode: "ai", notice: null, questions: ["대학원 준비는 언제 시작하나요?", "휴학해도 되나요?"], remainingToday: 7 };
const roadmap = (roadmapId: string, name: string, isMain: boolean) =>
  ({ roadmapId, studentId: A.studentId, version: 1, name, isMain, sourceRoadmapId: null, updatedAt: "2027-01-01T00:00:00+09:00", items: [] });

async function open({ path = "/consultation", value = sheet, plans = [roadmap("P1", "1안", true)], ...overrides }: { path?: string; value?: Sheet; plans?: unknown[] } & Record<string, unknown> = {}) {
  const routes: Record<string, Handler> = {
    "GET /demo/sessions/current": () => json(200, { student: A }),
    "GET /students/me": () => json(200, A),
    "GET /roadmaps": () => json(200, plans),
    "PUT /consultation/notes": ({ body }) => json(200, body),
    "POST /consultation/questions": () => json(200, ideas),
    ...(overrides as Record<string, Handler>),
  };
  // 자료 주소는 고른 계획과 성적에 따라 달라지므로 물어본 그대로 답한다.
  const server = createFakeServer(new Proxy(routes, {
    get: (known, key: string) => {
      if (known[key] || !key.startsWith("GET /consultation")) return known[key];
      const query = new URLSearchParams(key.split("?")[1]);
      const plan = plans.find((found) => (found as { roadmapId: string }).roadmapId === query.get("roadmapId")) as typeof value.plan;
      const grades = query.get("grades") === "true";
      return () => json(200, {
        ...value, plan: value.plan && { ...value.plan, ...(plan && { roadmapId: plan.roadmapId, name: plan.name, isMain: plan.isMain }) },
        record: { ...value.record, gpa: grades ? 3.5 : null, courses: value.record.courses.map((course) => ({ ...course, grade: grades && course.status === "completed" ? "A+" : null })) },
      });
    },
  }));
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  await screen.findByRole("button", { name: "인쇄하거나 PDF로 저장" });
  const sent = () => server.calls.filter(({ method }) => method === "PUT").map(({ body }) => body as Notes & { studentId: string });
  const asked = () => server.calls.filter(({ path: at, method }) => method === "GET" && at.startsWith("/consultation")).map(({ path: at }) => at);
  return { ...server, router, sent, asked };
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const headline = () => document.querySelector(".headline")!.textContent;
const rows = () => within(screen.getByTestId("consult-questions")).getAllByRole("listitem");
const box = (name: RegExp) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
const copied = () => writeText.mock.calls.at(-1)![0];
const settle = () => act(async () => {});

describe("상담 자료 한 장", () => {
  it("로드맵 메뉴에서 열고 목표, 계획, 이수, 모자란 요건, 질문, 기준일을 모은다", async () => {
    const { asked } = await open();
    expect(within(screen.getByRole("navigation", { name: "로드맵 안의 화면" })).getByRole("link", { name: "상담 자료" }).getAttribute("aria-current")).toBe("page");
    await waitFor(() => expect(headline()).toBe("상담에서 물어볼 질문 3개를 모았어요"));
    const about = screen.getByRole("region", { name: "내 정보와 목표" }).textContent;
    for (const part of ["제1트랙 합성 가트랙, 제2트랙 합성 나트랙", "2학년 · 2026년 2학기", "2025학번", "2029년 2월", "합성 서비스 기획", "데이터, 기획"]) expect(about).toContain(part);

    const areas = [...screen.getByTestId("consult-areas").querySelectorAll("tbody tr")].map((row) => [...row.children].map(({ textContent }) => textContent));
    expect(areas).toEqual([
      ["총 졸업학점", "130학점", "21학점", "26학점", "104학점"],
      ["제1트랙 전공기초", "3학점", "3학점", "3학점", "없음"],
      ["비교과 포인트", "800pt", "확인 필요", "확인 필요", "확인 필요"], // 모르는 값을 0으로 적지 않는다
    ]);
    expect(screen.getByText("앱이 판정하지 못해 학과에서 확인할 항목: 졸업인증")).toBeTruthy();
    expect(screen.getByText("취득 21학점(학교 성적 화면의 값)")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "대표 계획 '1안'" })).toBeTruthy();
    expect([...screen.getByTestId("consult-plan").querySelectorAll("tr")].map(({ textContent }) => textContent)).toEqual([
      "2027년 1학기 3학점합성 데이터 (1트랙 전공필수, 3학점)",
      "2027년 2학기 2학점합성 글쓰기 (필수교양, 2학점), 비교과: 합성 발표 모임 (예정 20pt), 교외 활동: 합성 공모전",
      "졸업 1년 차 합성 자격증을 따고 분석가로 일한다.", // 학기가 아니라 학점을 적지 않는다
    ]);
    expect(screen.getByText("필수 과목이 빠졌습니다.", { exact: false }).textContent).toBe("조치 필요 필수 과목이 빠졌습니다.");
    expect([...screen.getByTestId("consult-record").querySelectorAll("tr")].map(({ textContent }) => textContent)).toEqual([
      "2026년 1학기 3학점합성 입문 (1트랙 전공기초, 3학점)",
      "2026년 2학기 0학점합성 통계 (3학점, 신청)",
    ]);
    expect(screen.getByTestId("consult-sources").textContent).toBe("이수 내역: 학교 성적 화면 2026-12-30시간표: 2026년 2학기 2026-12-27");
    expect(screen.getByText(/졸업 판정이 아닙니다/)).toBeTruthy();
    expect(asked()).toEqual(["/consultation"]); // 성적은 달라고 하지 않는다
  });

  it("계획이 없으면 없다고 적고 이수 현황만으로 만든다", async () => {
    await open({ plans: [], value: { ...sheet, plan: null, issues: [], record: { ...sheet.record, fromSchool: false, courses: [], activities: [] } } });
    expect(screen.getByRole("link", { name: "로드맵 만들기" }).getAttribute("href")).toBe("/roadmap");
    expect(screen.queryByTestId("consult-plan")).toBeNull();
    expect(screen.queryByRole("heading", { name: "이수 과목" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /성적도 넣기|이수 과목 넣기/ })).toBeNull();
    expect(screen.getByText("앱에 적은 이수 내역이 없습니다.")).toBeTruthy(); // 0학점을 취득했다고 적지 않는다
    cleanup();
    await open({ value: { ...sheet, record: { ...sheet.record, fromSchool: false, unconfirmedCredits: 18 } } });
    expect(screen.getByText(/취득 21학점/).textContent).toBe("취득 21학점(적은 이력을 더한 값) 이 가운데 18학점은 학교 기록으로 확인하지 못해 아래 학점에 넣지 않았습니다.");
    expect(screen.queryByRole("checkbox", { name: /성적도 넣기/ })).toBeNull();
  });

  it("성적은 넣겠다고 할 때만 불러오고, 이수 과목을 빼면 함께 빠진다", async () => {
    const { asked } = await open();
    fireEvent.click(box(/성적도 넣기/));
    expect(await screen.findByText("취득 21학점(학교 성적 화면의 값), 평균평점 3.50")).toBeTruthy();
    expect(asked()).toEqual(["/consultation", "/consultation?grades=true"]);
    expect(screen.getByTestId("consult-record").textContent).toContain("합성 입문 (1트랙 전공기초, 3학점, A+)");
    fireEvent.click(box(/이수 과목 넣기/));
    expect(screen.queryByTestId("consult-record")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /성적도 넣기/ })).toBeNull();
    await waitFor(() => expect(asked().at(-1)).toBe("/consultation"));
    expect(await screen.findByText("취득 21학점(학교 성적 화면의 값)")).toBeTruthy();
  });

  it("여러 계획 가운데 골라 만들고, 지운 계획의 주소로 들어오면 대표 계획으로 만든다", async () => {
    const plans = [roadmap("P1", "1안", true), roadmap("P2", "웹 중심", false)];
    const { asked, router } = await open({ plans });
    fireEvent.change(screen.getByRole("combobox", { name: "계획" }), { target: { value: "P2" } });
    expect(await screen.findByRole("heading", { name: "계획 '웹 중심'" })).toBeTruthy();
    expect(asked()).toEqual(["/consultation", "/consultation?roadmapId=P2"]);
    expect(router.state.location.search).toBe("?plan=P2");
    cleanup();
    const gone = await open({ plans, path: "/consultation?plan=GONE" });
    expect(gone.asked()).toEqual(["/consultation"]);
  });

  it("만들지 못하면 알리고 다시 시도한다", async () => {
    let fail = true;
    const server = createFakeServer({
      "GET /demo/sessions/current": () => json(200, { student: A }),
      "GET /roadmaps": () => json(200, []),
      "GET /consultation": () => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : json(200, sheet)),
    });
    render(<RouterProvider router={createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/consultation"] })} />);
    const alert = (await screen.findByText("상담 자료를 만들지 못했습니다")).closest("[role=alert]") as HTMLElement;
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    await screen.findByTestId("consult-questions");
  });
});

describe("확인할 질문", () => {
  it("묻지 않을 질문을 빼면 저장하고, 인쇄와 복사에서 뺀다", async () => {
    const { sent } = await open();
    fireEvent.click(box(/비교과 프로그램을 추천/));
    expect(rows().map((row) => row.dataset.off)).toEqual(["false", "true", undefined]);
    expect(headline()).toBe("상담에서 물어볼 질문 2개를 모았어요");
    expect(sent()).toEqual([{ studentId: A.studentId, hidden: ["points"], own: ["휴학해도 되나요?"] }]);
    click("글로 복사");
    await screen.findByText(/글로 복사했습니다/);
    expect(copied()).toContain("■ 확인할 질문\n1. 합성 설계는 꼭 들어야 하나요?\n2. 휴학해도 되나요?\n\n");
    expect(copied()).not.toContain("비교과 프로그램을 추천");
    await settle();
    fireEvent.click(box(/비교과 프로그램을 추천/));
    expect(sent().at(-1)!.hidden).toEqual([]);
  });

  it("질문을 직접 더하고 뺀다. 같은 질문은 두 번 넣지 않고 열 개까지만 받는다", async () => {
    const { sent } = await open({ value: { ...sheet, notes: { hidden: [], own: Array.from({ length: 9 }, (_, index) => `질문 ${index}번인가요?`) } } });
    const write = (text: string) => {
      fireEvent.change(screen.getByLabelText("더 묻고 싶은 것"), { target: { value: text } });
      fireEvent.submit(screen.getByRole("form", { name: "질문 더하기" }));
    };
    write("  ");
    write("질문 3번인가요?");
    expect(sent()).toEqual([]);
    write(" 교환학생은 언제 가나요? ");
    expect(sent().at(-1)!.own.at(-1)).toBe("교환학생은 언제 가나요?");
    expect((screen.getByLabelText("더 묻고 싶은 것") as HTMLInputElement).value).toBe("");
    write("하나 더 되나요?");
    expect(sent()).toHaveLength(1);
    expect(screen.getByText(/질문은 10개까지 더할 수 있습니다/)).toBeTruthy();
    await settle();
    click("'질문 0번인가요?' 빼기");
    expect(sent().at(-1)!.own).toHaveLength(9);
  });

  it("저장하는 사이 또 바꾸면 겹쳐 보내지 않고 마지막 것을 이어서 보낸다", async () => {
    const gate = deferred<Response>();
    let first = true;
    const { sent } = await open({ "PUT /consultation/notes": ({ body }: { body: unknown }) => (first ? ((first = false), gate.promise) : json(200, body)) });
    fireEvent.click(box(/비교과 프로그램을 추천/));
    fireEvent.click(box(/합성 설계는/));
    fireEvent.click(box(/비교과 프로그램을 추천/));
    expect(sent().map(({ hidden }) => hidden)).toEqual([["points"]]);
    await act(async () => gate.resolve(json(200, {})));
    await waitFor(() => expect(sent().map(({ hidden }) => hidden)).toEqual([["points"], ["required:majorRequired1"]]));
    expect(rows().map((row) => row.dataset.off)).toEqual(["true", "false", undefined]);
  });

  it("저장하지 못해도 고른 것은 화면에 남고, 다시 저장할 수 있다", async () => {
    let fail = true;
    const { sent } = await open({ "PUT /consultation/notes": ({ body }: { body: unknown }) => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : json(200, body)) });
    fireEvent.click(box(/비교과 프로그램을 추천/));
    await screen.findByText("고른 질문을 저장하지 못했습니다");
    expect(rows()[1]!.dataset.off).toBe("true");
    fail = false;
    click("다시 저장");
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent().at(-1)!.hidden).toEqual(["points"]);
    expect(screen.queryByText("고른 질문을 저장하지 못했습니다")).toBeNull();
  });

  it("AI가 제안한 질문은 골라 넣은 것만 자료에 들어간다", async () => {
    const { calls, sent } = await open();
    fireEvent.change(screen.getByLabelText("더 묻고 싶은 것"), { target: { value: " 대학원 " } });
    click("AI에게 질문 받기");
    const offered = await screen.findByTestId("consult-ideas");
    expect(calls.find(({ path }) => path === "/consultation/questions")!.body).toEqual({ studentId: A.studentId, roadmapId: "P1", text: "대학원" });
    expect(offered.textContent).toContain("오늘 AI를 7번 더 쓸 수 있습니다.");
    expect(within(offered).getAllByRole("listitem").map(({ firstChild }) => firstChild!.textContent)).toEqual(["대학원 준비는 언제 시작하나요?"]); // 이미 적은 질문은 빼고 보인다
    expect(sent()).toEqual([]);
    click("'대학원 준비는 언제 시작하나요?' 넣기");
    expect(sent().at(-1)!.own).toEqual(["휴학해도 되나요?", "대학원 준비는 언제 시작하나요?"]);
    expect(within(offered).queryAllByRole("listitem")).toEqual([]);
  });

  it("AI를 쓰지 못하면 까닭을 알리고 나머지는 그대로 쓴다", async () => {
    await open({ "POST /consultation/questions": () => json(200, { mode: "rules", notice: "오늘 쓸 수 있는 횟수를 다 썼습니다.", questions: [], remainingToday: 0 } satisfies Ideas) });
    click("AI에게 질문 받기");
    const offered = await screen.findByTestId("consult-ideas");
    expect(offered.textContent).toBe("오늘 쓸 수 있는 횟수를 다 썼습니다.");
    cleanup();
    await open({ "POST /consultation/questions": () => apiError(503, "AI_OFF", "AI가 꺼져 있습니다.") });
    click("AI에게 질문 받기");
    expect((await screen.findByText("AI에게 질문을 받지 못했습니다")).closest("[role=alert]")!.textContent).toContain("AI가 꺼져 있습니다.");
    expect(rows()).toHaveLength(3);
  });
});

describe("인쇄와 복사", () => {
  it("인쇄를 누르면 브라우저의 인쇄를 연다. 다시 만드는 동안에는 누를 수 없다", async () => {
    const gate = deferred<Response>();
    await open({ "GET /consultation?grades=true": () => gate.promise });
    click("인쇄하거나 PDF로 저장");
    expect(print).toHaveBeenCalledTimes(1);
    fireEvent.click(box(/성적도 넣기/));
    expect((screen.getByRole("button", { name: "인쇄하거나 PDF로 저장" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => gate.resolve(json(200, sheet)));
    expect((screen.getByRole("button", { name: "인쇄하거나 PDF로 저장" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("복사하지 못하는 브라우저에서는 글을 직접 고를 수 있게 보인다", async () => {
    writeText.mockRejectedValue(new Error("막힘"));
    await open();
    click("글로 복사");
    const area = (await screen.findByLabelText(/바로 복사하지 못했습니다/)) as HTMLTextAreaElement;
    expect(area.value).toContain("상담 자료 (2027-01-02)");
    cleanup();
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    await open();
    click("글로 복사");
    expect(await screen.findByLabelText(/바로 복사하지 못했습니다/)).toBeTruthy();
  });

  it("글에는 고른 것만 들어가고, 모르는 값은 모른다고 적는다", () => {
    const text = sheetText(sheet, ["첫 질문인가요?"], true);
    expect(text.split("\n")).toEqual([
      "상담 자료 (2027-01-02)", "트랙: 제1트랙 합성 가트랙, 제2트랙 합성 나트랙", "학년과 학기: 2학년 · 2026년 2학기", "적용 학번: 2025학번", "졸업 예정: 2029년 2월", "목표: 합성 서비스 기획", "관심 분야: 데이터, 기획", "",
      "■ 확인할 질문", "1. 첫 질문인가요?", "",
      "■ 현재 이수와 모자란 요건", "취득 21학점(학교 성적 화면의 값)",
      "- 총 졸업학점: 기준 130학점, 확인된 이수 21학점, 계획까지 26학점, 모자람 104학점",
      "- 제1트랙 전공기초: 기준 3학점, 확인된 이수 3학점, 계획까지 3학점, 모자람 없음",
      "- 비교과 포인트: 기준 800pt, 확인된 이수 확인 필요, 계획까지 확인 필요, 모자람 확인 필요",
      "- 학과에서 확인할 항목: 졸업인증", "",
      "■ 대표 계획 '1안' 5학점", "- 2027년 1학기 3학점: 합성 데이터 (1트랙 전공필수, 3학점)", "- 2027년 2학기 2학점: 합성 글쓰기 (필수교양, 2학점), 비교과: 합성 발표 모임 (예정 20pt), 교외 활동: 합성 공모전", "- 졸업 1년 차: 합성 자격증을 따고 분석가로 일한다.", "",
      "■ 계획에서 확인할 문제", "- [조치 필요] 필수 과목이 빠졌습니다.", "",
      "■ 이수 과목", "- 2026년 1학기 3학점: 합성 입문 (1트랙 전공기초, 3학점)", "- 2026년 2학기 0학점: 합성 통계 (3학점, 신청)", "- 활동: 합성 봉사", "",
      "■ 자료 기준일", "- 이수 내역: 학교 성적 화면 (2026-12-30)", "- 시간표: 2026년 2학기 (2026-12-27)", "",
      "졸업 판정이 아닌 상담 참고 자료입니다. 최종 확인은 학과와 학사 공지에서 합니다.",
    ]);
    const bare = sheetText({ ...sheet, plan: null, issues: [], goal: null, interests: [], student: { isSynthetic: false, year: null, term: null, cohortYear: null, graduationMonth: null, tracks: [] } }, [], false);
    expect(bare).toContain("트랙: 아직 고르지 않음\n학년과 학기: 확인 필요\n적용 학번: 확인 필요\n졸업 예정: 확인 필요\n목표: 아직 적지 않음\n\n■ 현재 이수");
    expect(bare).not.toMatch(/확인할 질문|대표 계획|이수 과목|계획에서 확인할 문제/);
    const summer = { ...sheet.record.courses[0]!, title: "합성 계절 과목", term: "2026-S" };
    const typed = sheetText({ ...sheet, record: { ...sheet.record, fromSchool: false, unconfirmedCredits: 18, courses: [...sheet.record.courses, summer] } }, [], true);
    expect(typed).toContain("\n취득 21학점(적은 이력을 더한 값). 이 가운데 18학점은 학교 기록으로 확인하지 못해 아래 학점에 넣지 않았습니다.\n");
    expect(typed.match(/- 2026년 .*?학기/g)).toEqual(["- 2026년 1학기", "- 2026년 하계 계절학기", "- 2026년 2학기"]);
    const many = sheetText({ ...sheet, issues: Array.from({ length: 11 }, (_, index) => ({ message: `문제 ${index}`, status: "needs_review" })) }, [], false);
    expect(many).toContain("- [확인 필요] 문제 7\n- 이 밖에 3개\n");
  });
});
