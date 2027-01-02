import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import type { Roadmap } from "../roadmap/roadmapApi";
import type { Student } from "../session/sessionApi";
import { apiError, createFakeServer, doubleClick, json, students, type Handler } from "../test/fakeServer";
import type { Brought, SharedCard, ShareDraft, SharedRoadmap, ShareText } from "./exploreApi";

/* 로드맵을 찾고, 가져오고, 익명으로 공개하는 화면. 무엇을 공개할지와 학기 맞추기는 서버가 정한다(tests/server/test_shared_roadmaps.py). 자료는 모두 합성이다. */
afterEach(cleanup);

const member: Student = { studentId: "ACC-TEST", cohortYear: 2024, term: "2026-2", year: 3, collegeId: "합성대학", trackIds: ["X001", "X002"], trackNames: ["합성 가트랙", "합성 나트랙"], goal: null, isSynthetic: false };
const card = (shareId: string, title: string, extra: Partial<SharedCard> = {}): SharedCard => ({
  shareId, title, kind: "student", label: null, mine: false, roadmapId: null, hidden: false, popular: false, job: "합성 분석가", intro: "", tracks: ["합성 가트랙", "합성 나트랙"],
  courseCount: 3, credits: 8, activityCount: 1, views: 4, imports: 2, publishedAt: "2027-01-01T16:00:00+00:00", ...extra,
});
const school = (code: string) => card(code, `합성 ${code} 추천 로드맵`, { kind: "school", views: 0, imports: 0, activityCount: 0, publishedAt: null, tracks: [`합성 ${code}`] });
const content: Pick<SharedRoadmap, "terms" | "after"> = {
  terms: [
    { level: "2-1", courses: [{ courseId: "X1", title: "합성 자료구조", credits: 3, category: "major_required", track: "합성 나트랙" }, { courseId: null, title: "합성 직접 과목", credits: 2, category: null, track: null }], activities: [] },
    { level: "4-2", courses: [{ courseId: "X2", title: "합성 글쓰기", credits: 3, category: "liberal_required", track: null }], activities: [{ kind: "program", title: "합성 발표 모임", points: 20 }] },
    { level: "5-1", courses: [], activities: [{ kind: "system", title: "합성 학사제도", points: null }] },
  ],
  after: [{ term: "G2", title: "합성 대학원\n진학" }],
};
const full = (of: SharedCard): SharedRoadmap => ({ ...of, ...content, activityCount: 2 });
const plan = (roadmapId: string, name: string, isMain: boolean, size = 0): Roadmap => ({
  roadmapId, studentId: member.studentId, version: 3, name, isMain, sourceRoadmapId: null, updatedAt: "2027-01-01T02:00:00+00:00", maxCredits: null, activities: [],
  items: Array.from({ length: size }, (_, n) => ({ itemId: `I${n}`, courseId: `X${n}`, term: "2027-1", kind: "course", status: "planned", recognitionStatus: "needs_review" })),
});

