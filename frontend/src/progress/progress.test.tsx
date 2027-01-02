import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import type { Student } from "../session/sessionApi";
import { apiError, createFakeServer, deferred, json, type Handler } from "../test/fakeServer";
import type { Progress, ProgressRow, State, YearOverview } from "./progressApi";

/* 로드맵 현황: 달성률, 계획한 것마다의 표시, 학년별로 모아 보기. 학생, 과목, 활동은 모두 합성이다. */
afterEach(cleanup);

const member: Student = {
  studentId: "ACC-TEST", cohortYear: 2026, term: "2026-2", year: 1, collegeId: "합성대학", trackIds: ["X001", "X002"], trackNames: ["합성 가트랙", "합성 나트랙"], goal: null, isSynthetic: false, programPath: "regular_dual",
};
const row = (key: string, title: string, extra: Partial<ProgressRow> = {}): ProgressRow => ({
  key, title, kind: "course", credits: 3, category: "major_required", points: null, state: "planned", recorded: false, ...extra,
});
const activity = (key: string, kind: ProgressRow["kind"], title: string, points: number | null = null) => row(key, title, { kind, points, credits: null, category: null });
const TERMS = [
  { term: "2026-2", rows: [row("old", "합성 지난과목")] },
  {
    term: "2027-1",
    rows: [
      row("web", "합성 웹개발"),
      row("net", "합성 네트워크", { category: null, state: "applied" }),
      row("data", "합성 통계", { category: "liberal_required", credits: 2, state: "done", recorded: true }),
      row("sql", "합성 데이터", { state: "applied", recorded: true }),
      activity("camp", "program", "합성 캠프", 120),
      activity("talk", "program", "합성 특강", 80),
      activity("micro", "system", "합성 과정"),
      activity("cert", "external", "합성 자격증"),
    ],
  },
  { term: "2027-2", rows: [row("ai", "합성 인공지능")] },
];
const year = (value: number, extra: Partial<YearOverview> = {}): YearOverview => ({
  year: value, earned: 0, studying: 0, planned: 0, received: 0, expected: 0, joined: 0, system: [], external: [], ...extra,
});
const YEARS = [
  year(1, { earned: 15, studying: 3, received: 250, joined: 2, external: [{ title: "합성 동아리", state: "done" }] }),
  year(2, { planned: 12, expected: 200, system: [{ title: "합성 과정", state: "applied" }], external: [{ title: "합성 자격증", state: "planned" }] }),
  year(3), year(4),
];
const count = (terms: Progress["terms"]) => terms.flatMap(({ rows }) => rows);
const progress = (extra: Partial<Progress> = {}): Progress => {
  const terms = extra.terms ?? TERMS;
  return {
    studentId: "ACC-TEST", plan: { roadmapId: "R1", name: "1안", version: 1 }, currentTerm: "2026-2", years: YEARS, pointsChecked: true, after: [], ...extra,
    terms, done: count(terms).filter(({ state }) => state === "done").length, total: count(terms).length,
  };
};
const area = (areaId: string, confirmed: number | null, minimum: number) => ({
  areaId, label: areaId, ruleId: areaId, metric: areaId === "points" ? "points" : "credits", minimum, confirmed, projected: confirmed, remaining: confirmed === null ? null : Math.max(0, minimum - confirmed),
  projectedRemaining: null, status: "missing", reason: "합성 검증", sourceStatus: "verified", sources: [],
});
const AREAS = [area("total", 18, 130), area("major1", 9, 39), area("major2", 41, 39), area("liberal", 22, 31), area("points", 220, 800)];

