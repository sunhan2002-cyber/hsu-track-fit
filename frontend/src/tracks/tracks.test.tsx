import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import type { Counsel } from "../consultation/consultationApi";
import type { Student } from "../session/sessionApi";
import { apiError, createFakeServer, doubleClick, json, type Handler } from "../test/fakeServer";
import type { Check, Combo, Directory, Found, Side, Suggestion } from "./tracksApi";

/* 트랙 조합을 찾고, 비교하고, 내 트랙으로 바꾸는 화면. 학생, 트랙, 학점은 모두 합성이다. */
afterEach(cleanup);

const NAMES: Record<string, string> = { X001: "합성 가트랙", X002: "합성 나트랙", X003: "합성 다학과", X004: "합성 라트랙" };
const track = (code: string) => ({ code, name: NAMES[code]! });
const member: Student = {
  studentId: "ACC-TEST", cohortYear: 2024, collegeId: "합성대학", trackIds: ["X001", "X002"], trackNames: ["합성 가트랙", "합성 나트랙"], goal: null, isSynthetic: false, programPath: "regular_dual",
};
const condition: Check = { id: "QUOTA", level: "condition", trackCode: "X003", message: "합성 다학과는 성적순으로 선발합니다.", sourceTitle: "합성 안내", sourceUrl: "https://example.ac.kr/select" };

const notice: Counsel["notices"][number] = { title: "합성 트랙 상담", organizer: "합성 센터", url: "https://example.ac.kr/program/1", status: "open", opensAt: "2027-01-02T09:00:00+09:00", closesAt: "2027-01-08T18:00:00+09:00" };
const counsel: Counsel = {
  checkedOn: "2027-01-02", title: "합성 팀상담", message: "1학년이 상담받는 제도입니다.", sourceTitle: "합성 제도 안내", sourceUrl: "https://example.ac.kr/guide", office: "합성 상담센터", officeUrl: "https://example.ac.kr/office",
  phone: "00-000-0000", place: "합성관 1호", listUrl: "https://example.ac.kr/programs", listedOn: "2027-01-01", notices: [notice],
};

const side = (code: string, completed: number): Side => ({
  ...track(code), college: "합성대학", jobs: ["합성 직무 1", "합성 직무 2", "합성 직무 3", "합성 직무 4", `${NAMES[code]} 직무 5`], skills: ["합성 역량"], certificates: [],
  curriculum: code === "X003" ? "none" : "table", introUrl: "https://example.ac.kr/intro", curriculumUrl: null, certificationUrl: "https://example.ac.kr/cert",
  minimum: 39, completed, planned: 3, remaining: 39 - completed,
  areas: [{ area: "required", label: "전공필수", minimum: 15, completed, planned: 3 }],
  required: [{ code: `${code}01`, title: `${NAMES[code]} 필수`, state: "completed" }, { code: `${code}02`, title: `${NAMES[code]} 남은 필수`, state: "none" }],
});
/** 서버처럼 지금 조합(held)을 기준으로 차이를 적는다. */
const comparisonOf = (combo: string, held: readonly string[]): Combo => {
  const [first, second] = combo.split("-") as [string, string];
  const isCurrent = combo === held.join("-");
  return {
    combo, isCurrent, status: second === "X003" ? "conditional" : "open", kind: second === "X003" ? "fusion" : "same_college", checks: second === "X003" ? [condition] : [],
    tracks: [side(first, 9), side(second, isCurrent ? 6 : 0)], sharedJobs: second === "X004" ? ["합성 함께 직무"] : [],
    overlap: [{ code: "X00109", title: "합성 공통 과목", credits: 3, state: "planned" }],
    lost: isCurrent ? [] : [{ code: "X00205", title: "합성 빠지는 과목", credits: 3, status: "completed" }], gained: [],
    remaining: isCurrent ? 63 : 69, remainingChange: held.length ? (isCurrent ? 0 : 6) : null, afterPlan: isCurrent ? 57 : 63,
  };
};
const suggestion = (second: string, extra: Partial<Suggestion> = {}): Suggestion => ({
  combo: `X001-${second}`, primary: track("X001"), secondary: track(second), status: second === "X003" ? "conditional" : "open", kind: "fusion", checks: second === "X003" ? [condition] : [],
  aiReason: null, reasons: [{ label: "진로", text: `${NAMES[second]} 기획자` }], completed: 9, remaining: 69, ...extra,
});

