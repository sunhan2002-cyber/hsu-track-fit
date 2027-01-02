import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import type { Student } from "../session/sessionApi";
import { apiError, createFakeServer, deferred, json, type Handler } from "../test/fakeServer";
import type { Effect, RankChange, ReflectedCourse, Reflection, TrackOption } from "./reviewApi";

/* 학기 돌아보기: 소감을 고르는 대로 저장하고, 달라진 추천과 트랙 비교를 보여 준다. 학생, 과목, 트랙은 모두 합성이다. */
afterEach(cleanup);

const member: Student = {
  studentId: "ACC-TEST", cohortYear: 2024, collegeId: "합성대학", trackIds: ["X001", "X002"], trackNames: ["합성 가트랙", "합성 나트랙"], goal: null, isSynthetic: false, programPath: "regular_dual",
};
const course = (term: string, courseCode: string, title: string, extra: Partial<ReflectedCourse> = {}): ReflectedCourse => ({
  term, courseCode, title, credits: 3, category: "major_elective", trackSlot: 1, status: "completed", reflection: null, ...extra,
});
const reflection = (extra: Partial<Reflection> = {}): Reflection => ({ feeling: "good", liked: [], disliked: [], topic: "", note: "", ...extra });
const COURSES = [
  course("2026-1", "X00101", "합성 자료구조"),
  course("2026-2", "X00102", "합성 웹개발"),
  course("2026-2", "X00103", "합성 통계", { status: "failed", category: null }),
  course("2027-1", "X00104", "합성 네트워크", { status: "registered" }),
];
const change = (title: string, before: number | null, after: number | null, extra: Partial<RankChange> = {}): RankChange => ({
  courseId: title, title, kind: "major", reason: "합성 이유", before, after, notes: [], ...extra,
});
const option = (second: string, extra: Partial<TrackOption> = {}): TrackOption => ({
  combo: `X001-${second}`, isCurrent: false, primary: { code: "X001", name: "합성 가트랙" }, secondary: { code: second, name: `합성 ${second}트랙` }, status: "open", checks: [],
  mood: { good: [], bad: [] }, completed: 6, remaining: 60, remainingChange: 3, afterPlan: 57, required: ["합성 필수 가", "합성 필수 나"], reasons: [],
  next: [{ title: `${second} 첫 과목`, category: "major_required", notes: [] }], ...extra,
});
const noEffect: Omit<Effect, "term"> = {
  studentId: "ACC-TEST", engineStatus: "ready", basis: { historyVersion: 1, roadmapVersion: null, reflections: 0 }, areas: [], up: [], down: [], more: 0, options: null,
};

type Options = { courses?: ReflectedCourse[]; effect?: Partial<Effect>; save?: Handler };
/** 서버처럼 과목 하나의 소감만 바꾸고 전체를 돌려준다. */
function open(path = "/review", { courses = COURSES, effect = {}, save }: Options = {}) {
  let saved = courses;
  let version = 0;
  const view = () => json(200, { studentId: member.studentId, version, courses: saved });
  const routes: Record<string, Handler> = {
    "GET /demo/sessions/current": () => json(200, { student: member, scopeId: "member" }),
    "GET /students/me": () => json(200, member),
    "GET /school-records": () => json(200, { studentId: member.studentId, status: "not_imported" }),
    "GET /history": () => json(200, { studentId: member.studentId, version: 1, goal: null, interests: [], courses: [], activities: [] }),
    "GET /roadmaps": () => json(200, []),
    "GET /eclass": () => json(200, { studentId: member.studentId, status: "not_connected" }),
    "GET /reflections": view,
    "PUT /reflections": async (request) => {
      const refused = await save?.(request);
      if (refused && !refused.ok) return refused;
      const body = request.body as { term: string; courseCode: string; reflection: Reflection | null };
      saved = saved.map((one) => (one.term === body.term && one.courseCode === body.courseCode ? { ...one, reflection: body.reflection } : one)).filter((one) => one.status !== null || one.reflection);
      version += 1;
      return view();
    },
  };
  for (const term of new Set(courses.map((one) => one.term))) routes[`GET /reflections/effect?term=${term}`] = () => json(200, { ...noEffect, term, ...effect });
  const server = createFakeServer(routes);
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  const sent = () => server.calls.filter((call) => call.method === "PUT").map((call) => call.body as { term: string; courseCode: string; reflection: Reflection | null });
  return { ...server, router, sent };
}
const row = async (title: string) => within((await screen.findByText(title, { selector: "b" })).closest("li")!);
const feel = async (title: string, name: string) => fireEvent.click((await row(title)).getByRole("button", { name }));
const way = (rows: ReturnType<typeof within>, side: string, name: string) => within(rows.getByRole("group", { name: side })).getByRole("checkbox", { name }) as HTMLInputElement;

