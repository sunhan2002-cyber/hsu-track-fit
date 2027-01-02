import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, type InitialEntry } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import type { Student } from "../session/sessionApi";
import { apiError, createFakeServer, json, type Handler } from "../test/fakeServer";
import type { Match, Questions, Result } from "./interestsApi";

/* 끌리는 일을 골라 이어지는 트랙을 보는 화면. 학생, 문항, 트랙, 진로는 모두 합성이다. */
afterEach(cleanup);

const me: Student = { studentId: "ACC-TEST", cohortYear: 2024, collegeId: "합성대학", trackIds: ["X001", "X002"], trackNames: ["합성 가트랙", "합성 나트랙"], goal: null, isSynthetic: false, programPath: "regular_dual" };
const questions: Questions = {
  studentId: me.studentId, minLiked: 3, checkedOn: "2027-01-01",
  items: ["가", "나", "다", "라", "마"].map((name) => ({ id: `item-${name}`, text: `합성 ${name} 일을 하기`, interest: `합성 ${name} 분야` })),
  official: { title: "합성 공식 검사", url: "https://example.go.kr/test", message: "정식 검사는 여기에서 합니다." },
};
const jobs = (count: number, name = "진로") => Array.from({ length: count }, (_, i) => `합성 ${name} ${i + 1}`);
const match = (code: string, extra: Partial<Match> = {}): Match => ({
  code, name: `합성 ${code} 트랙`, college: "합성대학", introUrl: `https://example.ac.kr/${code}`, interests: ["합성 가 분야", "합성 다 분야"], total: 9, liked: jobs(7), disliked: [], ...extra,
});
const found: Result = {
  studentId: me.studentId, held: [{ code: "X001", name: "합성 X001 트랙" }, { code: "X002", name: "합성 X002 트랙" }],
  tracks: [match("X003", { disliked: ["합성 싫은 진로"] }), match("X002", { total: 5, liked: jobs(5) }), match("X004", { introUrl: null }), ...["X005", "X006", "X007", "X008", "X009"].map((code) => match(code, { liked: jobs(1) }))],
  closed: ["합성 닫힌 학과", "합성 먼 학과"], unlisted: ["합성 자유전공"],
};
const counsel = { checkedOn: "2027-01-02", title: "합성 팀상담", message: "합성", sourceTitle: "합성", sourceUrl: "https://example.ac.kr", office: "합성", officeUrl: "https://example.ac.kr", phone: "0", place: "0", listUrl: "https://example.ac.kr", listedOn: null, notices: [] };

function open(at: InitialEntry = "/interests", { result = {}, held = found.held, ...routes }: { result?: Partial<Result>; held?: Result["held"] } & Record<string, unknown> = {}) {
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: me, scopeId: "member" }),
    "GET /students/me": () => json(200, me),
    "GET /school-records": () => json(200, { studentId: me.studentId, status: "not_imported" }),
    "GET /history": () => json(200, { studentId: me.studentId, version: 4, goal: "합성 목표", interests: ["먼저 적은 분야", "합성 다 분야"], courses: [], activities: [] }),
    "PATCH /history": ({ body }) => json(200, { ...(body as object), studentId: me.studentId, version: 5 }),
    "GET /roadmaps": () => json(200, []),
    "GET /eclass": () => json(200, { studentId: me.studentId, status: "not_connected" }),
    "GET /tracks": () => json(200, { studentId: me.studentId, checkedOn: "2027-01-01", held, homeUnit: null, college: "합성대학", canChange: true, notes: [], counsel, tracks: ["X001", "X002", "X003"].map((code) => ({ code, name: `합성 ${code} 트랙`, college: "합성대학" })) }),
    "GET /interest-test": () => json(200, questions),
    "POST /interest-test": () => json(200, { ...found, held, ...result }),
    ...(routes as Record<string, Handler>),
  });
  const router = createMemoryRouter(buildRoutes({ api: server.api, labEnabled: false }), { initialEntries: [at] });
  render(<RouterProvider router={router} />);
  return { router, sent: () => server.calls.filter((call) => call.path === "/interest-test" && call.method === "POST").map((call) => call.body), patched: () => server.calls.filter((call) => call.method === "PATCH").map((call) => call.body) };
}
const ready = () => screen.findByText("합성 가 일을 하기");
const choice = (name: string, label: string) => within(screen.getByRole("group", { name: `합성 ${name} 일을 하기` })).getByRole("button", { name: label });
const choose = (names: string, label = "끌려요") => [...names].forEach((name) => fireEvent.click(choice(name, label)));
/** 누른 답. 끌려요는 +, 별로예요는 -로 적는다. */
const chosen = () => ["가", "나", "다", "라", "마"].map((name) => (["끌려요", "별로예요"] as const).map((label, i) => (choice(name, label).getAttribute("aria-pressed") === "true" ? "+-"[i] + name : "")).join("")).join("");
const show = () => fireEvent.click(screen.getByRole("button", { name: "이어지는 트랙 보기" }));
const results = () => screen.findByRole("heading", { name: "많이 이어지는 트랙" });
const rowOf = (code: string) => screen.getByRole("heading", { name: new RegExp(`^합성 ${code} 트랙`) }).closest("article")!;