type Setup = {
  student?: Student;
  shared?: SharedCard[];
  center?: SharedCard[];
  schools?: string[];
  plans?: Roadmap[];
  /** 이미 공개한 계획과 그 내용. */
  published?: Record<string, SharedRoadmap>;
  routes?: Record<string, Handler>;
  /** 저장한 계획의 학기. */
  terms?: SharedRoadmap["terms"];
};
function open(path: string, { student = member, terms: planned = content.terms, shared = [card("S1", "합성 첫째", { popular: true })], center = [], schools = ["가", "나", "다", "라"], plans = [plan("P1", "1안", true)], published = {}, routes = {} }: Setup = {}) {
  const out = { ...published };
  const draft = (roadmapId: string): ShareDraft => ({
    roadmapId, version: 3, published: out[roadmapId] ?? null,
    preview: { ...full(card("", "", { job: "내 목표", views: 0, imports: 0, publishedAt: null })), terms: planned, courseCount: 3, credits: 8 },
  });
  const known: Record<string, Handler> = {
    "GET /demo/sessions/current": () => json(200, { student, scopeId: "member" }),
    "GET /students/me": () => json(200, student),
    "GET /history": () => json(200, { studentId: student.studentId, version: 1, goal: null, interests: [], courses: [], activities: [] }),
    "GET /catalog": () => json(200, { courses: [], rules: [], calendar: [] }),
    "GET /roadmaps": () => json(200, plans),
    "GET /tracks": () => json(200, { studentId: student.studentId, held: [], tracks: [{ code: "X001", name: "합성 가트랙", college: "합성대학" }, { code: "X002", name: "합성 나트랙", college: "합성대학" }], notes: [] }),
    ...routes,
  };
  const answer = (key: string): Handler | undefined => {
    const [method, at] = key.split(" ") as [string, string];
    const [, where, id, rest] = at.split("?")[0]!.split("/");
    if (where === "shared-roadmaps" && method === "GET" && !id) return () => json(200, { total: shared.length, shared, centerTotal: center.length, center, school: schools.map(school) });
    if (where === "shared-roadmaps" && method === "GET") {
      const found = [...shared, ...center, ...schools.map(school)].find(({ shareId }) => shareId === decodeURIComponent(id!));
      return () => (found ? json(200, full(found)) : apiError(404, "SHARED_ROADMAP_NOT_FOUND", "요청한 자료를 찾을 수 없습니다."));
    }
    if (where === "shared-roadmaps" && rest === "reports") return () => json(204, undefined);
    if (where === "roadmaps" && rest === "share" && method === "GET") return () => json(200, draft(id!));
    if (where === "roadmaps" && rest === "share" && method === "DELETE") return () => (delete out[id!], json(204, undefined));
    if (where === "roadmaps" && rest === "share") {
      return ({ body }) => {
        const { title, job, intro, activities, after } = body as ShareText;
        const { preview } = draft(id!);
        const terms = activities ? preview.terms : preview.terms.map((term) => ({ ...term, activities: [] })).filter((term) => term.courses.length > 0);
        out[id!] = { ...preview, shareId: "MINE", mine: true, roadmapId: id!, publishedAt: "2027-01-02T00:00:00+00:00", title, job, intro, terms, after: after ? preview.after : [], activityCount: activities ? 2 : 0 };
        return json(200, out[id!]);
      };
    }
  };
  const server = createFakeServer(new Proxy(known, { get: (mine, key: string) => mine[key] ?? answer(key) }));
  const router = createMemoryRouter(buildRoutes({ api: server.api, labEnabled: false }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  const sent = (method: string, at: string) => server.calls.filter((call) => call.method === method && call.path === at).map((call) => call.body);
  return { ...server, router, sent, where: () => router.state.location.pathname + router.state.location.search };
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const follow = (name: string | RegExp) => fireEvent.click(screen.getByRole("link", { name }));
const write = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const titles = async (list: string) => within(await screen.findByTestId(list)).getAllByRole("heading").map((heading) => heading.textContent);

it("추천 로드맵은 앞의 세 개부터, 학생이 공개한 로드맵은 본 수와 가져간 수와 함께 보여 준다", async () => {
  open("/explore", { shared: [card("S1", "합성 첫째", { popular: true }), card("S2", "합성 둘째", { mine: true, roadmapId: "P1", hidden: true, views: 0, imports: 0, job: "", activityCount: 0 })] });
  expect(await screen.findByText("학생들이 공개한 로드맵이 2개 있어요")).toBeTruthy();
  expect(within(screen.getByRole("navigation", { name: "로드맵 안의 화면" })).getByRole("link", { name: "로드맵 찾기" }).getAttribute("aria-current")).toBe("page");
  expect(await titles("school-list")).toEqual(["합성 가 추천 로드맵", "합성 나 추천 로드맵", "합성 다 추천 로드맵"]);
  press("추천 로드맵 1개 더 보기");
  expect(await titles("school-list")).toHaveLength(4);
  expect(screen.queryByRole("button", { name: /더 보기/ })).toBeNull();
  const [first, second] = within(screen.getByTestId("shared-list")).getAllByRole("listitem").map((row) => row.textContent);
  expect(first).toBe("합성 첫째많이 가져간 로드맵합성 가트랙 + 합성 나트랙희망 진로 합성 분석가과목 3개(8학점), 활동 1개 · 4명이 보고 2명이 가져감보기");
  expect(second).toBe("합성 둘째내가 공개함신고로 내려감합성 가트랙 + 합성 나트랙과목 3개(8학점) · 아직 본 사람 없음보기");
  const recommended = within(screen.getByTestId("school-list")).getAllByRole("listitem")[0]!.textContent;
  expect(recommended).toBe("합성 가 추천 로드맵트랙의 진로 합성 분석가과목 3개(8학점)보기");
});

it("찾는 말과 트랙, 순서를 주소에 남기고, 하나를 열었다 돌아와도 그대로다", async () => {
  const server = open("/explore?sort=wrong", { shared: [card("S1", "합성 첫째"), card("S2", "합성 둘째")] });
  await screen.findByTestId("shared-list");
  expect(server.count("GET", "/shared-roadmaps")).toBe(1); // 모르는 순서는 보내지 않는다
  write("찾는 말", "  합성 분석가 ");
  fireEvent.change(await screen.findByLabelText("제2트랙"), { target: { value: "X002" } });
  fireEvent.change(screen.getByLabelText("순서"), { target: { value: "new" } });
  const query = "q=%ED%95%A9%EC%84%B1+%EB%B6%84%EC%84%9D%EA%B0%80&secondary=X002&sort=new";
  await waitFor(() => expect(server.count("GET", `/shared-roadmaps?${query}`)).toBe(1));
  expect(server.where()).toBe(`/explore?${query}`);
  await waitFor(() => expect(within(screen.getByTestId("school-list")).getAllByRole("listitem")).toHaveLength(4)); // 찾은 것은 접지 않는다
  expect(screen.getByText("조건에 맞는 로드맵을 6개 찾았어요")).toBeTruthy();
  follow("합성 둘째 보기");
  expect(await screen.findByTestId("shared-terms")).toBeTruthy();
  expect(server.where()).toBe(`/explore?${query}&id=S2`);
  follow("목록으로 돌아가기");
  expect((await screen.findByLabelText<HTMLInputElement>("찾는 말")).value).toBe("합성 분석가");
  press("조건 지우기");
  await waitFor(() => expect(server.where()).toBe("/explore?sort=new"));
  expect(screen.getByLabelText<HTMLInputElement>("찾는 말").value).toBe("");
  write("찾는 말", "없는 말");
  press("찾기");
  await waitFor(() => expect(server.where()).toContain("q=%EC%97%86%EB%8A%94+%EB%A7%90"));
});

it("찾은 것이 없으면 까닭을 적고, 아직 아무것도 공개되지 않았으면 내 계획을 공개하게 한다", async () => {
  open("/explore?q=x", { shared: [], schools: [] });
  expect(await screen.findByText(/이 조건에 맞는 추천 로드맵이 없습니다/)).toBeTruthy();
  expect(screen.getByText("이 조건에 맞는 공개 로드맵이 없습니다.")).toBeTruthy();
  expect(screen.getByText("조건에 맞는 로드맵을 찾지 못했어요")).toBeTruthy();
  cleanup();
  const server = open("/explore", { shared: [] });
  expect(await screen.findByText(/아직 공개된 로드맵이 없습니다/)).toBeTruthy();
  expect(screen.getByText("마음에 드는 로드맵을 내 계획안으로 가져올 수 있어요")).toBeTruthy();
  expect(screen.queryByLabelText("순서")).toBeNull();
  follow("내 로드맵 공개하기");
  expect(await screen.findByRole("heading", { name: "내 로드맵 공개하기" })).toBeTruthy();
  expect(server.where()).toBe("/explore?share=");
});

const centered = (shareId: string, title: string, extra: Partial<SharedCard> = {}) => card(shareId, title, { kind: "center", label: "우수 졸업생", ...extra });

it("목록이 길면 몇 개 가운데 얼마를 보여 주는지 알린다", async () => {
  open("/explore", { routes: { "GET /shared-roadmaps": () => json(200, { total: 75, shared: [card("S1", "합성 첫째")], centerTotal: 61, center: [centered("C1", "합성 하나")], school: [] }) } });
  expect((await screen.findAllByText(/개 가운데 앞의/)).map((text) => text.textContent)).toEqual([61, 75].map((total) => `${total}개 가운데 앞의 1개입니다. 찾는 말이나 트랙을 더해 좁혀 보세요.`));
});

it("센터가 올린 로드맵이 있으면 추천 로드맵보다 앞에, 구분과 함께 보여 준다", async () => {
  const center = ["하나", "둘", "셋", "넷"].map((name, n) => centered(`C${n}`, `합성 ${name}`, n === 1 ? { label: "센터 추천", mine: true, views: 0, imports: 0 } : {}));
  open("/explore", { center });
  expect(await screen.findByText("센터와 학생이 공개한 로드맵이 5개 있어요")).toBeTruthy();
  expect(within(screen.getByRole("main")).getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent).slice(0, 3)).toEqual(["센터 추천과 졸업생 로드맵", "추천 로드맵", "학생이 공개한 로드맵"]);
  const rows = () => within(screen.getByTestId("center-list")).getAllByRole("listitem").map((row) => row.textContent);
  expect(rows().slice(0, 2)).toEqual([
    "합성 하나우수 졸업생합성 가트랙 + 합성 나트랙진로 합성 분석가과목 3개(8학점), 활동 1개 · 4명이 보고 2명이 가져감보기",
    "합성 둘센터 추천내가 공개함합성 가트랙 + 합성 나트랙진로 합성 분석가과목 3개(8학점), 활동 1개 · 아직 본 사람 없음보기",
  ]);
  expect(rows()).toHaveLength(3);
  press("센터 로드맵 1개 더 보기");
  expect(rows()).toHaveLength(4);
  expect(screen.queryByText(/개 가운데 앞의/)).toBeNull();
  cleanup();
  open("/explore?q=x", { center, shared: [], schools: [] });
  expect(await screen.findByText("조건에 맞는 로드맵을 4개 찾았어요")).toBeTruthy();
  expect(rows()).toHaveLength(4); // 찾은 것은 접지 않는다
  cleanup();
  open("/explore", { shared: [] });
  expect(await screen.findByText("마음에 드는 로드맵을 내 계획안으로 가져올 수 있어요")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "센터 추천과 졸업생 로드맵" })).toBeNull();
});

