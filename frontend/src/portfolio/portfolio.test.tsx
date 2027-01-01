import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, doubleClick, json, students, type Handler } from "../test/fakeServer";
import { MAX_ENTRIES, type DoneActivity, type DoneCourse, type Group, type Portfolio, type Writing, type WritingChange } from "./portfolioApi";

/*
 * 포트폴리오 화면. 무엇을 이수로 세고 무엇이 역량의 근거인지는 서버가 정한다(tests/server/test_portfolio.py).
 * 여기서는 고른 것만 종이와 복사에 들어가는지, 적던 글을 잃지 않고 저장하는지를 확인한다. 과목, 활동, 성적은 모두 합성이다.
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
const course = (term: string, title: string, group: Group, credits = 3, fromSchool = true): DoneCourse => ({ key: `course:${term}:${title}`, term, title, credits, group, category: null, fromSchool, grade: null });
const activity = (title: string, extra: Partial<DoneActivity>): DoneActivity => ({ key: `activity:${title}`, type: "program", title, term: null, date: null, points: null, url: null, summary: null, fromSchool: false, ...extra });
const sheet: Portfolio = {
  studentId: A.studentId, version: 0, intro: "", entries: [], asOf: "2027-01-02T05:10:00+09:00", goal: "합성 서비스 기획", interests: ["데이터", "기획"],
  student: { isSynthetic: true, year: 2, graduationMonth: 202902, tracks: [{ name: "합성 가트랙", skills: ["설계", "분석"] }, { name: "합성 나트랙", skills: [] }] },
  fromSchool: true, gpa: null, earnedCredits: 19,
  terms: [
    { term: "2025-1", year: 1, major: 3, general: 6, other: 1, gpa: null },
    { term: "2025-S", year: 1, major: 0, general: 3, other: 0, gpa: null },
    { term: "2025-2", year: 1, major: 6, general: 0, other: 0, gpa: null },
  ],
  courses: [
    course("2025-1", "합성 입문", "major"), course("2025-1", "합성 글쓰기", "general"), course("2025-1", "합성 역사", "general"), course("2025-1", "합성 봉사", "other", 1, false),
    course("2025-S", "합성 계절 수업", "general"), course("2025-2", "합성 자료구조", "major"), course("2025-2", "합성 데이터", "major"),
  ],
  activities: [
    activity("합성 공모전", { type: "contest", term: "2025-2", summary: "기획을 맡음" }),
    activity("합성 특강", { date: "2025-10-02", points: 50, url: "https://example.ac.kr/program/1", fromSchool: true }),
  ],
  points: { recognized: 1200, years: [{ year: "2024", points: 0, count: 1 }, { year: "2025", points: 50, count: 2 }] },
  skills: [
    { skill: "presentation", courses: ["합성 입문", "합성 글쓰기", "합성 역사", "합성 자료구조", "합성 데이터"].map((title, index) => ({ title, basis: index === 0 ? "20%" : "수업목표" })), activities: ["합성 공모전"] },
    { skill: "research", courses: ["합성 입문", "합성 글쓰기", "합성 역사", "합성 데이터"].map((title) => ({ title, basis: "수업목표" })), activities: [] },
    { skill: "collaboration", courses: [], activities: ["합성 특강"] },
  ],
  checkedAt: "2026-12-30T10:00:00+09:00",
};
const graded = (value: Portfolio): Portfolio => ({
  ...value, gpa: 3.5, terms: value.terms.map((term) => ({ ...term, gpa: term.term === "2025-S" ? null : term.term === "2025-1" ? 3.25 : 3.75 })), courses: value.courses.map((mine) => ({ ...mine, grade: mine.fromSchool ? "A+" : null })),
});

/** 글을 저장하는 가짜 서버. 서버처럼 글의 앞뒤 빈칸을 지우고, 경험의 이름과 학기는 이력에서 채운다. */
async function open(value: Portfolio = sheet, overrides: Record<string, Handler> = {}) {
  const now = { ...value };
  const write = (change: WritingChange): Writing => {
    const known = [...now.courses, ...now.activities, ...now.entries];
    now.version += 1;
    now.intro = change.intro.trim();
    now.entries = change.entries.map(({ key, text }) => ({ key, text: text.trim(), title: known.find((row) => row.key === key)!.title, term: known.find((row) => row.key === key)!.term }));
    return { studentId: now.studentId, version: now.version, intro: now.intro, entries: now.entries };
  };
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: A }),
    "GET /students/me": () => json(200, A),
    "GET /portfolio": () => json(200, now),
    "GET /portfolio?grades=true": () => json(200, graded(now)),
    "PUT /portfolio": ({ body }) => ((body as WritingChange).expectedVersion === now.version ? json(200, write(body as WritingChange)) : apiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 수정됐습니다.")),
    ...overrides,
  });
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/portfolio"] });
  render(<RouterProvider router={router} />);
  const sent = () => server.calls.filter(({ method }) => method === "PUT").map(({ body }) => body as WritingChange & { studentId: string });
  const asked = () => server.calls.filter(({ path, method }) => method === "GET" && path.startsWith("/portfolio")).map(({ path }) => path);
  return { ...server, router, now, write, sent, asked };
}
const ready = () => screen.findByRole("button", { name: "인쇄하거나 PDF로 저장" }) as Promise<HTMLButtonElement>;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (name: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const texts = (id: string, selector: string) => [...screen.getByTestId(id).querySelectorAll(selector)].map(({ textContent }) => textContent);
const headline = () => document.querySelector(".headline")!.textContent;
const box = (name: RegExp) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
const copied = () => {
  click("글로 복사");
  return writeText.mock.calls.at(-1)![0];
};
const entries = () => within(screen.getByTestId("portfolio-entries")).getAllByRole("listitem").map((item) => [...item.querySelectorAll(":scope > :is(b, small, p)")].map(({ textContent }) => textContent));

describe("포트폴리오 한 부", () => {
  it("내 기록 메뉴에서 열고 이수 결과, 그래프, 역량의 근거, 활동, 과목을 모은다", async () => {
    const { asked } = await open();
    await ready();
    expect(within(screen.getByRole("navigation", { name: "내 기록 안의 화면" })).getByRole("link", { name: "포트폴리오" }).getAttribute("aria-current")).toBe("page");
    await waitFor(() => expect(headline()).toBe("지금까지 19학점과 활동 2개를 쌓았어요"));
    expect(document.querySelector(".resume-head")!.textContent).toBe("이름합성 가트랙, 합성 나트랙 · 2학년 · 2029년 2월 졸업 예정합성 서비스 기획관심 분야 데이터, 기획");
    expect(texts("portfolio-tiles", "div")).toEqual(["취득 학점19학점", "전공9학점", "비교과 졸업 인정1,200pt", "활동과 자격2개"]);

    const bars = (name: string) => [...screen.getByRole("list", { name }).children].map(({ textContent }) => textContent);
    expect(bars("학기마다 이수한 학점")).toEqual(["1학년 1학기10학점전공 3학점, 교양 6학점, 그 밖 1학점", "1학년 하계 계절학기3학점교양 3학점", "1학년 2학기6학점전공 6학점"]);
    expect(bars("해마다 받은 비교과 포인트")).toEqual(["2024년0pt활동 1개", "2025년50pt활동 2개"]);
    expect([...document.querySelectorAll(".bar-legend")].map(({ textContent }) => textContent)).toEqual(["전공교양그 밖"]); // 한 가지만 그린 그래프에는 범례가 없다
    // 막대의 길이는 값에 비례한다. 가장 긴 줄에는 남는 칸이 없다.
    const widths = [...screen.getByRole("list", { name: "학기마다 이수한 학점" }).querySelectorAll(".bar")].map((bar) => [...bar.children].map((part) => [(part as HTMLElement).dataset.part, (part as HTMLElement).style.flexGrow]));
    expect(widths).toEqual([[["major", "3"], ["general", "6"], ["other", "1"]], [["general", "3"], ["rest", "7"]], [["major", "6"], ["rest", "4"]]]);

    expect(texts("portfolio-skills", "tr")).toEqual([
      "합성 가트랙설계, 분석", // 안내에 역량이 없는 트랙은 줄을 만들지 않는다
      "발표수업: 합성 입문(평가의 20%), 합성 글쓰기(수업목표), 합성 역사(수업목표), 합성 자료구조(수업목표) 외 1과목활동: 합성 공모전",
      "자료 조사수업: 합성 입문(수업목표), 합성 글쓰기(수업목표), 합성 역사(수업목표), 합성 데이터(수업목표)",
      "협업활동: 합성 특강",
    ]);
    expect(screen.getByText(/능력을 평가한 값이 아닙니다/)).toBeTruthy();
    expect(texts("portfolio-activities", "li")).toEqual(["합성 공모전공모전·대회 · 2025년 2학기기획을 맡음", "합성 특강비교과 · 2025년 10월 · 50pt"]);
    expect(screen.getByRole("link", { name: "합성 특강" }).getAttribute("href")).toBe("https://example.ac.kr/program/1");
    expect(texts("portfolio-courses", "tr")).toEqual(["1학년 1학기 10학점합성 입문, 합성 글쓰기, 합성 역사, 합성 봉사", "1학년 하계 계절학기 3학점합성 계절 수업", "1학년 2학기 6학점합성 자료구조, 합성 데이터"]);
    expect(screen.getByTestId("portfolio-source").textContent).toBe("이수 과목과 활동 9개 가운데 7개는 2026-12-30에 학교 화면에서 불러온 기록이고, 나머지는 직접 적었습니다. 트랙 fit에서 2027-01-02에 만들었습니다.");
    expect(screen.queryByText("평균평점")).toBeNull();
    expect(asked()).toEqual(["/portfolio"]); // 성적은 달라고 하지 않는다
  });

  it("성적은 넣겠다고 할 때만 불러오고, 다시 불러오는 동안에는 인쇄하지 않는다", async () => {
    const wait = deferred<Response>();
    const { asked } = await open(sheet, { "GET /portfolio?grades=true": () => wait.promise });
    const button = await ready();
    fireEvent.click(box(/성적 넣기/));
    expect(button.disabled).toBe(true);
    await act(async () => wait.resolve(json(200, graded(sheet))));
    expect(asked()).toEqual(["/portfolio", "/portfolio?grades=true"]);
    expect(texts("portfolio-tiles", "div")).toContain("평균평점3.50/ 4.50");
    expect([...screen.getByRole("list", { name: "학기별 평균평점" }).children].map(({ textContent }) => textContent)).toEqual(["1학년 1학기3.251-1", "1학년 2학기3.751-2"]);
    expect(texts("portfolio-courses", "td")[0]).toBe("합성 입문 (A+), 합성 글쓰기 (A+), 합성 역사 (A+), 합성 봉사");
    expect(copied()).toContain("- 1학년 2학기 6학점, 평점 3.75\n");
    fireEvent.click(button);
    expect(print).toHaveBeenCalledTimes(1);
    fireEvent.click(box(/성적 넣기/));
    await waitFor(() => expect(screen.queryByText("평균평점")).toBeNull());
    expect(copied()).not.toMatch(/평점|A\+/);
  });

  it("고른 것만 화면과 복사에 넣고, 이름과 연락처는 이 화면에만 둔다", async () => {
    const { calls } = await open();
    await ready();
    expect(copied()).toBe([
      "합성 가트랙, 합성 나트랙 · 2학년 · 2029년 2월 졸업 예정", "목표: 합성 서비스 기획", "관심 분야: 데이터, 기획", "",
      "■ 이수 결과", "취득 학점 19학점, 전공 9학점, 비교과 졸업 인정 1,200pt, 활동과 자격 2개", "- 1학년 1학기 10학점", "- 1학년 하계 계절학기 3학점", "- 1학년 2학기 6학점", "",
      "■ 역량과 근거", "- 합성 가트랙", "  설계, 분석", "- 발표", "  수업: 합성 입문(평가의 20%), 합성 글쓰기(수업목표), 합성 역사(수업목표), 합성 자료구조(수업목표) 외 1과목", "  활동: 합성 공모전",
      "- 자료 조사", "  수업: 합성 입문(수업목표), 합성 글쓰기(수업목표), 합성 역사(수업목표), 합성 데이터(수업목표)", "- 협업", "  활동: 합성 특강", "",
      "■ 활동과 자격", "- 합성 공모전 (공모전·대회 · 2025년 2학기): 기획을 맡음", "- 합성 특강 (비교과 · 2025년 10월 · 50pt)", "",
      "■ 이수 과목", "- 1학년 1학기 10학점: 합성 입문, 합성 글쓰기, 합성 역사, 합성 봉사", "- 1학년 하계 계절학기 3학점: 합성 계절 수업", "- 1학년 2학기 6학점: 합성 자료구조, 합성 데이터", "",
      "이수 과목과 활동 9개 가운데 7개는 2026-12-30에 학교 화면에서 불러온 기록이고, 나머지는 직접 적었습니다.",
    ].join("\n"));

    type("이름", " 홍길동 ");
    type("연락처", "hong@example.com");
    const scope = screen.getByRole("combobox", { name: "이수 과목" });
    fireEvent.change(scope, { target: { value: "major" } });
    fireEvent.click(box(/활동 목록 넣기/));
    expect(document.querySelector(".resume-head")!.textContent).toMatch(/^홍길동hong@example\.com/);
    expect(texts("portfolio-courses", "tr")).toEqual(["1학년 1학기 3학점합성 입문", "1학년 2학기 6학점합성 자료구조, 합성 데이터"]);
    expect(screen.getByRole("heading", { name: "전공 과목" })).toBeTruthy();
    expect(screen.queryByTestId("portfolio-activities")).toBeNull();
    const text = copied();
    expect(text).toMatch(/^홍길동\nhong@example\.com\n/);
    expect(text).toContain("■ 전공 과목\n- 1학년 1학기 3학점: 합성 입문\n");
    expect(text).not.toContain("■ 활동과 자격");
    fireEvent.change(scope, { target: { value: "none" } });
    expect(screen.queryByTestId("portfolio-courses")).toBeNull();
    expect(copied()).not.toContain("과목\n- 1학년");
    click("소개 쓰기");
    type("나를 소개하는 글", "안녕하세요");
    click("소개 저장");
    await screen.findByRole("button", { name: "소개 고치기" });
    expect(JSON.stringify(calls)).not.toMatch(/홍길동|hong@/);
  });

  it("직접 적은 이력에는 성적을 묻지 않고, 모르는 값은 적지 않는다", async () => {
    await open({
      ...sheet, goal: null, interests: [], fromSchool: false, checkedAt: null, points: null, skills: [], student: { isSynthetic: false, year: null, graduationMonth: null, tracks: [] },
      earnedCredits: 0, terms: [], courses: [], activities: [activity("합성 자격증", { type: "certificate" })],
    });
    await ready();
    await waitFor(() => expect(headline()).toBe("지금까지 활동 1개를 쌓았어요"));
    expect(screen.queryByRole("checkbox", { name: /성적/ })).toBeNull();
    expect(texts("portfolio-tiles", "div")).toEqual(["활동과 자격1개"]);
    expect(texts("portfolio-activities", "li")).toEqual(["합성 자격증자격증"]);
    expect(screen.queryByTestId("portfolio-skills")).toBeNull();
    expect(document.querySelector(".figures")!.childElementCount).toBe(0);
    expect(screen.getByTestId("portfolio-source").textContent).toMatch(/^이수 과목과 활동은 직접 적은 기록입니다\./);
  });

  it("이력이 비어 있으면 어디에서 채우는지 알리고, 불러오지 못하면 다시 시도한다", async () => {
    const { routes } = await open({ ...sheet, courses: [], activities: [] }, { "GET /portfolio": () => apiError(500, "INTERNAL_ERROR", "잠시 뒤 다시 시도하세요.") });
    expect((await screen.findByRole("alert")).textContent).toContain("이수 결과와 활동을 불러오지 못했습니다");
    routes["GET /portfolio"] = () => json(200, { ...sheet, courses: [], activities: [] });
    click("다시 시도");
    expect(within((await screen.findByText(/아직 내 이력에/)).closest("p")!).getByRole("link", { name: "내 이력" }).getAttribute("href")).toBe("/history");
    expect(screen.queryByRole("button", { name: /인쇄/ })).toBeNull();
  });
});

describe("내가 쓰는 글", () => {
  it("소개와 경험을 적고, 고치고, 차례를 바꾸고, 뺀다", async () => {
    const { sent } = await open();
    await ready();
    for (const name of ["소개", "대표 경험"]) expect(screen.getByRole("region", { name }).className).toBe("no-print"); // 아직 쓰지 않은 칸은 종이에 나오지 않는다
    click("소개 쓰기");
    expect(document.activeElement).toBe(screen.getByLabelText("나를 소개하는 글"));
    expect((screen.getByRole("button", { name: "소개 저장" }) as HTMLButtonElement).disabled).toBe(true);
    type("나를 소개하는 글", " 기획을 좋아합니다. ");
    doubleClick(screen.getByRole("button", { name: "소개 저장" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "소개 고치기" })));
    expect(screen.getByText("기획을 좋아합니다.").className).toBe("resume-text");
    expect(screen.getByRole("region", { name: "소개" }).className).toBe("");

    click("경험 더하기");
    const pick = screen.getByLabelText("어떤 경험인가요?") as HTMLSelectElement;
    expect([...pick.querySelectorAll("optgroup")].map((group) => [group.label, ...[...group.children].map(({ textContent }) => textContent)])).toEqual([
      ["활동과 자격", "합성 공모전 (공모전·대회 · 2025년 2학기)", "합성 특강 (비교과 · 2025년 10월 · 50pt)"],
      ["전공 과목", "합성 데이터 (2025년 2학기)", "합성 자료구조 (2025년 2학기)", "합성 입문 (2025년 1학기)"],
      ["교양과 그 밖의 과목", "합성 계절 수업 (2025년 하계 계절학기)", "합성 봉사 (2025년 1학기)", "합성 역사 (2025년 1학기)", "합성 글쓰기 (2025년 1학기)"],
    ]);
    fireEvent.change(pick, { target: { value: "activity:합성 공모전" } });
    type("한 일과 배운 것", "기획을 맡았다.");
    click("경험 넣기");
    await screen.findByTestId("portfolio-entries");
    click("경험 더하기");
    expect(screen.queryByRole("option", { name: /합성 공모전/ })).toBeNull(); // 이미 넣은 기록은 다시 고르지 않는다
    expect((screen.getByLabelText("어떤 경험인가요?") as HTMLSelectElement).value).toBe("");
    type("어떤 경험인가요?", "course:2025-1:합성 봉사");
    click("경험 넣기"); // 글은 나중에 써도 된다
    await waitFor(() => expect(entries()).toEqual([["합성 공모전", "공모전·대회 · 2025년 2학기 · 직접 적은 기록", "기획을 맡았다."], ["합성 봉사", "2025년 1학기 · 수업 · 직접 적은 기록"]]));
    expect(copied()).toContain("■ 소개\n기획을 좋아합니다.\n\n■ 대표 경험\n- 합성 공모전 (공모전·대회 · 2025년 2학기 · 직접 적은 기록)\n기획을 맡았다.\n- 합성 봉사 (2025년 1학기 · 수업 · 직접 적은 기록)\n\n■ 이수 결과");

    click("합성 봉사 글 쓰기");
    type("합성 봉사에서 한 일과 배운 것", "매주 가르쳤다.");
    click("글 저장");
    await screen.findByRole("button", { name: "합성 봉사 글 고치기" });
    expect([screen.queryByRole("button", { name: "합성 공모전 위로" }), screen.queryByRole("button", { name: "합성 봉사 아래로" })]).toEqual([null, null]);
    click("합성 봉사 위로");
    await waitFor(() => expect(entries().map(([title]) => title)).toEqual(["합성 봉사", "합성 공모전"]));
    click("합성 봉사 아래로");
    await waitFor(() => expect(entries().map(([title]) => title)).toEqual(["합성 공모전", "합성 봉사"]));
    click("합성 공모전 빼기");
    await waitFor(() => expect(entries()).toEqual([["합성 봉사", "2025년 1학기 · 수업 · 직접 적은 기록", "매주 가르쳤다."]]));
    const [first, last] = [sent()[0], sent().at(-1)];
    expect(first).toEqual({ studentId: A.studentId, expectedVersion: 0, intro: " 기획을 좋아합니다. ", entries: [] });
    expect(last).toEqual({ studentId: A.studentId, expectedVersion: 6, intro: "기획을 좋아합니다.", entries: [{ key: "course:2025-1:합성 봉사", text: "매주 가르쳤다." }] });
    expect(sent()).toHaveLength(7); // 두 번 눌러도 한 번만 보낸다
  });

  it("저장하지 못하면 누른 자리에서 알리고 적던 글을 남긴다. 다른 곳에서 먼저 고쳤으면 최신 내용을 불러온 뒤 저장한다", async () => {
    const { routes, now, write, sent } = await open({ ...sheet, version: 1, intro: "처음 글" });
    const put = routes["PUT /portfolio"]!;
    await ready();
    click("소개 고치기");
    type("나를 소개하는 글", "고친 글");
    routes["PUT /portfolio"] = () => apiError(500, "INTERNAL_ERROR", "잠시 뒤 다시 시도하세요.");
    click("소개 저장");
    const alert = await within(screen.getByRole("region", { name: "소개" })).findByRole("alert");
    expect(alert.textContent).toContain("저장하지 못했습니다");
    expect(within(alert).queryByRole("button")).toBeNull();

    routes["PUT /portfolio"] = put;
    write({ expectedVersion: 1, intro: "다른 화면의 글", entries: [{ key: "activity:합성 특강", text: "" }] });
    click("소개 저장");
    fireEvent.click(await screen.findByRole("button", { name: "최신 내용 불러오기" }));
    expect(screen.queryByRole("alert")).toBeNull();
    await screen.findByTestId("portfolio-entries");
    expect((screen.getByLabelText("나를 소개하는 글") as HTMLTextAreaElement).value).toBe("고친 글");
    expect(screen.getByText("다른 화면의 글").className).toBe("resume-text print-only"); // 저장하기 전에는 종이에 저장된 글이 나온다
    click("소개 저장");
    await screen.findByText("고친 글");
    expect(now).toMatchObject({ version: 3, intro: "고친 글", entries: [{ title: "합성 특강" }] });
    expect(sent().map(({ expectedVersion }) => expectedVersion)).toEqual([1, 1, 2]);

    write({ expectedVersion: 3, intro: "또 다른 글", entries: now.entries });
    click("합성 특강 빼기");
    fireEvent.click(await within(screen.getByTestId("portfolio-entries")).findByRole("button", { name: "최신 내용 불러오기" }));
    await screen.findByText("또 다른 글"); // 여기에서 저장했던 글보다 새로운 글을 보여 준다
  });

  it("고르는 사이 이력에서 없어진 기록은 다시 고르게 하고, 적던 글은 남긴다", async () => {
    const { now, routes } = await open();
    const put = routes["PUT /portfolio"]!;
    await ready();
    click("경험 더하기");
    type("어떤 경험인가요?", "activity:합성 공모전");
    type("한 일과 배운 것", "기획을 맡았다.");
    now.activities = now.activities.slice(1);
    routes["PUT /portfolio"] = () => apiError(400, "UNKNOWN_RECORD", "지금 내 이력에 없는 기록입니다.");
    click("경험 넣기");
    fireEvent.click(await screen.findByRole("button", { name: "최신 내용 불러오기" }));
    await waitFor(() => expect(screen.queryByRole("option", { name: /합성 공모전/ })).toBeNull());
    expect((screen.getByLabelText("한 일과 배운 것") as HTMLTextAreaElement).value).toBe("기획을 맡았다.");
    expect((screen.getByRole("button", { name: "경험 넣기" }) as HTMLButtonElement).disabled).toBe(true);
    routes["PUT /portfolio"] = put;
    type("어떤 경험인가요?", "activity:합성 특강");
    click("경험 넣기");
    await waitFor(() => expect(entries()).toEqual([["합성 특강", "비교과 · 2025년 10월 · 50pt · 학교 비교과 기록", "기획을 맡았다."]]));
  });

  it("이력에서 없어진 기록의 글은 지울 때까지 보여 주되 종이와 복사에서는 뺀다", async () => {
    const gone = { key: "course:2024-2:합성 옛 과목", title: "합성 옛 과목", term: "2024-2", text: "예전에 쓴 글" };
    const { now } = await open({ ...sheet, version: 4, entries: [gone, { key: "course:2025-2:합성 데이터", title: "합성 데이터", term: "2025-2", text: "" }] });
    await ready();
    expect(entries()).toEqual([["합성 옛 과목", "지금 내 이력에 이수한 기록이 없어 인쇄와 복사에서 빠집니다.", "예전에 쓴 글"], ["합성 데이터", "2025년 2학기 · 수업 · 학교 성적 기록"]]);
    expect(within(screen.getByTestId("portfolio-entries")).getAllByRole("listitem").map(({ className }) => className)).toEqual(["no-print", ""]);
    expect(copied()).not.toContain("옛 과목");
    click("합성 데이터 빼기");
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(screen.getByRole("region", { name: "대표 경험" }).className).toBe("no-print"); // 실을 경험이 없으면 제목도 나오지 않는다
    expect(copied()).not.toContain("대표 경험");
    click("합성 옛 과목 빼기");
    await waitFor(() => expect(screen.queryByTestId("portfolio-entries")).toBeNull());
    expect(now.entries).toEqual([]);
  });

  it("적던 글이 있으면 떠나기 전에 묻고, 성적을 불러오지 못해도 글을 잃지 않는다", async () => {
    const { router, routes } = await open(sheet, { "GET /portfolio?grades=true": () => apiError(500, "INTERNAL_ERROR", "잠시 뒤 다시 시도하세요.") });
    await ready();
    click("소개 쓰기");
    await act(() => router.navigate("/history"));
    expect(router.state.location.pathname).toBe("/history"); // 아직 적은 것이 없으면 묻지 않는다
    await act(() => router.navigate("/portfolio"));
    await ready();
    click("소개 쓰기");
    type("나를 소개하는 글", "적던 글");
    fireEvent.click(box(/성적 넣기/));
    await screen.findByText("이수 결과와 활동을 불러오지 못했습니다");
    expect((screen.getByLabelText("나를 소개하는 글") as HTMLTextAreaElement).value).toBe("적던 글");
    expect((await ready()).disabled).toBe(true); // 성적을 넣겠다고 했는데 아직 없으니 인쇄하지 않는다
    routes["GET /portfolio?grades=true"] = () => json(200, graded(sheet));
    click("다시 시도");
    await screen.findByText("평균평점");
    await act(() => router.navigate("/history"));
    expect(screen.getByRole("alertdialog", { name: "저장하지 않은 변경" })).toBeTruthy();
    click("여기 남기");
    click("닫기");
    await act(() => router.navigate("/history"));
    expect(router.state.location.pathname).toBe("/history");
  });

  it(`경험은 ${MAX_ENTRIES}개까지 넣는다`, async () => {
    const many = Array.from({ length: MAX_ENTRIES }, (_, index) => course("2025-2", `합성 과목 ${index}`, "major"));
    await open({ ...sheet, courses: many, entries: many.map(({ key, title, term }) => ({ key, title, term, text: "" })) });
    await ready();
    expect(screen.queryByRole("button", { name: "경험 더하기" })).toBeNull();
    expect(screen.getByText(`경험은 ${MAX_ENTRIES}개까지 넣을 수 있습니다.`)).toBeTruthy();
  });
});