it("물어보기 메뉴의 탭에서 열리고, 끌리는 일을 세 개 골라야 트랙을 볼 수 있다", async () => {
  const { sent } = open();
  await ready();
  expect(screen.getByText("어떤 일이 끌리나요?")).toBeTruthy();
  expect(within(screen.getByRole("navigation", { name: "물어보기 안의 화면" })).getByRole("link", { name: "진로 검사" }).getAttribute("aria-current")).toBe("page");
  const button = () => screen.getByRole("button", { name: /더 고르기|트랙 보기/ }) as HTMLButtonElement;
  expect([button().textContent, button().disabled]).toEqual(["끌리는 일 3개 더 고르기", true]);
  expect(screen.queryByRole("button", { name: "모두 지우기" })).toBeNull();
  choose("라마", "별로예요"); // 별로인 일은 끌리는 일로 세지 않는다
  expect([button().textContent, button().disabled]).toEqual(["끌리는 일 3개 더 고르기", true]);
  expect(screen.getByText("끌리는 일부터 골라 보세요.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "모두 지우기" })).toBeTruthy();
  choose("가나");
  expect([button().textContent, button().disabled, chosen()]).toEqual(["끌리는 일 1개 더 고르기", true, "+가+나-라-마"]);
  choose("라"); // 답을 바꾼다
  expect([button().textContent, button().disabled, chosen()]).toEqual(["이어지는 트랙 보기", false, "+가+나+라-마"]);
  expect(screen.getByText("끌리는 일을 3개 골랐어요.")).toBeTruthy();
  choose("라"); // 같은 답을 다시 누르면 지운다
  expect([button().disabled, chosen()]).toEqual([true, "+가+나-마"]);
  fireEvent.click(screen.getByRole("button", { name: "모두 지우기" }));
  expect(chosen()).toBe("");
  expect(sent()).toEqual([]);
});

it("화면이 다시 그려지기 전에 잇달아 눌러도 빠지는 답이 없다", async () => {
  open();
  await ready();
  const buttons = [..."가다마"].map((name) => choice(name, "끌려요"));
  act(() => buttons.forEach((button) => button.click()));
  expect(chosen()).toBe("+가+다+마");
});

it("고른 답만 보내고, 이어지는 트랙을 진로 이름과 함께 보여 준다", async () => {
  const { sent } = open();
  await ready();
  choose("가다마");
  choose("나", "별로예요");
  show();
  expect(screen.getByText("이어지는 트랙을 찾고 있어요.")).toBeTruthy();
  await results();
  expect(screen.getAllByRole("article")).toHaveLength(8); // 여섯 개와, 접어 둔 두 개
  expect(sent()).toEqual([{ studentId: me.studentId, liked: ["item-가", "item-다", "item-마"], disliked: ["item-나"] }]);
  expect(screen.getByText("끌리는 일과 이어지는 트랙이에요")).toBeTruthy();
  expect(screen.getByRole("region", { name: "내 답" }).textContent).toContain("합성 가 분야, 합성 다 분야, 합성 마 분야");
  expect(document.activeElement).toBe(document.getElementById("main")); // 결과를 맨 위부터 읽는다
  const first = rowOf("X003");
  expect(first.textContent).toContain("합성대학 · 진로·역량 9개를 견주어 7개가 이어졌어요");
  expect(first.textContent).toContain("끌리는 일 합성 가 분야, 합성 다 분야");
  expect(first.textContent).toContain("이어지는 진로 합성 진로 1, 합성 진로 2, 합성 진로 3, 합성 진로 4, 합성 진로 5 외 2개");
  expect(first.textContent).toContain("별로인 일과 이어지는 진로 합성 싫은 진로");
  expect(within(first).getByRole("link", { name: "합성 X003 트랙 학교 안내 (새 탭)" }).getAttribute("href")).toBe("https://example.ac.kr/X003");
  expect(within(first).getByRole("link", { name: "합성 X003 트랙 지금 조합과 비교" }).getAttribute("href")).toBe("/tracks?combo=X001-X003");
  const mine = rowOf("X002");
  expect(mine.textContent).toMatch(/내 트랙.*5개를 견주어 모두 이어졌어요.*합성 진로 5학교 안내$/); // 다섯 개까지는 모두 적고, 비교 단추가 없다
  expect(rowOf("X004").textContent).not.toMatch(/학교 안내|별로인 일/);
  const more = screen.getByText("이어지는 트랙 2개 더 보기").closest("details")!;
  expect(within(more).getAllByRole("heading").map((head) => head.textContent)).toEqual(["합성 X008 트랙 ", "합성 X009 트랙 "]);
  expect(screen.getByText(/어떤 조합으로도 고를 수 없는 2개\(합성 닫힌 학과, 합성 먼 학과\)는 뺐습니다\. 합성 자유전공은 학교 안내에 진로가 적혀 있지 않아/)).toBeTruthy();
  expect(screen.getByText(/2027-01-01 확인.*표준화된 심리검사가 아니고/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "합성 공식 검사" }).getAttribute("href")).toBe("https://example.go.kr/test");
});

it("새로고침해도 결과가 남고, 뒤로 가거나 답 고치기를 누르면 고른 답에서 이어 간다", async () => {
  const { router } = open();
  await ready();
  choose("가다마");
  show();
  await results();
  const at = router.state.location;
  await act(() => router.navigate(-1));
  expect(chosen()).toBe("+가+다+마");
  cleanup();
  const again = open(at); // 같은 방문 기록으로 다시 연 화면
  await results();
  fireEvent.click(screen.getByRole("button", { name: "답 고치기" }));
  expect(chosen()).toBe("+가+다+마");
  choose("마", "별로예요");
  choose("나");
  show();
  await results();
  expect(again.sent().at(-1)).toMatchObject({ liked: ["item-가", "item-다", "item-나"], disliked: ["item-마"] });
  await act(() => again.router.navigate(-3)); // 처음 본 결과로 돌아가면 그때의 답으로 다시 찾는다
  await waitFor(() => expect(again.sent().at(-1)).toMatchObject({ liked: ["item-가", "item-다", "item-마"], disliked: [] }));
});

it("다른 학생이 고른 답과 없어진 문항은 쓰지 않는다", async () => {
  const state = (studentId: string, ids: string) => ({ studentId, done: true, answers: Object.fromEntries([...ids].map((name) => [`item-${name}`, "liked"])) });
  open({ pathname: "/interests", state: state("ACC-OTHER", "가나다") });
  await ready();
  expect(chosen()).toBe("");
  cleanup();
  const { sent } = open({ pathname: "/interests", state: state(me.studentId, "가나다옛") });
  await results();
  expect(sent()).toMatchObject([{ liked: ["item-가", "item-나", "item-다"] }]);
  cleanup();
  open({ pathname: "/interests", state: state(me.studentId, "가나옛") }); // 남은 답이 모자라면 문항부터 보인다
  await ready();
  expect(chosen()).toBe("+가+나");
});

it("관심 분야는 내 이력의 칸에 더해 두기만 하고, 학생이 확인해야 저장한다", async () => {
  const { router, patched } = open();
  await ready();
  choose("가다마");
  show();
  fireEvent.click(await screen.findByRole("link", { name: "내 관심 분야에 넣기" }));
  const field = (await screen.findByLabelText("관심 분야 (쉼표로 구분)")) as HTMLInputElement;
  expect(field.value).toBe("먼저 적은 분야, 합성 다 분야, 합성 가 분야, 합성 마 분야");
  expect(document.activeElement).toBe(field);
  expect((screen.getByLabelText("목표 직무") as HTMLInputElement).value).toBe("합성 목표");
  await waitFor(() => expect(router.state.location.state).toBeNull()); // 새로고침하면 다시 채우지 않는다
  expect(patched()).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "저장하기" }));
  fireEvent.click(screen.getByRole("button", { name: "확인하고 저장" }));
  await waitFor(() => expect(patched()).toMatchObject([{ expectedVersion: 4, goal: "합성 목표", interests: ["먼저 적은 분야", "합성 다 분야", "합성 가 분야", "합성 마 분야"] }]));
});