it("센터가 올린 로드맵은 신고하지 않고, 올린 사람에게는 내리는 곳을 알린다", async () => {
  open("/explore?id=C1", { center: [centered("C1", "합성 하나")] });
  expect(await screen.findByText("센터가 올린 로드맵 · 2027-01-02 공개 · 4명이 보고 2명이 가져감")).toBeTruthy();
  expect(screen.getByTestId("shared-terms").textContent).toContain("합성 직접 과목이수구분 모름 · 2학점 · 과목 목록에 없음");
  expect(button("내 계획안으로 가져오기")).toBeTruthy();
  expect(screen.queryByText(/신고하기|자료 올리기에서 내리기/)).toBeNull();
  cleanup();
  open("/explore?id=C1", { center: [centered("C1", "합성 하나", { mine: true })] });
  expect((await screen.findByRole("link", { name: "자료 올리기에서 내리기" })).getAttribute("href")).toBe("/materials");
});

it("학년과 학기로 내용을 보여 주고, 두 번 눌러도 한 번만 가져오며, 옮기거나 뺀 것을 알린다", async () => {
  const made: Brought = { roadmap: { ...plan("NEW", "합성 첫째", false, 2), activities: [{ activityId: "A", kind: "program", title: "합성 발표 모임", term: "2027-2", points: 20 }] }, moved: ["합성 자료구조"], left: [{ title: "합성 직접 과목", reason: "공개한 학생이 직접 적은 과목" }] };
  const server = open("/explore?id=S1", { routes: { "POST /shared-roadmaps/S1/imports": () => json(201, made) } });
  const terms = within(await screen.findByTestId("shared-terms"));
  expect(screen.getByText("합성 첫째", { selector: ".headline" })).toBeTruthy();
  expect(terms.getAllByRole("region").map((term) => term.textContent)).toEqual([
    "2학년 1학기5학점합성 자료구조합성 나트랙 · 전공필수 · 3학점합성 직접 과목이수구분 모름 · 2학점 · 직접 적은 과목",
    "4학년 2학기3학점합성 글쓰기필수교양 · 3학점합성 발표 모임비교과 · 예정 20pt",
    "5년 차 1학기0학점합성 학사제도학사제도",
    "졸업 후 5년 계획합성 대학원 진학졸업 2년 차",
  ]);
  expect(screen.getByText("학생이 익명으로 공개한 로드맵 · 2027-01-02 공개 · 4명이 보고 2명이 가져감")).toBeTruthy();
  const before = server.count("GET", "/roadmaps");
  doubleClick(button("내 계획안으로 가져오기"));
  const result = await screen.findByTestId("brought");
  expect(server.sent("POST", "/shared-roadmaps/S1/imports")).toEqual([{ studentId: "ACC-TEST" }]);
  expect(result.textContent).toBe(
    "'합성 첫째' 계획안을 만들었습니다. 과목 2개와 활동 1개를 담았고, 대표 계획은 그대로입니다.내게는 지난 학기인 필수 과목과 활동 1개를 다음에 오는 같은 학기로 옮겼습니다: 합성 자료구조" +
    "넣지 않은 과목 1개와 까닭합성 직접 과목 · 공개한 학생이 직접 적은 과목내 계획안에서 보기");
  expect(screen.queryByRole("button", { name: "내 계획안으로 가져오기" })).toBeNull();
  await waitFor(() => expect(server.count("GET", "/roadmaps")).toBe(before + 1)); // '내 계획' 패널도 새로 읽는다
  expect(within(result).getByRole("link", { name: "내 계획안에서 보기" }).getAttribute("href")).toBe("/roadmap?plan=NEW");
});