describe("과목 소감", () => {
  it("성적이 나온 가장 최근 학기를 먼저 열고, 고르는 대로 저장한 뒤 추천을 한 번만 다시 계산한다", async () => {
    const { sent, count } = open();
    expect(await screen.findByText("2026학년도 2학기는 어땠나요?")).toBeTruthy(); // 2027-1은 아직 수강 중이다
    expect(screen.getByText("이수 1과목 3학점 · 미이수 1과목")).toBeTruthy();
    expect((await row("합성 통계")).getByText("이수구분 미확인 · 3학점 · 미이수")).toBeTruthy();
    expect(screen.queryByText("합성 자료구조")).toBeNull();

    await feel("합성 웹개발", "잘 맞았어요");
    expect((await row("합성 웹개발")).getByRole("button", { name: "잘 맞았어요" }).getAttribute("aria-pressed")).toBe("true"); // 답을 기다리지 않고 보인다
    await feel("합성 웹개발", "잘 맞았어요"); // 같은 것을 또 누르면 보내지 않는다
    await feel("합성 통계", "맞지 않았어요");
    expect(await screen.findByText(/소감을 저장했습니다/)).toBeTruthy();
    expect(sent()).toEqual([
      { studentId: "ACC-TEST", term: "2026-2", courseCode: "X00102", reflection: reflection() },
      { studentId: "ACC-TEST", term: "2026-2", courseCode: "X00103", reflection: reflection({ feeling: "bad" }) },
    ]);
    expect(screen.getByText("2026학년도 2학기 과목의 소감을 모두 남겼어요")).toBeTruthy();
    await waitFor(() => expect(count("GET", "/reflections/effect?term=2026-2")).toBe(2), { timeout: 3000 }); // 처음과, 둘을 모두 고른 뒤
  });

  it("방식은 잘 맞은 쪽과 힘들었던 쪽 가운데 한쪽에만 있고, 보내는 사이 또 고르면 마지막 것을 이어서 보낸다", async () => {
    const held = deferred<Response>();
    const { sent } = open("/review", { save: (request) => ((request.body as { reflection: Reflection }).reflection.liked.length === 1 ? held.promise : json(200, null)) });
    await feel("합성 웹개발", "보통이에요");
    const mine = await row("합성 웹개발");
    fireEvent.click(way(mine, "잘 맞은 방식", "과제"));
    await waitFor(() => expect(sent()).toHaveLength(2));
    fireEvent.click(way(mine, "잘 맞은 방식", "시험"));
    fireEvent.click(way(mine, "힘들었던 방식", "시험"));
    fireEvent.click(way(mine, "잘 맞은 방식", "발표"));
    expect(screen.getByText("저장하는 중…")).toBeTruthy();
    expect([way(mine, "잘 맞은 방식", "시험").checked, way(mine, "힘들었던 방식", "시험").checked]).toEqual([false, true]);
    held.resolve(json(200, null));
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]!.reflection).toEqual(reflection({ feeling: "neutral", liked: ["assignment", "presentation"], disliked: ["exam"] }));
    expect(await screen.findByText(/소감을 저장했습니다/)).toBeTruthy();
    expect(mine.getByText("잘 맞은 방식 과제, 발표 · 힘들었던 방식 시험")).toBeTruthy(); // 접어 두어도 보인다
  });

  it("주제와 메모는 저장을 눌러야 보내고, 학기를 바꿔 봐도 남으며, 저장하지 않고 나가려 하면 묻는다", async () => {
    const { sent, router } = open("/review", { courses: COURSES.map((one) => (one.courseCode === "X00102" ? { ...one, reflection: reflection({ topic: "보안" }) } : one)) });
    const field = async () => (await row("합성 웹개발")).getByLabelText("더 배우고 싶은 주제") as HTMLInputElement;
    expect((await field()).value).toBe("보안");
    fireEvent.change(await field(), { target: { value: " 인공지능 " } });
    fireEvent.change(screen.getByLabelText("학기"), { target: { value: "2026-1" } });
    expect(router.state.location.search).toBe("?term=2026-1");
    expect(await screen.findByText("합성 자료구조")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("학기"), { target: { value: "2026-2" } });
    expect((await field()).value).toBe(" 인공지능 ");

    fireEvent.click(screen.getByRole("link", { name: "내 이력" }));
    fireEvent.click(await screen.findByRole("button", { name: "여기 남기" }));
    fireEvent.click((await row("합성 웹개발")).getByRole("button", { name: "주제와 메모 저장" }));
    await waitFor(() => expect(sent().map((body) => body.reflection)).toEqual([reflection({ topic: "인공지능" })]));
    expect(await screen.findByText(/소감을 저장했습니다/)).toBeTruthy();
    expect((await field()).value).toBe("인공지능"); // 저장한 그대로 보인다
    fireEvent.click(screen.getByRole("link", { name: "내 이력" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/history")); // 저장했으면 묻지 않는다
  });

  it("지운 소감은 되돌릴 수 있다", async () => {
    const before = reflection({ liked: ["research"], topic: "보안", note: "합성 메모" });
    const { sent } = open("/review", { courses: COURSES.map((one) => (one.courseCode === "X00102" ? { ...one, reflection: before } : one)) });
    fireEvent.click((await row("합성 웹개발")).getByRole("button", { name: "소감 지우기" }));
    expect(await screen.findByText(/합성 웹개발의 소감을 지웠습니다/)).toBeTruthy();
    expect((await row("합성 웹개발")).queryByText(/잘 맞은 방식/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(sent().map((body) => body.reflection)).toEqual([null, before]));
    expect(await screen.findByText(/소감을 저장했습니다/)).toBeTruthy();
  });

  it("저장하지 못하면 고른 것을 그대로 두고 다시 보내며, 나가려 하면 묻는다", async () => {
    let down = true;
    const { sent, router } = open("/review", { save: () => (down ? apiError(500, "INTERNAL_ERROR", "합성 오류") : json(200, null)) });
    await feel("합성 웹개발", "잘 맞았어요");
    expect(await screen.findByText("소감을 저장하지 못했습니다")).toBeTruthy();
    expect((await row("합성 웹개발")).getByRole("button", { name: "잘 맞았어요" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("link", { name: "내 이력" }));
    fireEvent.click(await screen.findByRole("button", { name: "여기 남기" }));
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "다시 저장" }));
    expect(await screen.findByText(/소감을 저장했습니다/)).toBeTruthy();
    expect(screen.queryByText("소감을 저장하지 못했습니다")).toBeNull();
    expect(sent()).toHaveLength(2);
    expect(router.state.location.pathname).toBe("/review");
  });

  it("그사이 이력에서 없어진 과목은 버리고 나머지 소감은 이어서 저장한다", async () => {
    const held = deferred<Response>();
    const { sent } = open("/review", { save: (request) => ((request.body as { courseCode: string }).courseCode === "X00102" ? held.promise : json(200, null)) });
    await feel("합성 웹개발", "잘 맞았어요");
    await feel("합성 통계", "보통이에요");
    held.resolve(apiError(400, "UNKNOWN_COURSE", "지금 내 이력에 없는 과목입니다."));
    expect(await screen.findByText("지금 내 이력에 없는 과목입니다.")).toBeTruthy();
    await waitFor(() => expect(sent().map((body) => body.courseCode)).toEqual(["X00102", "X00103"]));
    await waitFor(async () => expect((await row("합성 웹개발")).getByRole("button", { name: "잘 맞았어요" }).getAttribute("aria-pressed")).toBe("false"));
    expect((await row("합성 통계")).getByRole("button", { name: "보통이에요" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "다시 저장" })).toBeNull();
  });

  it("이력에서 없어진 과목의 소감은 쓰지 않는다고 알리고 지울 수 있게 한다", async () => {
    const gone = course("2026-2", "X00109", "합성 옛 과목", { status: null, credits: null, category: null, reflection: reflection() });
    const { sent } = open("/review", { courses: [...COURSES, gone] });
    const mine = await row("합성 옛 과목");
    expect(mine.getByText(/이 소감은 추천에 쓰지 않습니다/)).toBeTruthy();
    expect(mine.queryByRole("button", { name: "잘 맞았어요" })).toBeNull();
    fireEvent.click(mine.getByRole("button", { name: "합성 옛 과목 소감 지우기" }));
    expect(await screen.findByText("합성 옛 과목의 소감을 지웠습니다.")).toBeTruthy();
    expect(screen.queryByText("합성 옛 과목", { selector: "b" })).toBeNull();
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull(); // 이력에 없는 과목에는 다시 남길 수 없다
    expect(sent()).toHaveLength(1);
  });

  it("받은 것이 화면의 학생 것이 아니면 보여 주지 않고 서버의 학생을 다시 확인한다", async () => {
    const { routes, count } = open("/history");
    await screen.findByRole("heading", { level: 1, name: "내 이력" });
    const before = count("GET", "/demo/sessions/current");
    routes["GET /reflections"] = () => json(200, { studentId: "ACC-OTHER", version: 1, courses: [course("2026-2", "X00102", "합성 남의 과목")] });
    fireEvent.click(screen.getByRole("link", { name: "학기 돌아보기" }));
    expect(await screen.findByText("이수한 과목을 불러오지 못했습니다")).toBeTruthy();
    expect(screen.queryByText("합성 남의 과목")).toBeNull();
    await waitFor(() => expect(count("GET", "/demo/sessions/current")).toBeGreaterThan(before));
  });

  it("학생이 바뀌어 저장이 거절되면 서버의 학생을 다시 확인한다", async () => {
    const { count } = open("/review", { save: () => apiError(409, "STUDENT_CHANGED", "합성 학생이 바뀌었습니다.") });
    await screen.findByText("합성 웹개발", { selector: "b" });
    const before = count("GET", "/demo/sessions/current");
    await feel("합성 웹개발", "잘 맞았어요");
    await waitFor(() => expect(count("GET", "/demo/sessions/current")).toBeGreaterThan(before));
  });

  it("이력이 비어 있으면 내 이력으로 안내하고 비교를 부르지 않는다", async () => {
    const { calls } = open("/review", { courses: [] });
    const box = await screen.findByText(/아직 내 이력에 과목이 없습니다/);
    expect(within(box).getByRole("link", { name: "내 이력" }).getAttribute("href")).toBe("/history");
    expect(calls.some((call) => call.path.startsWith("/reflections/effect"))).toBe(false);
  });

  it("수강 중인 과목에도 남길 수 있고, 성적이 나온 뒤 다시 불러오라고 알린다", async () => {
    open("/review?term=2027-1");
    expect(await screen.findByText("이수 0과목 0학점 · 수강 중 1과목")).toBeTruthy();
    expect(screen.getByText(/수강 중인 과목은 성적이 나온 뒤/)).toBeTruthy();
    await feel("합성 네트워크", "잘 맞았어요");
    expect(await screen.findByText(/소감을 저장했습니다/)).toBeTruthy();
  });
});

describe("달라진 추천과 트랙 비교", () => {
  it("학기를 바꾸면 그 학기로 다시 비교한다", async () => {
    open("/review", { effect: { areas: [{ label: "총 졸업학점", before: 121, after: 118 }] } });
    expect(await screen.findByText(/^2026학년도 2학기 과목을 아직 듣는 중이고/)).toBeTruthy();
    expect(screen.getByText("121학점에서 118학점")).toBeTruthy();
    expect(screen.getByText(/순서가 바뀐 추천 과목은 아직 없습니다/)).toBeTruthy(); // 남은 학점만 달라졌어도 알린다
    fireEvent.change(screen.getByLabelText("학기"), { target: { value: "2026-1" } });
    expect(await screen.findByText(/^2026학년도 1학기 과목을 아직 듣는 중이고/)).toBeTruthy();
  });

  it("남은 학점의 변화와 앞뒤로 간 과목을 자리와 까닭으로 적는다", async () => {
    open("/review", {
      effect: {
        areas: [{ label: "제1트랙 전공 전체 학점", before: 30, after: 27 }],
        up: [change("합성 알고리즘", 4, 1, { notes: ["더 배우고 싶은 '보안'(수업목표)", "'합성 웹개발'에서 잘 맞은 과제(40%)"] }), change("합성 통계", null, 3, { reason: "미이수 과목 이력과 연결" }), change("합성 교양", 5, 4, { kind: "general", notes: ["합성 근거"] })],
        down: [change("합성 확률론", 9, null, { notes: ["'합성 웹개발'에서 힘들었던 시험(80%)"] })],
        more: 4,
      },
    });
    expect(within(await screen.findByTestId("review-areas")).getByText("30학점에서 27학점")).toBeTruthy();
    const lines = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((item) => item.textContent);
    expect(lines("앞으로 온 과목")).toEqual([
      "합성 알고리즘 전공 4번째에서 1번째로더 배우고 싶은 '보안'(수업목표) · '합성 웹개발'에서 잘 맞은 과제(40%)",
      "합성 통계 전공 3번째로 새로 나옴미이수 과목 이력과 연결",
      "합성 교양 교양 5번째에서 4번째로합성 근거",
    ]);
    expect(lines("뒤로 간 과목")).toEqual(["합성 확률론 전공 9번째에서 목록 밖으로'합성 웹개발'에서 힘들었던 시험(80%)"]);
    expect(screen.getByText("이 밖에 4과목도 바뀌었습니다.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "추천에서 과목 담기" }).getAttribute("href")).toBe("/recommendations");
  });

  it("바뀐 과목이 없으면 무엇을 적으면 되는지 알리고, 추천을 만들지 못했으면 그렇다고 적는다", async () => {
    open();
    expect(await screen.findByText(/순서가 바뀐 추천 과목은 아직 없습니다/)).toBeTruthy();
    cleanup();
    open("/review", { effect: { engineStatus: "failed", areas: [{ label: "교양 전체 학점", before: 31, after: 28 }] } });
    expect(await screen.findByText(/지금은 과목 추천을 만들지 못해/)).toBeTruthy();
    expect(screen.getByText("31학점에서 28학점")).toBeTruthy();
    expect(screen.queryByText(/순서가 바뀐 추천 과목은 아직 없습니다/)).toBeNull();
  });

  it("지금 조합과 제2트랙을 바꾸는 안을 나란히 놓고 트랙 조합의 비교로 잇는다", async () => {
    open("/review", {
      effect: {
        options: [
          option("X002", { isCurrent: true, remaining: 57, remainingChange: 0, afterPlan: 57, mood: { good: ["합성 웹개발"], bad: ["합성 통계"] }, reasons: [{ label: "진로", text: "합성 개발자" }] }),
          option("X003", { status: "conditional", checks: [{ id: "QUOTA", level: "condition", trackCode: "X003", message: "합성 선발 조건", sourceTitle: "합성 안내", sourceUrl: "https://example.ac.kr/select" }], next: [] }),
        ],
      },
    });
    const table = within(await screen.findByTestId("review-options"));
    expect(table.getAllByRole("columnheader").map((head) => head.textContent)).toEqual(["항목", "합성 X002트랙지금 조합", "합성 X003트랙"]);
    const cells = (name: string) => table.getByRole("rowheader", { name }).closest("tr")!.querySelectorAll("td");
    expect([...cells("남은 전공 학점")].map((cell) => cell.textContent)).toEqual(["57학점제2트랙에서 들은 학점 6 · 남은 전공필수 2과목", "60학점계획까지 마치면 57학점지금 조합보다 3학점 많음제2트랙에서 들은 학점 6 · 남은 전공필수 2과목"]);
    expect([...cells("소감")].map((cell) => cell.textContent)).toEqual(["잘 맞음 합성 웹개발맞지 않음 합성 통계", "이 트랙 과목의 소감 없음"]);
    expect([...cells("먼저 볼 과목")].map((cell) => cell.textContent)).toEqual(["X002 첫 과목 전공필수", "공개된 자료 없음"]);
    expect([...cells("관심과 맞는 점")].map((cell) => cell.textContent)).toEqual(["진로 합성 개발자", "목표와 관심에 바로 이어지는 항목 없음"]);
    expect(within(cells("선택 조건")[1]!).getByText(/합성 선발 조건/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "트랙 조합에서 자세히 비교" }).getAttribute("href")).toBe("/tracks?combo=X001-X003");
    expect(screen.getByText(/바꾸라고 권하는 것이 아닙니다/)).toBeTruthy();
  });

  it("소감을 남긴 과목이 어느 트랙에도 없으면 소감 줄을 빼고, 다른 트랙이 없거나 트랙을 정하지 않았으면 찾아보게 한다", async () => {
    open("/review", { effect: { options: [option("X002", { isCurrent: true })] } });
    expect(within(await screen.findByTestId("review-options")).queryByRole("rowheader", { name: "소감" })).toBeNull();
    expect(screen.getByRole("link", { name: "다른 트랙 조합 찾아보기" }).getAttribute("href")).toBe("/tracks");
    cleanup();
    open();
    expect(await screen.findByText(/아직 두 트랙을 정하지 않아/)).toBeTruthy();
    expect(screen.queryByTestId("review-options")).toBeNull();
  });

  it("비교를 불러오지 못해도 소감은 남길 수 있고, 다시 시도할 수 있다", async () => {
    const at = "/reflections/effect?term=2026-2";
    const { routes, count } = open();
    const good = routes[`GET ${at}`]!;
    routes[`GET ${at}`] = () => apiError(500, "INTERNAL_ERROR", "합성 오류");
    expect(await screen.findByText("달라진 추천을 계산하지 못했습니다")).toBeTruthy();
    await feel("합성 웹개발", "잘 맞았어요");
    expect(await screen.findByText(/소감을 저장했습니다/)).toBeTruthy();
    await waitFor(() => expect(count("GET", at)).toBe(2), { timeout: 3000 });
    const again = await screen.findByRole("button", { name: "다시 시도" });
    routes[`GET ${at}`] = good;
    fireEvent.click(again);
    expect(await screen.findByText("이 학기로 달라진 점", undefined, { timeout: 3000 })).toBeTruthy();
  });
});