function open(path = "/tracks", { student = member, find, save, notices = counsel.notices }: { student?: Student; find?: (body: Record<string, unknown>) => Response; save?: Handler; notices?: Counsel["notices"] } = {}) {
  let me = student;
  const held = () => (me.trackIds ?? []).filter((code) => NAMES[code]);
  const routes: Record<string, Handler> = {
    "GET /demo/sessions/current": () => json(200, { student: me, scopeId: "member" }),
    "GET /students/me": () => json(200, me),
    "GET /school-records": () => json(200, { studentId: me.studentId, status: "not_imported" }),
    "GET /history": () => json(200, { studentId: me.studentId, version: 1, goal: null, interests: [], courses: [], activities: [] }),
    "GET /roadmaps": () => json(200, []),
    "GET /eclass": () => json(200, { studentId: me.studentId, status: "not_connected" }),
    "GET /tracks": () => json(200, {
      studentId: me.studentId, checkedOn: "2027-01-01", held: held().map(track), homeUnit: held().length ? "합성학부" : null, college: "합성대학", canChange: !me.isSynthetic,
      notes: [{ message: "합성 안내 문장입니다.", sourceTitle: "합성 공고", sourceUrl: "https://example.ac.kr/notice" }],
      tracks: Object.keys(NAMES).map((code) => ({ ...track(code), college: code === "X003" ? "합성 다대학" : "합성대학" })),
      counsel: { ...counsel, notices },
    } satisfies Directory),
    "POST /tracks/recommendations": (request) => (find ?? (() => json(200, {
      studentId: me.studentId, mode: "rules", notice: null, remainingToday: 5, summary: "적은 내용의 낱말이 있는 조합을 골랐습니다.", current: suggestion("X002"), picks: [suggestion("X003"), suggestion("X004")],
    } satisfies Found)))(request.body as Record<string, unknown>),
    "PUT /students/me/tracks": save ?? ((request) => {
      const { primaryTrackCode: first, secondaryTrackCode: second } = request.body as { primaryTrackCode: string; secondaryTrackCode: string };
      me = { ...me, trackIds: [first, second], trackNames: [NAMES[first], NAMES[second]], programPath: "regular_dual" };
      return json(200, me);
    }),
  };
  // 비교 주소는 조합에 따라 달라지므로 물어본 그대로 답한다.
  const server = createFakeServer(new Proxy(routes, {
    get: (known, key: string) => known[key] ?? (key.startsWith("GET /tracks/comparison?") ? () => json(200, {
      studentId: me.studentId, basis: { historyVersion: 1, roadmapVersion: null, cohortYear: null, courses: 5, uncheckedCredits: 3 },
      combos: new URLSearchParams(key.split("?")[1]).getAll("combo").map((combo) => comparisonOf(combo, held())),
    }) : undefined),
  }));
  const router = createMemoryRouter(buildRoutes({ api: server.api, labEnabled: false }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return { ...server, router, body: (method: string, at: string) => server.calls.filter((call) => call.method === method && call.path === at).at(-1)?.body };
}
const table = () => screen.findByTestId("combo-table");
const columns = async () => within(await table()).getAllByRole("columnheader").slice(1).map((cell) => cell.textContent);
const cell = async (row: string, combo: string) => (await table()).querySelector(`tr:has(th[scope="row"]):nth-child(${(await rows()).indexOf(row) + 1}) td[data-column="${combo}"]`)!.textContent;
const rows = async () => within(await table()).getAllByRole("rowheader").map((head) => head.textContent);
const write = async (text: string) => fireEvent.change(await screen.findByLabelText("관심 분야나 하고 싶은 일"), { target: { value: text } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const SEARCH = "/tracks/recommendations";

it("로드맵 메뉴의 탭에서 열리고, 지금 조합부터 비교표에 보인다", async () => {
  open("/tracks");
  expect(await screen.findByText("지금 조합은 합성 가트랙과 합성 나트랙이에요")).toBeTruthy();
  expect(within(screen.getByRole("navigation", { name: "로드맵 안의 화면" })).getByRole("link", { name: "트랙 조합" }).getAttribute("aria-current")).toBe("page");
  expect(await columns()).toEqual(["제1트랙 합성 가트랙제2트랙 합성 나트랙지금 조합"]);
  expect(await rows()).toEqual(["남은 전공 학점", "선택 조건", "필수 과목", "두 트랙에 모두 있는 과목"]); // 견줄 조합이 없으면 달라지는 과목 줄이 없다
  expect(await cell("남은 전공 학점", "X001-X002")).toContain("63학점계획까지 마치면 57학점");
  expect(screen.getByText("합성 안내 문장입니다.")).toBeTruthy();
  expect(screen.getByText(/인정 여부를 확인하지 않은 전공 3학점도 들은 과목으로 셌습니다\. 입학 연도가 비어 있어/)).toBeTruthy();
});

it("정해 둔 트랙과 적은 말만 보내 조합을 찾고, 이유와 조건을 보여 준다", async () => {
  const server = open();
  await write("  서비스 기획  ");
  press("AI 없이 바로 찾기");
  const result = await screen.findByTestId("combo-result");
  expect(server.body("POST", SEARCH)).toEqual({ studentId: "ACC-TEST", text: "서비스 기획", primaryTrackCode: "X001", secondaryTrackCode: null, useAi: false });
  expect(within(result).getByTestId("combo-current").textContent).toContain("지금 조합에도 적은 내용이 있어요");
  const first = within(result).getByRole("heading", { name: "합성 가트랙 + 합성 다학과" }).closest("article")!;
  expect(first.textContent).toContain("전공융합 유형 · 들은 과목에서 전공 9학점 · 전공 기준까지 69학점");
  expect(first.textContent).toContain("진로 합성 다학과 기획자");
  expect(within(first).getByText("선택하기 전에 확인할 조건 1개")).toBeTruthy();
  expect(within(first).getByRole("link", { name: "합성 안내" }).getAttribute("href")).toBe("https://example.ac.kr/select");
  expect(result.textContent).toContain("AI 없이 규칙으로 고른 결과입니다.");
});

it("담은 조합을 지금 조합 옆에 놓고, 주소에 남겨 새로고침해도 그대로 둔다", async () => {
  const { router } = open();
  await write("기획");
  press("AI 없이 바로 찾기");
  await screen.findByTestId("combo-result");
  press("합성 가트랙 + 합성 다학과 비교에 담기");
  await waitFor(async () => expect(await columns()).toHaveLength(2));
  expect(router.state.location.search).toBe("?combo=X001-X003");
  expect(await cell("남은 전공 학점", "X001-X003")).toContain("지금 조합보다 6학점 많음");
  expect(await cell("전공에서 빠지는 과목", "X001-X003")).toBe("1과목 · 3학점합성 빠지는 과목 들음");
  expect(await cell("선택 조건", "X001-X003")).toContain("확인할 조건 있음전공융합 유형합성 다학과는 성적순으로 선발합니다.");
  press("합성 가트랙 + 합성 라트랙 비교에 담기");
  await waitFor(async () => expect(await rows()).toContain("함께 준비하는 진로"));
  expect(screen.getByText(/한 번에 3개까지 비교합니다/)).toBeTruthy();
  press("합성 가트랙 + 합성 다학과 비교에서 빼기");
  await waitFor(() => expect(router.state.location.search).toBe("?combo=X001-X004"));
});

it("주소에 모르는 트랙이나 지금 조합이 적혀 있으면 빼고 비교한다", async () => {
  open("/tracks?combo=X001-X002&combo=X001-Z999&combo=X001-X001&combo=X001-X004");
  await waitFor(async () => expect(await columns()).toEqual(["제1트랙 합성 가트랙제2트랙 합성 나트랙지금 조합", "제1트랙 합성 가트랙제2트랙 합성 라트랙"]));
});

it("직접 고른 조합을 담고, 겹치거나 넘치면 까닭을 알린다", async () => {
  open("/tracks?combo=X001-X003");
  const form = within(await screen.findByRole("form", { name: "비교할 조합 직접 고르기" }));
  const choose = (code: string) => fireEvent.change(form.getByLabelText("제2트랙"), { target: { value: code } });
  const button = form.getByRole("button", { name: "비교에 담기" }) as HTMLButtonElement;
  expect((form.getByLabelText("제1트랙") as HTMLSelectElement).value).toBe("X001");
  choose("X001");
  expect(form.getByRole("status").textContent).toBe("제1트랙과 제2트랙은 서로 다른 트랙이어야 합니다.");
  choose("X002");
  expect(form.getByRole("status").textContent).toBe("이미 비교하고 있는 조합입니다.");
  expect(button.disabled).toBe(true);
  choose("X004");
  fireEvent.click(button);
  await waitFor(async () => expect(await columns()).toHaveLength(3));
  fireEvent.change(form.getByLabelText("제1트랙"), { target: { value: "X004" } });
  choose("X003");
  expect(form.getByRole("status").textContent).toContain("한 번에 3개까지 비교합니다");
});

it("트랙마다 배우는 내용은 여러 조합에 들어 있어도 한 번만 보여 준다", async () => {
  open("/tracks?combo=X001-X003");
  const section = (await screen.findByRole("heading", { name: "트랙마다 무엇을 배우나요?" })).closest("section")!;
  await waitFor(() => expect([...section.querySelectorAll("h4")].map((name) => name.textContent)).toEqual(["합성 가트랙", "합성 나트랙", "합성 다학과"]));
  const card = within(section.querySelector<HTMLElement>('[data-track="X003"]')!);
  expect(card.getByText("1개 더 보기").closest("details")!.textContent).toContain("합성 다학과 직무 5");
  expect(card.getByText("2과목 중 1과목 들음").closest("details")!.textContent).toContain("합성 다학과 남은 필수 아직");
  expect(card.getByText(/학교 누리집에 과목 표가 없어/)).toBeTruthy();
  expect(card.getByText("공개된 자료 없음")).toBeTruthy(); // 자격증
  expect(card.getAllByRole("link").map((link) => link.textContent)).toEqual(["소개", "졸업인증"]); // 주소가 없는 교육과정은 적지 않는다
});

it("확인한 뒤에만 내 트랙으로 바꾸고, 바꾸기 전 조합을 비교에 남긴다", async () => {
  const server = open("/tracks?combo=X001-X003");
  await waitFor(async () => expect(await columns()).toHaveLength(2));
  press("내 트랙으로 쓰기");
  const box = screen.getByRole("group", { name: "내 트랙 바꾸기 확인" });
  expect(document.activeElement).toBe(box);
  expect(box.textContent).toContain("학교에 트랙을 신청하거나 바꾸는 것이 아닙니다");
  expect(box.textContent).toContain("바꾸기 전 트랙의 과목으로 계속 계산합니다");
  expect(server.count("PUT", "/students/me/tracks")).toBe(0);
  doubleClick(within(box).getByRole("button", { name: "이 조합으로 바꾸기" }));
  expect(await screen.findByText("지금 조합은 합성 가트랙과 합성 다학과예요")).toBeTruthy();
  expect(server.count("PUT", "/students/me/tracks")).toBe(1);
  expect(server.body("PUT", "/students/me/tracks")).toEqual({ studentId: "ACC-TEST", primaryTrackCode: "X001", secondaryTrackCode: "X003" });
  expect(screen.getByText(/합성 가트랙 \+ 합성 다학과 조합으로 바꿨습니다/).textContent).toContain("학교의 트랙 신청은 따로 해야 합니다");
  await waitFor(async () => expect(await columns()).toEqual(["제1트랙 합성 가트랙제2트랙 합성 다학과지금 조합", "제1트랙 합성 가트랙제2트랙 합성 나트랙"]));
  await waitFor(() => expect(server.count("GET", "/graduation")).toBe(2)); // '내 계획'의 졸업 점검도 새 트랙으로 다시 읽는다
});

it("바꾸지 못하면 까닭을 알리고 확인 상자를 그대로 둔다", async () => {
  open("/tracks?combo=X001-X003", { save: () => apiError(400, "TRACK_PAIR_BLOCKED", "함께 고를 수 없는 조합입니다.") });
  await waitFor(async () => expect(await columns()).toHaveLength(2));
  press("내 트랙으로 쓰기");
  press("이 조합으로 바꾸기");
  expect(await screen.findByText("함께 고를 수 없는 조합입니다.")).toBeTruthy();
  press("취소");
  expect(screen.queryByRole("group", { name: "내 트랙 바꾸기 확인" })).toBeNull();
  expect(screen.getByText("지금 조합은 합성 가트랙과 합성 나트랙이에요")).toBeTruthy();
});

it("가상 학생에게는 바꾸는 단추를 보이지 않는다", async () => {
  open("/tracks?combo=X001-X003", { student: { ...member, isSynthetic: true } });
  await waitFor(async () => expect(await columns()).toHaveLength(2));
  expect(screen.queryByRole("button", { name: "내 트랙으로 쓰기" })).toBeNull();
});

it("AI에게 물으면 고른 이유를 보여 주고, 못 쓰면 규칙으로 고른 결과라고 알린다", async () => {
  const answers: Partial<Found>[] = [
    { mode: "ai", current: null, picks: [suggestion("X004", { aiReason: "두 트랙을 함께 배우면 기획에 도움이 됩니다." })] },
    { mode: "rules", notice: "오늘 AI를 쓸 수 있는 횟수를 모두 썼습니다. 대신 AI 없이 고른 결과입니다.", current: null, picks: [] },
  ];
  const server = open("/tracks", { find: () => json(200, { studentId: "ACC-TEST", notice: null, remainingToday: 4, summary: "합성 요약입니다.", ...answers.shift() }) });
  await write("기");
  expect((screen.getByRole("button", { name: "AI에게 물어보기" }) as HTMLButtonElement).disabled).toBe(true); // 물을 말이 없으면 AI를 쓰지 않는다
  await write("기획");
  press("AI에게 물어보기");
  expect(await screen.findByText("두 트랙을 함께 배우면 기획에 도움이 됩니다.")).toBeTruthy();
  expect(server.body("POST", SEARCH)).toMatchObject({ text: "기획", useAi: true });
  expect(screen.getByTestId("combo-result").textContent).toContain("오늘 AI를 4번 더 쓸 수 있습니다.");
  press("AI에게 물어보기");
  expect(await screen.findByText(/대신 AI 없이 고른 결과입니다/)).toBeTruthy();
});

it("찾지 못하면 오류를 보이고 같은 방식으로 다시 찾는다", async () => {
  let failed = false;
  const server = open("/tracks", { find: () => {
    if (failed) return json(200, { studentId: "ACC-TEST", mode: "rules", notice: null, remainingToday: 4, summary: "다시 찾았습니다.", current: null, picks: [] });
    failed = true;
    return apiError(500, "INTERNAL_ERROR", "서버 오류");
  } });
  await write("기획");
  press("AI 없이 바로 찾기");
  await screen.findByText("조합을 찾지 못했습니다");
  press("다시 찾기");
  expect(await screen.findByText("다시 찾았습니다.")).toBeTruthy();
  expect(server.body("POST", SEARCH)).toMatchObject({ useAi: false });
});

it("두 트랙을 모두 정해 두면 찾을 것이 없다고 알린다", async () => {
  open();
  const form = within(await screen.findByRole("form", { name: "트랙 조합 찾기" }));
  await write("기획");
  fireEvent.change(form.getByLabelText("제2트랙"), { target: { value: "X004" } });
  expect((form.getByRole("button", { name: "AI 없이 바로 찾기" }) as HTMLButtonElement).disabled).toBe(true);
  expect(form.getByText(/두 트랙을 모두 정했습니다/)).toBeTruthy();
});

it("트랙을 고르기 전이면 첫 화면에서 권하고, 처음 정할 때는 정한다고 적는다", async () => {
  const { router } = open("/", { student: { ...member, trackIds: [], trackNames: [], programPath: null } });
  fireEvent.click(await screen.findByRole("link", { name: /어떤 트랙 조합이 맞을까요/ }));
  expect(await screen.findByText("나에게 맞는 트랙을 찾아볼까요?")).toBeTruthy();
  const form = within(screen.getByRole("form", { name: "트랙 조합 찾기" }));
  expect((form.getByLabelText("제1트랙") as HTMLSelectElement).value).toBe("");
  expect(form.getByText(/제1트랙은 내 소속\(합성대학\) 안에서 찾습니다/)).toBeTruthy();
  expect(screen.getByText(/직접 고른 조합을 담으면/)).toBeTruthy();
  const compare = within(screen.getByRole("form", { name: "비교할 조합 직접 고르기" }));
  fireEvent.change(compare.getByLabelText("제1트랙"), { target: { value: "X001" } });
  fireEvent.change(compare.getByLabelText("제2트랙"), { target: { value: "X004" } });
  fireEvent.click(compare.getByRole("button", { name: "비교에 담기" }));
  await waitFor(() => expect(router.state.location.search).toBe("?combo=X001-X004"));
  expect(await rows()).not.toContain("전공에서 빠지는 과목"); // 견줄 지금 조합이 없다
  press("내 트랙으로 쓰기");
  expect(screen.getByRole("group", { name: "내 트랙 바꾸기 확인" }).textContent).not.toContain("바꾸기 전 트랙");
  press("이 조합으로 정하기");
  expect(await screen.findByText("지금 조합은 합성 가트랙과 합성 라트랙이에요")).toBeTruthy();
});

it("트랙 자료를 읽지 못하면 알리고 다시 시도한다", async () => {
  const server = open();
  server.routes["GET /tracks"] = () => apiError(500, "INTERNAL_ERROR", "서버 오류");
  await screen.findByText("트랙 자료를 불러오지 못했습니다");
  expect(screen.getByRole("button", { name: "다시 시도" })).toBeTruthy();
});

it("트랙 상담의 제도와 공고를 알리고, 아직 트랙을 고르지 않았으면 조합을 찾기 전에 권한다", async () => {
  const order = () => screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
  open();
  const section = await screen.findByTestId("counsel");
  expect(section.textContent).toContain("합성 팀상담은 1학년이 상담받는 제도입니다. 합성 제도 안내");
  expect(within(section).getByRole("listitem").textContent).toBe("합성 트랙 상담합성 센터 · 신청 2027-01-02 09:00부터 2027-01-08 18:00까지신청 받는 중");
  expect(within(section).getByRole("link", { name: "합성 트랙 상담" }).getAttribute("href")).toBe(notice.url);
  expect(section.textContent).toContain("문의 합성 상담센터 00-000-0000 · 합성관 1호");
  expect(within(section).getByRole("link", { name: "상담에 가져갈 자료 만들기" }).getAttribute("href")).toBe("/consultation");
  expect(order().indexOf("트랙을 바꾸기 전에 상담받기")).toBeGreaterThan(order().indexOf("관심 분야로 찾기"));
  cleanup();

  open("/tracks", { student: { ...member, trackIds: [], trackNames: [], programPath: null } });
  await screen.findByTestId("counsel");
  expect(order().indexOf("트랙을 정하기 전에 상담받기")).toBe(order().indexOf("관심 분야로 찾기") - 1);
});

it("받고 있는 상담 공고가 없으면 신청할 수 있는 것처럼 적지 않는다", async () => {
  open("/tracks", { notices: [{ ...notice, status: "closed", closesAt: "2026-12-10T23:59:00+09:00" }] });
  const section = await screen.findByTestId("counsel");
  expect(section.textContent).toContain("2027-01-01에 확인한 비교과 목록에는 지금 신청할 수 있는 트랙 상담 공고가 없습니다. 마지막 공고는 합성 트랙 상담이고 2026-12-10 23:59에 마감했습니다.");
  expect(within(section).queryByRole("listitem")).toBeNull();
  cleanup();

  open("/tracks", { notices: [{ ...notice, status: "unknown", opensAt: null, closesAt: null }] });
  expect(within(await screen.findByTestId("counsel")).getByRole("listitem").textContent).toBe("합성 트랙 상담합성 센터 · 신청 기간은 공고에서 확인하세요.기간 확인 필요");
});