it("첫 계획이면 대표가 됐다고 알리고, 가져오지 못하면 까닭을 보여 준다", async () => {
  open("/explore?id=%EA%B0%80", { plans: [], routes: { "POST /shared-roadmaps/%EA%B0%80/imports": () => json(201, { roadmap: plan("NEW", "합성 가", true, 1), moved: [], left: [] } satisfies Brought) } });
  expect(await screen.findByText("학교 교육과정표로 만든 추천 로드맵")).toBeTruthy();
  expect(within(screen.getByTestId("shared-terms")).getAllByRole("region")[0]!.textContent).toContain("합성 자료구조전공필수 · 3학점"); // 트랙이 하나면 과목마다 적지 않는다
  expect(screen.queryByText(/신고하기|공개한 내용 고치거나/)).toBeNull();
  press("내 계획안으로 가져오기");
  expect((await screen.findByTestId("brought")).textContent).toBe("'합성 가' 계획안을 만들었습니다. 과목 1개를 담았고, 첫 계획이라 대표 계획이 됐습니다.내 계획안에서 보기");
  cleanup();
  const activity = { activityId: "A", kind: "program", title: "합성 발표 모임", term: "2027-2", points: 20 };
  open("/explore?id=S1", { shared: [card("S1", "활동만", { courseCount: 0 })], routes: { "POST /shared-roadmaps/S1/imports": () => json(201, { roadmap: { ...plan("NEW", "활동만", false), activities: [activity] }, moved: [], left: [] } satisfies Brought) } });
  await screen.findByTestId("shared-terms");
  expect(screen.getByText("활동 2개")).toBeTruthy(); // 과목이 없으면 0개라고 적지 않는다
  press("내 계획안으로 가져오기");
  expect((await screen.findByTestId("brought")).textContent).toContain("계획안을 만들었습니다. 활동 1개를 담았고");
  cleanup();
  open("/explore?id=S1", { routes: { "POST /shared-roadmaps/S1/imports": () => apiError(409, "NOTHING_TO_BRING", "가져올 과목이 없습니다.") } });
  await screen.findByTestId("shared-terms");
  press("내 계획안으로 가져오기");
  expect(await screen.findByText("가져올 과목이 없습니다.")).toBeTruthy();
  expect(button("내 계획안으로 가져오기").disabled).toBe(false);
});