type Options = { value?: Progress; areas?: unknown[]; save?: Handler; more?: Record<string, Handler> };
/** 서버처럼 표시 하나만 바꾸고 전체를 돌려준다. */
function open(path = "/progress", { value = progress(), areas = AREAS, save, more = {} }: Options = {}) {
  let saved = value;
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: member, scopeId: "member" }),
    "GET /students/me": () => json(200, member),
    "GET /school-records": () => json(200, { studentId: member.studentId, status: "not_imported" }),
    "GET /history": () => json(200, { studentId: member.studentId, version: 1, goal: null, interests: [], courses: [], activities: [] }),
    "GET /roadmaps": () => json(200, []),
    "GET /eclass": () => json(200, { studentId: member.studentId, status: "not_connected" }),
    "GET /graduation": () => json(200, { basis: { studentId: member.studentId, historyVersion: 1, roadmapVersion: null }, status: "missing", areas, missingRequirements: [], pendingRecognitionCourseCodes: [] }),
    "GET /progress": () => json(200, saved),
    "PUT /progress": async (request) => {
      const refused = await save?.(request);
      if (refused && !refused.ok) return refused;
      const { key, state } = request.body as { key: string; state: State };
      saved = progress({ ...saved, terms: saved.terms.map(({ term, rows }) => ({ term, rows: rows.map((one) => (one.key === key ? { ...one, state } : one)) })) });
      return json(200, saved);
    },
    ...more,
  });
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  const sent = () => server.calls.filter((call) => call.method === "PUT").map((call) => call.body as { key: string; state: State });
  return { ...server, router, sent };
}
const line = async (title: string) => within((await screen.findByText(title, { selector: "b" })).closest("li")!);
const press = async (title: string, name: string) => fireEvent.click((await line(title)).getByRole("button", { name }));
const pressed = async (title: string) => (await line(title)).getAllByRole("button").filter((button) => button.getAttribute("aria-pressed") === "true").map((button) => button.textContent);
const rates = async () => {
  await screen.findByText("총학점", { selector: ".rates span" });
  return within(screen.getByTestId("rates")).getAllByRole("listitem").map((item) => [...item.children].map((part) => part.textContent).filter(Boolean).join(" "));
};
const group = (name: RegExp) => within(screen.getByRole("group", { name }));

describe("달성률", () => {
  it("로드맵의 진행과 졸업까지의 학점, 포인트를 기준과 함께 적는다. 다 채우기 전에는 100%가 아니고, 넘게 채워도 100%까지만 적는다", async () => {
    open(undefined, { areas: [...AREAS.slice(0, 3), area("liberal", 30.9, 31), AREAS[4]] });
    expect(await screen.findByText("계획한 10개 가운데 1개를 마쳤어요")).toBeTruthy();
    expect(await rates()).toEqual(["로드맵 10% 1 / 10개", "총학점 13% 18 / 130학점", "제1트랙 23% 9 / 39학점", "제2트랙 100% 41 / 39학점", "교양 99% 30.9 / 31학점", "비교과 27% 220 / 800점"]);
    expect(screen.queryByText(/^확인이 필요한 값은/)).toBeNull();
  });

  it("확인하지 못한 값은 0%가 아니라 확인 필요로 적고, 채울 곳을 알려 준다", async () => {
    open(undefined, { areas: [area("total", 0, 130), area("major1", null, 39)] });
    expect(await rates()).toEqual(["로드맵 10% 1 / 10개", "총학점 0% 0 / 130학점", "제1트랙 확인 필요", "제2트랙 확인 필요", "교양 확인 필요", "비교과 확인 필요"]);
    expect(screen.getByText(/^확인이 필요한 값은/).querySelector("a")!.getAttribute("href")).toBe("/history");
  });

  it("기준은 알지만 받은 포인트를 모르면 비율을 적지 않는다", async () => {
    const grades = { summary: { earnedCredits: 99, gpa: 3.67, requiredCredits: 130, requiredPoints: 800 } };
    open(undefined, { areas: AREAS.slice(0, 4), more: { "GET /school-records": () => json(200, { studentId: member.studentId, status: "ready", grades, points: null }) } });
    expect((await rates()).filter((text) => /총학점|비교과/.test(text))).toEqual(["총학점 76% 99 / 130학점", "비교과 확인 필요"]);
  });

  it("학점을 불러오지 못하면 알리고 그 자리에서 다시 불러온다", async () => {
    const { routes } = open(undefined, { more: { "GET /graduation": () => apiError(503, "DOWN", "합성 오류") } });
    const note = async () => within((await screen.findByText("달성률", { selector: "h2" })).closest("section")!);
    expect(await (await note()).findByText(/일부 기록을 불러오지 못했습니다/)).toBeTruthy();
    expect((await rates())[1]).toBe("총학점 확인 필요");
    expect(screen.queryByText(/^확인이 필요한 값은/)).toBeNull();
    routes["GET /graduation"] = () => json(200, { basis: { studentId: member.studentId, historyVersion: 1, roadmapVersion: null }, status: "missing", areas: AREAS, missingRequirements: [], pendingRecognitionCourseCodes: [] });
    fireEvent.click((await note()).getByRole("button", { name: "다시 불러오기" }));
    await waitFor(async () => expect((await rates())[1]).toBe("총학점 13% 18 / 130학점"));
  });
});