it("고른 분야와 트랙을 트랙 조합 찾기에 채워 준다", async () => {
  const filled = async () => {
    const form = within(await screen.findByRole("form", { name: "트랙 조합 찾기" }));
    return ["관심 분야나 하고 싶은 일", "제1트랙", "제2트랙"].map((label) => (form.getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value);
  };
  const { router } = open("/interests", { held: [] });
  await ready();
  choose("가다마");
  show();
  fireEvent.click(await screen.findByRole("link", { name: "이 분야로 트랙 조합 찾기" }));
  expect(await filled()).toEqual(["합성 가 분야, 합성 다 분야, 합성 마 분야", "", ""]);
  await act(() => router.navigate(-1));
  fireEvent.click(await screen.findByRole("link", { name: "합성 X003 트랙 조합 찾기" })); // 아직 트랙이 없으면 이 트랙을 제2트랙으로 두고 찾는다
  expect(await filled()).toEqual(["합성 가 분야, 합성 다 분야", "", "X003"]);
  fireEvent.click(screen.getByRole("link", { name: "진로 검사", current: false }));
  await ready();
});

it("맞는 트랙이 없으면 답을 고쳐 보라고 알린다", async () => {
  open("/interests", { result: { tracks: [], closed: [], unlisted: [] } });
  await ready();
  choose("가다마");
  show();
  await results();
  expect(screen.getByText(/끌리는 일보다 별로인 일과 더 이어지는 트랙뿐입니다/)).toBeTruthy();
  expect(screen.queryByText(/뺐습니다\.|적혀 있지 않아|더 보기/)).toBeNull();
});

it("다른 학생의 문항이나 결과가 오면 보여 주지 않는다", async () => {
  open("/interests", { "GET /interest-test": () => json(200, { ...questions, studentId: "ACC-OTHER" }) });
  await waitFor(() => expect(screen.queryByText("문항을 불러오는 중…")).toBeTruthy());
  await waitFor(() => expect(screen.queryByText("문항을 불러오는 중…")).toBeNull());
  expect(screen.queryByText("합성 가 일을 하기")).toBeNull();
  cleanup();
  open("/interests", { result: { studentId: "ACC-OTHER" } });
  await ready();
  choose("가다마");
  show();
  await waitFor(() => expect(screen.queryByText("이어지는 트랙을 찾고 있어요.")).toBeNull());
  expect(screen.queryByText("합성 X003 트랙")).toBeNull();
});

it("불러오지 못하면 알리고 다시 시도한다", async () => {
  let down = true;
  const flaky = (ok: unknown): Handler => () => (down ? apiError(503, "DATABASE_UNAVAILABLE", "저장소를 사용할 수 없습니다.") : json(200, ok));
  const { sent } = open("/interests", { "GET /interest-test": flaky(questions), "POST /interest-test": flaky(found) });
  const retry = async (title: string) => {
    expect((await screen.findByRole("alert")).textContent).toContain(title);
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  };
  await retry("문항을 불러오지 못했습니다");
  await ready();
  down = true;
  choose("가다마");
  show();
  await retry("이어지는 트랙을 찾지 못했습니다");
  await results();
  expect(sent()).toHaveLength(2);
});