it("그사이 내려간 로드맵이면 목록으로 돌려보내고, 다른 실패는 다시 시도하게 한다", async () => {
  const server = open("/explore?q=x&id=GONE");
  expect(await screen.findByText(/공개를 거뒀거나 내려간 로드맵이라 볼 수 없습니다/)).toBeTruthy();
  follow("목록으로 돌아가기");
  expect(server.where()).toBe("/explore?q=x");
  cleanup();
  let broken = true;
  open("/explore?id=S1", { routes: { "GET /shared-roadmaps/S1": () => (broken ? apiError(500, "INTERNAL", "서버 오류") : json(200, full(card("S1", "합성 첫째")))) } });
  await screen.findByText("로드맵을 불러오지 못했습니다");
  broken = false;
  press("다시 시도");
  expect(await screen.findByTestId("shared-terms")).toBeTruthy();
});

it("신고는 가입한 계정이 남의 것만 하고, 확인한 뒤 목록으로 돌아간다", async () => {
  const server = open("/explore?q=x&id=S1");
  await screen.findByTestId("shared-terms");
  press("이 로드맵 신고하기");
  press("신고하지 않기");
  expect(server.sent("POST", "/shared-roadmaps/S1/reports")).toEqual([]);
  press("이 로드맵 신고하기");
  press("신고하기");
  expect(await screen.findByText("신고했습니다. 이 로드맵은 내 목록에 더 나오지 않습니다.")).toBeTruthy();
  expect(server.sent("POST", "/shared-roadmaps/S1/reports")).toEqual([{ studentId: "ACC-TEST" }]);
  expect(server.where()).toBe("/explore?q=x");
  cleanup();
  open("/explore?id=S1", { student: students.withGoal });
  await screen.findByTestId("shared-terms");
  expect(screen.queryByRole("button", { name: "이 로드맵 신고하기" })).toBeNull();
  cleanup();
  const mine = open("/explore?id=S1", { shared: [card("S1", "내 것", { mine: true, roadmapId: "P1" })] });
  await screen.findByTestId("shared-terms");
  expect(screen.queryByRole("button", { name: "이 로드맵 신고하기" })).toBeNull();
  follow("공개한 내용 고치거나 거두기");
  expect(mine.where()).toBe("/explore?share=P1");
});