describe("학기별 현황", () => {
  it("이번 학기부터 열고, 고른 학기는 주소에 남는다", async () => {
    const { router } = open(undefined, { value: progress({ currentTerm: "2027-1" }) });
    const select = (await screen.findByLabelText("학기")) as HTMLSelectElement;
    expect(select.value).toBe("2027-1");
    expect([...select.options].map((option) => option.textContent)).toEqual(["2026년 2학기", "2027년 1학기", "2027년 2학기"]);
    expect(screen.getByTestId("term-rate").textContent).toBe("2027년 1학기에 계획한 8개 가운데 1개를 마쳤습니다(12%).");
    fireEvent.change(select, { target: { value: "2027-2" } });
    expect(await screen.findByText("합성 인공지능")).toBeTruthy();
    expect(screen.queryByText("합성 웹개발")).toBeNull();
    expect(screen.queryByRole("heading", { level: 3, name: /^비교과/ })).toBeNull(); // 없는 종류는 적지 않는다
    expect(router.state.location.search).toBe("?term=2027-2");
    cleanup();
    open("/progress?term=2026-2", { value: progress({ currentTerm: "2027-1" }) });
    expect(await screen.findByText("합성 지난과목")).toBeTruthy();
    cleanup();
    open("/progress?term=2031-1", { value: progress({ currentTerm: "2030-1" }) }); // 없는 학기이고, 계획이 모두 지난 학기면 마지막 학기를 연다
    expect(await screen.findByText("합성 인공지능")).toBeTruthy();
  });

  it("종류마다 모아 수와 학점, 예정 포인트를 적고, 이력에서 확인한 결과는 고칠 수 없게 적는다", async () => {
    open("/progress?term=2027-1");
    expect(await screen.findByRole("heading", { level: 3, name: "교과목 4과목 11학점 · 신청 2 · 이수 1" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "비교과 2개 · 예정 200pt" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "학사제도 1개" })).toBeTruthy();
    expect(group(/^교외 활동/).getAllByRole("listitem").map((item) => item.querySelector(".row-text")!.textContent)).toEqual(["합성 자격증"]);
    expect((await line("합성 웹개발")).getByText("전공필수 · 3학점")).toBeTruthy();
    expect((await line("합성 네트워크")).getByText("이수구분 미확인 · 3학점")).toBeTruthy();
    expect((await line("합성 캠프")).getByText("예정 120pt")).toBeTruthy();
    expect(await pressed("합성 웹개발")).toEqual(["계획"]);
    expect(await pressed("합성 네트워크")).toEqual(["신청"]);
    expect((await line("합성 웹개발")).getAllByRole("button").map((button) => button.textContent)).toEqual(["계획", "신청", "이수", "실패", "취소"]);
    expect((await line("합성 캠프")).getAllByRole("button").map((button) => button.textContent)).toEqual(["계획", "신청", "마침"]);
    for (const [title, tag, fact] of [["합성 통계", "이수", "필수교양 · 2학점 · 내 이력에서 확인"], ["합성 데이터", "수강 중", "전공필수 · 3학점 · 내 이력에서 확인"]] as const) {
      expect((await line(title)).getByText(tag, { selector: ".tag" })).toBeTruthy();
      expect((await line(title)).getByText(fact)).toBeTruthy();
      expect((await line(title)).queryByRole("button")).toBeNull();
    }
    expect(screen.getByText(/^수강신청에 실패했거나 취소한 과목을 표시하면/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /대안 보기/ })).toBeNull();
  });

  it("실패하거나 취소한 과목은 학점에서 빼고, 저장되면 대안을 볼 수 있는 로드맵으로 이어 준다", async () => {
    const held = deferred<Response>();
    const { router, count: calls } = open("/progress?term=2027-1", { save: () => held.promise });
    await press("합성 웹개발", "실패");
    expect(await pressed("합성 웹개발")).toEqual(["실패"]);
    expect(screen.getByRole("heading", { level: 3, name: "교과목 3과목 8학점 · 신청 2 · 이수 1 · 실패 1" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /대안 보기/ })).toBeNull(); // 서버가 알기 전에는 대안도 없다
    await waitFor(() => expect(calls("GET", "/graduation")).toBe(1));
    held.resolve(json(200, null));
    const link = await screen.findByRole("link", { name: "합성 웹개발 대안 보기" });
    expect(link.closest("small")!.textContent).toBe("계획한 학점에서 뺐어요. 대안 보기");
    await waitFor(() => expect(calls("GET", "/graduation")).toBe(2)); // 학점이 달라져 '내 계획'도 새로 읽는다
    await press("합성 네트워크", "이수");
    await press("합성 캠프", "마침");
    await screen.findByText("저장했습니다.");
    expect(calls("GET", "/graduation")).toBe(2); // 나머지 표시는 학점을 바꾸지 않는다
    await press("합성 네트워크", "취소");
    expect(await screen.findByRole("heading", { level: 3, name: "교과목 2과목 5학점 · 신청 1 · 이수 1 · 실패 1 · 취소 1" })).toBeTruthy();
    await waitFor(() => expect(calls("GET", "/graduation")).toBe(3));
    await press("합성 웹개발", "계획");
    await waitFor(() => expect(screen.queryByRole("link", { name: "합성 웹개발 대안 보기" })).toBeNull());
    await waitFor(() => expect(calls("GET", "/graduation")).toBe(4));
    await press("합성 네트워크", "계획");
    await waitFor(() => expect(calls("GET", "/graduation")).toBe(5)); // 처음처럼 하나도 빠지지 않았을 때로 돌아와도 새로 읽는다
    await press("합성 네트워크", "취소");
    fireEvent.click(await screen.findByRole("link", { name: "합성 네트워크 대안 보기" }));
    await waitFor(() => expect([router.state.location.pathname, router.state.location.state]).toEqual(["/roadmap", { problems: true }]));
  });

  it("고르는 대로 하나씩 저장하고, 머리의 수는 저장된 것만 센다", async () => {
    const held = deferred<Response>();
    const { sent } = open("/progress?term=2027-1", { save: (request) => ((request.body as { key: string }).key === "web" ? held.promise : json(200, null)) });
    await line("합성 웹개발");
    expect(screen.queryByText("저장했습니다.")).toBeNull();
    await press("합성 웹개발", "이수");
    expect(await pressed("합성 웹개발")).toEqual(["이수"]); // 답을 기다리지 않고 보인다
    expect(screen.getByText("저장하는 중…")).toBeTruthy();
    expect(screen.getByText("계획한 10개 가운데 1개를 마쳤어요")).toBeTruthy();
    await press("합성 웹개발", "이수"); // 같은 것을 또 누르면 보내지 않는다
    await press("합성 캠프", "신청");
    await press("합성 캠프", "마침");
    expect(sent()).toEqual([{ studentId: "ACC-TEST", key: "web", state: "done" }]);
    held.resolve(json(200, null));
    expect(await screen.findByText("저장했습니다.")).toBeTruthy();
    expect(sent().slice(1)).toEqual([{ studentId: "ACC-TEST", key: "camp", state: "done" }]); // 보내는 사이 바꾼 것은 마지막 것만 보낸다
    expect(screen.getByText("계획한 10개 가운데 3개를 마쳤어요")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "비교과 2개 · 예정 200pt · 마침 1" })).toBeTruthy();
    expect(screen.getByTestId("term-rate").textContent).toBe("2027년 1학기에 계획한 8개 가운데 3개를 마쳤습니다(37%).");
  });

  it("저장하지 못하면 고른 것을 남겨 두고 다시 저장하게 하며, 그대로 나가려 하면 묻는다", async () => {
    let down = true;
    const { sent, router } = open("/progress?term=2027-1", { save: () => (down ? apiError(503, "DOWN", "합성 오류") : json(200, null)) });
    await press("합성 웹개발", "신청");
    const notice = within(await screen.findByRole("alert"));
    expect(notice.getByText("표시를 저장하지 못했습니다")).toBeTruthy();
    expect(screen.queryByText("저장하는 중…")).toBeNull();
    expect(await pressed("합성 웹개발")).toEqual(["신청"]);
    fireEvent.click(screen.getByRole("link", { name: "이번 주 할 일" }));
    fireEvent.click(await screen.findByRole("button", { name: "여기 남기" }));
    down = false;
    fireEvent.click(notice.getByRole("button", { name: "다시 저장" }));
    expect(await screen.findByText("저장했습니다.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent()).toHaveLength(2);
    fireEvent.click(screen.getByRole("link", { name: "이번 주 할 일" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
  });

  it.each(["PLAN_ITEM_NOT_FOUND", "RESULT_RECORDED"])("저장할 수 없는 항목(%s)의 표시는 버리고 나머지를 저장한 뒤, 새로 불러오게 한다", async (code) => {
    const held = deferred<Response>();
    const { sent, count: calls } = open("/progress?term=2027-1", { save: (request) => ((request.body as { key: string }).key === "web" ? held.promise : json(200, null)) });
    await press("합성 웹개발", "신청");
    await press("합성 캠프", "신청");
    held.resolve(apiError(409, code, "합성 거절"));
    await waitFor(() => expect(sent().map(({ key }) => key)).toEqual(["web", "camp"]));
    const notice = within(await screen.findByRole("alert"));
    expect(notice.getByText("합성 거절")).toBeTruthy();
    await waitFor(async () => expect(await pressed("합성 웹개발")).toEqual(["계획"]));
    expect(await pressed("합성 캠프")).toEqual(["신청"]);
    fireEvent.click(notice.getByRole("button", { name: "새로 불러오기" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await waitFor(() => expect(calls("GET", "/progress")).toBe(2));
    expect(await pressed("합성 캠프")).toEqual(["신청"]);
  });

  it("저장할 수 없어 버린 표시만 있으면 나갈 때 묻지 않는다", async () => {
    const { router } = open("/progress?term=2027-1", { save: () => apiError(409, "RESULT_RECORDED", "합성 거절") });
    await press("합성 웹개발", "신청");
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("link", { name: "이번 주 할 일" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
  });

  it("아직 하나도 마치지 않았을 때와 모두 마쳤을 때의 머리", async () => {
    open(undefined, { value: progress({ terms: [TERMS[2]!] }) });
    expect(await screen.findByText("계획한 1개를 하나씩 해 나가요")).toBeTruthy();
    await press("합성 인공지능", "이수");
    expect(await screen.findByText("계획한 1개를 모두 마쳤어요")).toBeTruthy();
  });

  it("과목이 없거나 모두 결과가 나온 학기에는 수강신청 안내를 적지 않는다", async () => {
    open(undefined, { value: progress({ terms: [{ term: "2027-1", rows: [row("data", "합성 통계", { state: "failed", recorded: true }), activity("camp", "program", "합성 캠프")] }] }) });
    expect((await line("합성 통계")).getByText("미이수", { selector: ".tag" })).toBeTruthy();
    expect((await line("합성 통계")).getByRole("link", { name: "합성 통계 대안 보기" })).toBeTruthy();
    expect(screen.queryByText(/^수강신청에 실패했거나 취소한 과목을 표시하면/)).toBeNull();
    expect((await line("합성 캠프")).getAllByRole("button")).toHaveLength(3);
  });

  it("계획이 없으면 로드맵으로 안내한다", async () => {
    open(undefined, { value: progress({ plan: null, terms: [] }) });
    expect((await screen.findByText(/^아직 계획한 과목이나 활동이 없습니다/)).querySelector("a")!.getAttribute("href")).toBe("/roadmap");
    expect(screen.getByRole("heading", { level: 1, name: "로드맵 현황" }).className).toBe("headline");
    expect((await rates())[0]).toBe("총학점 13% 18 / 130학점"); // 계획이 없으면 로드맵의 진행은 적지 않는다
  });

  it("계획이 여러 개면 대표 계획 기준이라고 알린다", async () => {
    const plan = (roadmapId: string, name: string) => ({ roadmapId, name, studentId: member.studentId, version: 1, items: [], activities: [], checks: { issues: [] } });
    open(undefined, { more: { "GET /roadmaps": () => json(200, [plan("R1", "1안"), plan("R2", "2안")]) } });
    await waitFor(() => expect(screen.getByTestId("term-rate").textContent).toMatch(/ 대표 계획 '1안' 기준입니다\.$/));
  });

  it("불러오지 못하면 다시 불러오게 한다", async () => {
    const { routes } = open(undefined, { more: { "GET /progress": () => apiError(503, "DOWN", "합성 오류") } });
    const notice = within(await screen.findByRole("alert"));
    expect(notice.getByText("로드맵 현황을 불러오지 못했습니다")).toBeTruthy();
    routes["GET /progress"] = () => json(200, progress());
    fireEvent.click(notice.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("계획한 10개 가운데 1개를 마쳤어요")).toBeTruthy();
  });

  it("다른 학생의 현황이 오면 보여 주지 않는다", async () => {
    open(undefined, { value: progress({ studentId: "ACC-OTHER" }) });
    await screen.findByRole("heading", { level: 1, name: "로드맵 현황" });
    await waitFor(() => expect(screen.queryByText("로드맵 현황을 불러오는 중…")).toBeNull());
    expect(screen.queryByText("합성 지난과목")).toBeNull();
  });
});

describe("한눈에 보기", () => {
  const cell = (row: string, column: number) => {
    const found = within(screen.getByTestId("years")).getByRole("rowheader", { name: row }).closest("tr")!;
    return [...found.querySelector(`[data-column="${column}"] > div`)!.children].map((part) => part.textContent);
  };

  it("학년마다 이수, 수강 중, 계획을 따로 적고 지금 학년을 표시한다", async () => {
    open();
    await screen.findByTestId("years");
    expect(screen.getAllByRole("columnheader").map((head) => head.textContent!.trim())).toEqual(["항목", "1학년 지금", "2학년", "3학년", "4학년"]);
    expect([cell("교과목", 1), cell("교과목", 2), cell("교과목", 3)]).toEqual([["이수 15학점", "수강 중 3학점"], ["계획 12학점"], ["없음"]]);
    expect([cell("비교과", 1), cell("비교과", 2)]).toEqual([["받은 250pt", "참여 2개"], ["예정 200pt"]]);
    expect([cell("학사제도", 1), cell("학사제도", 2)]).toEqual([["없음"], ["합성 과정 (신청)"]]);
    expect([cell("교외 활동", 1), cell("교외 활동", 2)]).toEqual([["합성 동아리"], ["합성 자격증 (계획)"]]);
  });

  it("학교의 비교과 기록을 불러오지 않았으면 받은 포인트를 적지 않는다", async () => {
    open(undefined, { value: progress({ pointsChecked: false }) });
    await screen.findByTestId("years");
    expect(cell("비교과", 1)).toEqual(["참여 2개"]);
  });

  it("졸업 후 계획을 한 줄씩 적고, 없으면 적을 곳을 알려 준다", async () => {
    open(undefined, { value: progress({ after: [{ term: "G1", title: "합성 회사\n입사" }, { term: "G3", title: "합성 대학원" }] }) });
    expect((await screen.findByTestId("after")).textContent).toBe("졸업 1년 차합성 회사 입사졸업 3년 차합성 대학원");
    cleanup();
    open();
    expect((await screen.findByText(/^아직 적은 계획이 없습니다/)).querySelector("a")!.getAttribute("href")).toBe("/roadmap");
    expect(screen.queryByTestId("after")).toBeNull();
  });

  it("지금 학년을 모르면 나누지 않는다", async () => {
    open(undefined, { value: progress({ years: [] }) });
    expect(await screen.findByText("지금 학년을 알 수 없어 학년마다 나누지 못했습니다.")).toBeTruthy();
    expect(screen.queryByTestId("years")).toBeNull();
  });
});