it("보이는 모습 그대로 공개한다. 졸업 후 계획은 스스로 고를 때만 들어간다", async () => {
  const server = open("/explore?share=P1", { student: students.withGoal, plans: [plan("P1", "1안", true)] });
  const shown = within(await screen.findByTestId("shared-terms"));
  expect(screen.getByText("내 계획을 익명으로 공개해 볼까요?")).toBeTruthy();
  expect(screen.getByText(/이 브라우저의 시연 안에서만 보입니다/)).toBeTruthy();
  expect(screen.queryByLabelText("공개할 계획")).toBeNull(); // 계획이 하나면 고르지 않는다
  expect(screen.queryByText(/아직 공개한 내용과 다릅니다/)).toBeNull();
  expect(screen.getByText("과목 3개(8학점), 활동 2개")).toBeTruthy();
  const regions = () => shown.getAllByRole("region").map((term) => within(term).getByRole("heading").textContent);
  expect(regions()).toEqual(["2학년 1학기", "4학년 2학기", "5년 차 1학기"]);
  fireEvent.click(screen.getByLabelText("비교과, 학사제도, 교외 활동도 공개"));
  expect(regions()).toEqual(["2학년 1학기", "4학년 2학기"]); // 활동만 있던 학기는 사라진다
  expect(shown.queryByText("합성 발표 모임")).toBeNull();
  expect(screen.getByText("과목 3개(8학점)")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("졸업 후 5년 계획도 공개"));
  expect(regions()).toContain("졸업 후 5년 계획");
  expect(button("익명으로 공개하기").disabled).toBe(true); // 제목이 없다
  expect(screen.getByLabelText<HTMLInputElement>("희망 진로 (선택)").value).toBe("내 목표");
  write("제목", "  합성 제목 ");
  write("소개 (선택)", "합성 소개");
  expect(screen.getByText("합성 소개", { selector: "p" })).toBeTruthy();
  doubleClick(button("익명으로 공개하기"));
  expect(await screen.findByText(/익명으로 공개했습니다\./)).toBeTruthy();
  expect(server.sent("PUT", "/roadmaps/P1/share")).toEqual([{ studentId: "SYN-STU-02", expectedVersion: 3, title: "합성 제목", job: "내 목표", intro: "합성 소개", activities: false, after: true }]);
  expect(screen.getByRole("link", { name: "공개한 모습 보기" }).getAttribute("href")).toBe("/explore?id=MINE");
  expect(await screen.findByText("이 계획은 익명으로 공개 중이에요")).toBeTruthy();
});

it("공개한 내용과 달라졌을 때만 바꿀 수 있고, 거두면 처음 상태로 돌아간다", async () => {
  const before = { ...full(card("MINE", "합성 제목", { mine: true, roadmapId: "P1", hidden: true, intro: "" })), terms: content.terms.slice(0, 1), activityCount: 0 }; // 활동은 빼고 졸업 후 계획은 넣었다
  const server = open("/explore?share=P1", { published: { P1: before }, terms: content.terms.slice(0, 1) });
  await screen.findByText(/신고가 모여 다른 학생에게 보이지 않습니다/);
  const checked = (label: string) => screen.getByLabelText<HTMLInputElement>(label).checked;
  expect([checked("비교과, 학사제도, 교외 활동도 공개"), checked("졸업 후 5년 계획도 공개")]).toEqual([false, true]); // 지난번에 고른 대로
  expect(screen.queryByText(/이 브라우저의 시연 안에서만/)).toBeNull();
  expect(button("공개한 내용 바꾸기").disabled).toBe(true);
  expect(screen.queryByText(/아직 공개한 내용과 다릅니다/)).toBeNull();
  write("희망 진로 (선택)", "합성 기획자");
  expect(screen.getByText(/아직 공개한 내용과 다릅니다/)).toBeTruthy();
  press("공개한 내용 바꾸기");
  expect(await screen.findByText(/공개한 내용을 바꿨습니다/)).toBeTruthy();
  expect(screen.queryByText(/신고가 모여/)).toBeNull();
  expect(button("공개한 내용 바꾸기").disabled).toBe(true);
  write("제목", "합성 다른 제목");
  expect(screen.queryByText(/공개한 내용을 바꿨습니다/)).toBeNull(); // 다시 고치면 지난 결과를 지운다
  press("공개 거두기");
  press("계속 공개하기");
  expect(server.sent("DELETE", "/roadmaps/P1/share")).toEqual([]);
  press("공개 거두기");
  press("거두기");
  expect(await screen.findByText(/공개를 거뒀습니다/)).toBeTruthy();
  expect(server.sent("DELETE", "/roadmaps/P1/share")).toHaveLength(1);
  expect(screen.queryByRole("group", { name: "공개 거두기 확인" })).toBeNull();
  expect(button("익명으로 공개하기").disabled).toBe(false); // 적어 둔 글로 다시 공개할 수 있다
  expect(screen.queryByRole("link", { name: "공개한 모습 보기" })).toBeNull();
});

it("그사이 계획이 바뀌었으면 공개하지 않고, 적은 글을 둔 채 바뀐 계획을 다시 보여 준다", async () => {
  let version = 3;
  const draft = () => ({ roadmapId: "P1", version, published: null, preview: { ...full(card("", "", { job: "" })), terms: version === 3 ? content.terms : content.terms.slice(0, 1) } });
  const server = open("/explore?share=P1", {
    routes: {
      "GET /roadmaps/P1/share": () => json(200, draft()),
      "PUT /roadmaps/P1/share": () => (version === 3 ? ((version = 4), apiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 수정됐습니다.")) : json(200, { ...full(card("MINE", "합성 제목")), mine: true })),
    },
  });
  await screen.findByTestId("shared-terms");
  write("제목", "합성 제목");
  press("익명으로 공개하기");
  await screen.findByText("다른 곳에서 먼저 수정됐습니다.");
  press("바뀐 계획 다시 보기");
  await waitFor(() => expect(within(screen.getByTestId("shared-terms")).getAllByRole("region")).toHaveLength(1));
  expect(screen.getByLabelText<HTMLInputElement>("제목").value).toBe("합성 제목");
  press("익명으로 공개하기");
  await screen.findByText(/익명으로 공개했습니다/);
  expect(server.sent("PUT", "/roadmaps/P1/share").map((body) => (body as { expectedVersion: number }).expectedVersion)).toEqual([3, 4]);
});

it("다른 까닭으로 공개하지 못하면 까닭만 보여 준다", async () => {
  open("/explore?share=P1", { routes: { "PUT /roadmaps/P1/share": () => apiError(409, "NOTHING_TO_SHARE", "공개할 계획이 없습니다.") } });
  await screen.findByTestId("shared-terms");
  write("제목", "합성 제목");
  press("익명으로 공개하기");
  await screen.findByText("공개할 계획이 없습니다.");
  expect(screen.queryByRole("button", { name: "바뀐 계획 다시 보기" })).toBeNull();
  expect(screen.queryByText(/익명으로 공개했습니다/)).toBeNull();
});

it("계획을 바꿔 고르면 적던 글을 섞지 않고, 그 계획에 공개한 글을 보여 준다", async () => {
  open("/explore?share=P1", { plans: [plan("P1", "1안", true), plan("P2", "2안", false)], published: { P2: full(card("S2", "둘째 제목", { mine: true, roadmapId: "P2" })) } });
  await screen.findByTestId("shared-terms");
  write("제목", "첫째에 적던 제목");
  fireEvent.change(screen.getByLabelText("공개할 계획"), { target: { value: "P2" } });
  await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("제목").value).toBe("둘째 제목"));
  expect(button("공개 거두기")).toBeTruthy();
});

it("계획이 여럿이면 골라서 공개하고, 지운 계획이면 대표 계획을 보여 준다", async () => {
  const empty = { ...full(card("", "", { job: "" })), terms: [], after: [], activityCount: 0, courseCount: 0 };
  const server = open("/explore?share=GONE", {
    plans: [plan("P1", "1안", true), plan("P2", "빈 안", false)],
    routes: { "GET /roadmaps/P2/share": () => json(200, { roadmapId: "P2", version: 3, preview: empty, published: null }) },
  });
  const choice = await screen.findByLabelText<HTMLSelectElement>("공개할 계획");
  expect([...choice.options].map((option) => option.textContent)).toEqual(["1안 (대표)", "빈 안"]);
  expect(choice.value).toBe("P1");
  fireEvent.change(choice, { target: { value: "P2" } });
  expect(await screen.findByText(/공개할 과목이나 활동이 없습니다/)).toBeTruthy();
  expect(server.where()).toBe("/explore?share=P2");
  expect(screen.queryByRole("button", { name: "익명으로 공개하기" })).toBeNull();
  fireEvent.change(screen.getByLabelText("공개할 계획"), { target: { value: "P1" } });
  expect(await screen.findByRole("button", { name: "익명으로 공개하기" })).toBeTruthy();
  cleanup();
  open("/explore?share=", { plans: [] });
  expect(await screen.findByText(/공개할 과목이나 활동이 없습니다/)).toBeTruthy();
  expect(screen.queryByLabelText("공개할 계획")).toBeNull();
});

it("비워 둔 계획이라도 이미 공개한 것이 있으면 거둘 수 있다", async () => {
  const empty = { ...full(card("", "", { job: "" })), terms: [], after: [], activityCount: 0, courseCount: 0 };
  open("/explore?share=P1", { routes: { "GET /roadmaps/P1/share": () => json(200, { roadmapId: "P1", version: 4, preview: empty, published: full(card("MINE", "합성 제목", { mine: true })) }) } });
  expect(await screen.findByRole("button", { name: "공개 거두기" })).toBeTruthy();
  expect(button("공개한 내용 바꾸기").disabled).toBe(true);
  expect(screen.queryByLabelText("비교과, 학사제도, 교외 활동도 공개")).toBeNull();
  expect(screen.queryByLabelText("졸업 후 5년 계획도 공개")).toBeNull();
});
