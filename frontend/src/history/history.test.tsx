import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, doubleClick, json, students, type Handler } from "../test/fakeServer";
import { checkRows, csvSample, decodeCsv, parseHistoryCsv, type CsvRow } from "./csv";
import type { History, HistoryChange } from "./historyApi";
import { fromHistory, historyChanges, putEntry, rebaseHistory, removeEntry, toChange } from "./historyDraft";
import { activityForm, courseForm, emptyActivity, emptyCourse, interestsProblem, parseActivity, parseCourse, parseInterests, type CourseValue } from "./records";

/*
 * 이력 API는 지금 서버에 없다(재겸 W2-JG-02 전). 아래 가짜 서버는 제안 계약(historyApi.ts)을 흉내 낸 합성 fixture이며,
 * 실제 서버·DB에서 저장된다는 근거가 아니다. 실제 서버 결과는 E2E와 보고서에 따로 적는다.
 */

afterEach(cleanup);

const A = students.noGoal;
const B = students.withGoal;
const HEADER = "학기,과목코드,과목명,학점,이수구분,트랙,상태";

const course = (value: Partial<CourseValue> = {}): CourseValue => ({
  term: "2026-1",
  courseCode: "SYN-HIST-101",
  title: "합성 교양 글쓰기",
  credits: 3,
  category: "liberal_required",
  trackSlot: null,
  status: "completed",
  ...value,
});

describe("이력 값 검사 (W2-GH-01)", () => {
  it("올바른 과목 이력은 그대로 읽고, 비운 이수구분·트랙은 추측하지 않고 미확인(null)으로 둔다", () => {
    const form = { ...emptyCourse, term: " 2026-1 ", courseCode: "SYN-HIST-101", title: "합성 교양 글쓰기", credits: "1.5" };
    expect(parseCourse(form).value).toEqual(course({ credits: 1.5, category: null }));
    expect(parseCourse(courseForm(course())).value).toEqual(course());
  });

  it.each([
    ["term", "", "학기를 입력하세요."],
    ["term", "2026-3", "하계는 2026-S"],
    ["term", "2027-1", "로드맵에 계획으로 넣으세요"],
    ["courseCode", "", "과목코드를 입력하세요."],
    ["courseCode", "HS 101", "띄어쓰기 없이"],
    ["title", " ", "과목명을 입력하세요."],
    ["credits", "세 개", "0.5 단위 숫자"],
    ["credits", "-3", "0.5 단위 숫자"],
    ["credits", "2.7", "0.5 단위 숫자"],
    ["category", "전공", "전공기초·전공필수·전공선택·필수교양·선택필수교양·일반교양·일반선택"],
    ["trackSlot", "3", "1 또는 2"],
    ["status", "", "이수·수강 중·미이수·취소"],
  ] as const)("과목 %s=%j → %s", (field, value, message) => {
    const parsed = parseCourse({ ...courseForm(course()), [field]: value });
    expect(parsed.value).toBeNull();
    expect(parsed.problems?.[field]).toContain(message);
  });

  it("교양 과목에 트랙을 적으면 고치게 한다", () => {
    expect(parseCourse({ ...courseForm(course()), trackSlot: "1" }).problems?.trackSlot).toContain("교양과 일반선택 과목은 트랙을 비워 두세요");
  });

  it("활동은 이름만 있어도 되고, 역량을 고르지 않으면 수준도 남기지 않는다", () => {
    expect(parseActivity({ ...emptyActivity, title: "합성 학술 동아리" }).value).toEqual({
      type: "club",
      title: "합성 학술 동아리",
      term: null,
      url: null,
      summary: null,
      skill: null,
      level: null,
    });
    const portfolio = { ...emptyActivity, type: "portfolio", title: "합성 포트폴리오" };
    expect(parseActivity(portfolio).problems?.url).toContain("링크나 요약 중 하나");
    expect(parseActivity({ ...portfolio, url: "javascript:alert(1)" }).problems?.url).toContain("https://");
    // 서버는 https만 받는다. http 링크 하나 때문에 이력 전체가 거부되지 않게 입력할 때 알린다.
    expect(parseActivity({ ...portfolio, url: "http://example.com/p" }).problems?.url).toContain("https://");
    expect(parseActivity({ ...portfolio, url: `https://example.com/${"a".repeat(2000)}` }).problems?.url).toContain("2000자");
    expect(parseActivity({ ...portfolio, url: " HTTPS://Example.com/내 자료 " }).value!.url).toBe("https://example.com/%EB%82%B4%20%EC%9E%90%EB%A3%8C");
    const parsed = parseActivity({ ...portfolio, url: "https://example.com/p", skill: "portfolio", level: "needs-practice" }).value!;
    expect(parsed).toMatchObject({ skill: "portfolio", level: "needs-practice" });
    expect(parseActivity(activityForm(parsed)).value).toEqual(parsed);
  });
});

describe("이력 CSV 해석 (W2-GH-01)", () => {
  const parse = (body: string, header = HEADER) => parseHistoryCsv(`${header}\r\n${body}`, A.studentId);

  it("양식 예시는 오류 없이 읽힌다", () => {
    const { rows, ignoredColumns } = parseHistoryCsv(csvSample, A.studentId);
    expect(checkRows(rows, []).map((check) => check.kind)).toEqual(["new", "new", "new"]);
    expect(ignoredColumns).toEqual([]);
  });

  it("따옴표 안의 쉼표·줄바꿈·겹따옴표를 읽고, 빈 줄은 건너뛰며, 원본 줄 번호를 지킨다", () => {
    const { rows } = parse('2026-1,C1,"글쓰기, ""심화""\n과정",3,교선,,이수\r\n,,,,,,\r\n\r\n2026-2,C2,실습,2,전필,제1트랙,수강중\r\n');
    expect(rows.map((row) => [row.line, row.form.title, row.form.category, row.form.trackSlot, row.form.status])).toEqual([
      [2, '글쓰기, "심화"\n과정', "liberal_elective", "", "completed"],
      [6, "실습", "major_required", "1", "registered"],
    ]);
  });

  it("열 순서가 달라도 이름으로 읽고, 모르는 열은 이름만 알리고 값은 버린다", () => {
    const file = parse("이수,3,합성 과목,C1,2026-1,,A+,홍길동", "상태,학점,과목명,과목코드,학기,이수구분,성적,트랙").rows[0];
    expect(file.form.title).toBe("합성 과목");
    const extra = parse("2026-1,C1,합성 과목,3,,,이수,A+,010-0000-0000", `${HEADER},성적,연락처`);
    expect(extra.ignoredColumns).toEqual(["성적", "연락처"]);
    expect(JSON.stringify(extra.rows)).not.toMatch(/A\+|010/);
  });

  it("UTF-8(BOM 포함)과 엑셀 기본값 CP949를 읽는다", () => {
    const utf8 = decodeCsv(new TextEncoder().encode(`\uFEFF${csvSample}`));
    expect(utf8.encoding).toBe("UTF-8");
    expect(parseHistoryCsv(utf8.text, A.studentId).rows).toHaveLength(3);
    const cp949 = "x9Cx4iyw+rjxxNq15Syw+rjxuO0sx9DBoSzAzLz2sbi60CzGrreiLLvzxcINCjIwMjYtMSxTWU4tSElTVC0xMDEsx9W8uiCxs77nILHbvrKx4iwzLLGzvufHyrz2LCzAzLz2DQo=";
    const decoded = decodeCsv(Uint8Array.from(atob(cp949), (char) => char.charCodeAt(0)));
    expect(decoded.encoding).toBe("CP949");
    expect(parseCourse(parseHistoryCsv(decoded.text, A.studentId).rows[0].form).value).toEqual(course());
  });

  it.each([
    ["손상·다른 형식", () => decodeCsv(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0xff, 0xfe, 0])), "CSV로 읽을 수 없는 파일"],
    ["1MB 초과", () => decodeCsv(new Uint8Array(1024 * 1024 + 1)), "1MB보다 큽니다"],
    ["빈 파일", () => parseHistoryCsv("", A.studentId), "빈 파일"],
    ["열 이름 없음", () => parseHistoryCsv("2026-1,C1,과목,3,,,이수", A.studentId), "없는 열: 학기, 과목코드"],
    ["열 이름만 있음", () => parse(""), "이력이 없습니다"],
    ["닫히지 않은 따옴표", () => parse('2026-1,C1,"과목,3,,,이수\r\n2026-1,C2,과목,3,,,이수'), "2번째 줄의 큰따옴표가 닫히지 않아"],
    ["행이 너무 많음", () => parse(Array.from({ length: 501 }, (_, i) => `2026-1,C${i},과목,3,,,이수`).join("\r\n")), "500행까지"],
  ])("%s 파일은 이유를 알리고 읽지 않는다", (_, read, message) => {
    expect(read).toThrow(message);
  });

  it("학생ID가 지금 학생과 다르면 파일 전체를 막고, 다른 학생의 ID는 화면 문구에 적지 않는다", () => {
    const header = `학생ID,${HEADER}`;
    expect(parse(`${A.studentId},2026-1,C1,과목,3,,,이수`, header).rows).toHaveLength(1);
    const wrong = () => parse(`${A.studentId},2026-1,C1,과목,3,,,이수\r\nOTHER-STUDENT,2026-1,C2,과목,3,,,이수`, header);
    expect(wrong).toThrow("3번째 줄");
    expect(wrong).not.toThrow("OTHER-STUDENT");
    expect(() => parse(",2026-1,C1,과목,3,,,이수", header)).toThrow("비어 있어");
  });

  const row = (line: number, value: Partial<CourseValue>, shifted = false): CsvRow => ({ line, form: courseForm(course(value)), shifted });

  it("저장된 이력·파일 안의 다른 행과 견줘 새 이력·변경·같음·중복·선택 필요를 나눈다", () => {
    const existing = [course({ courseCode: "SAVED" }), course({ courseCode: "CHANGED", status: "registered" }), course({ courseCode: "RETAKE", term: "2025-2" })];
    const checks = checkRows(
      [
        row(2, { courseCode: "saved" }), // 과목코드는 대소문자를 가리지 않는다. 값(코드 표기)이 달라 변경으로 보여 준다
        row(3, { courseCode: "SAVED" }),
        row(4, { courseCode: "CHANGED" }),
        row(5, { courseCode: "RETAKE" }),
        row(6, { courseCode: "TWICE" }),
        row(7, { courseCode: "TWICE" }),
      ],
      existing,
    );
    expect(checks.map((check) => check.kind)).toEqual(["choose", "choose", "update", "new", "new", "repeat"]);
    expect(checkRows([row(3, { courseCode: "SAVED" })], existing)[0].kind).toBe("same");
    expect(checks[2].message).toContain("상태 수강 중 → 이수");
    expect(checks[3].message).toContain("다른 학기(2025-2)");
    expect(checks[5].message).toContain("6번째 줄과 같은 내용");
  });

  it("같은 과목·학기의 값이 파일 안에서 서로 다르면 자동으로 고르지 않는다", () => {
    const checks = checkRows([row(2, { credits: 3 }), row(3, { credits: 2 })], []);
    expect(checks.map((check) => check.kind)).toEqual(["choose", "choose"]);
    expect(checks[0].message).toContain("3번째 줄");
  });

  it("열이 밀린 행은 값이 맞아 보여도 학생이 확인하기 전에는 가져올 수 없다", () => {
    const { rows } = parse("2026-1,C1,합성 과목,3,,,이수,밀린값");
    expect(rows[0].shifted).toBe(true);
    expect(checkRows(rows, [])[0]).toMatchObject({ kind: "invalid", value: null });
  });
});

const savedHistory = (change: Partial<History> = {}): History => ({
  studentId: A.studentId,
  version: 3,
  goal: null,
  interests: [],
  courses: [{ recordId: "R1", recognitionStatus: "approved", ...course() }],
  activities: [],
  ...change,
});

describe("이력 편집본 (W2-GH-01)", () => {
  it("인정 상태는 보내지 않고, 기존 기록은 recordId를 유지한다", () => {
    const saved = savedHistory();
    const draft = fromHistory(saved);
    expect(historyChanges(draft, saved).dirty).toBe(false);
    draft.courses = putEntry(draft.courses, course({ courseCode: "NEW" }));
    const change = toChange(draft);
    expect(change).toMatchObject({ expectedVersion: 3, goal: null, courses: [{ recordId: "R1" }, { courseCode: "NEW" }] });
    expect("recordId" in change.courses[1]).toBe(false);
    expect(JSON.stringify(change)).not.toContain("recognitionStatus");
  });

  it("409 뒤 다시 적용: 내가 바꾼 것만 올리고, 사라진 기록과 이미 있는 기록은 뺀다", () => {
    const before = savedHistory({
      courses: ["R1", "R2", "R3"].map((recordId, i) => ({ recordId, recognitionStatus: "needs_review", ...course({ courseCode: `C${i + 1}` }) })),
    });
    let draft = { ...fromHistory(before), goal: "내 목표" };
    draft = { ...draft, courses: removeEntry(putEntry(draft.courses, course({ courseCode: "C1", credits: 2 }), "R1"), "R2") };
    draft.courses = putEntry(putEntry(draft.courses, course({ courseCode: "SAME" })), course({ courseCode: "DIFF" }));
    // 다른 탭: R2를 지우고, SAME을 같은 값으로·DIFF를 다른 값으로 넣고, 관심 분야를 적었다.
    const latest = savedHistory({
      version: 4,
      interests: ["사용자 조사"],
      courses: [
        before.courses[0],
        before.courses[2],
        { recordId: "R8", recognitionStatus: "needs_review", ...course({ courseCode: "SAME" }) },
        { recordId: "R9", recognitionStatus: "needs_review", ...course({ courseCode: "DIFF", credits: 1 }) },
      ],
    });
    const result = rebaseHistory(draft, before, latest);
    expect([result.dropped, result.skipped]).toEqual([1, 1]);
    expect(result.draft).toMatchObject({ baseVersion: 4, goal: "내 목표", interests: ["사용자 조사"] });
    const change = toChange(result.draft);
    expect(change.courses.map((c) => [c.recordId, c.courseCode, c.credits])).toEqual([
      ["R1", "C1", 2],
      ["R3", "C3", 3],
      ["R8", "SAME", 3],
      ["R9", "DIFF", 3],
    ]);
  });
});

let nextId = 1;

/** 재겸 계약(week2-v1)을 흉내 낸 가짜 서버. 학생별로 따로 저장하고, 보낸 학생과 version을 확인한다. */
function historyServer(initial: Partial<History> = {}, overrides: Record<string, Handler> = {}) {
  const box = { current: A };
  const empty = (studentId: string): History => ({ studentId, version: 0, goal: null, interests: [], courses: [], activities: [] });
  const stores: Record<string, History> = { [A.studentId]: { ...empty(A.studentId), ...initial }, [B.studentId]: empty(B.studentId) };
  const save: Handler = ({ body }) => {
    const change = body as HistoryChange & { studentId?: string };
    const current = stores[box.current.studentId];
    if (change.studentId !== current.studentId) return apiError(409, "STUDENT_CHANGED", "다른 창에서 학생이 바뀌었습니다.");
    if (change.expectedVersion !== current.version) {
      return json(409, { code: "VERSION_CONFLICT", message: "다른 곳에서 먼저 수정됐습니다.", requestId: "req-409", details: { currentVersion: current.version } });
    }
    stores[box.current.studentId] = {
      studentId: current.studentId,
      version: current.version + 1,
      goal: change.goal,
      interests: change.interests,
      courses: change.courses.map((c) => ({ ...c, recordId: c.recordId ?? `R-${nextId++}`, recognitionStatus: "needs_review" })),
      activities: change.activities.map((a) => ({ ...a, recordId: a.recordId ?? `R-${nextId++}` })),
    };
    return json(200, stores[box.current.studentId]);
  };
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: box.current, scopeId: "scope-1" }),
    "GET /demo/students": () => json(200, [A, B]),
    "GET /history": () => json(200, stores[box.current.studentId]),
    "PATCH /history": save,
    ...overrides,
  });
  return { ...server, box, stores, save, patches: () => server.calls.filter((c) => c.method === "PATCH").map((c) => c.body as HistoryChange) };
}

function open(server: ReturnType<typeof createFakeServer>) {
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/history"] });
  render(<RouterProvider router={router} />);
  return router;
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const ready = () => screen.findByTestId("history");
const version = (value: string) => waitFor(() => expect(screen.getByTestId("history").dataset.version).toBe(value));
const type = (form: HTMLElement, name: string, value: string) => fireEvent.change(within(form).getByLabelText(name), { target: { value } });

function addCourse(values: Partial<Record<"학기" | "과목코드" | "과목명" | "학점" | "이수구분" | "트랙" | "상태", string>>) {
  const form = screen.getByRole("form", { name: "과목 이력 추가" });
  for (const [name, value] of Object.entries({ 학기: "2026-1", 과목코드: "SYN-HIST-101", 과목명: "합성 교양 글쓰기", 학점: "3", ...values })) type(form, name, value);
  fireEvent.click(within(form).getByRole("button", { name: "과목 이력에 추가" }));
  return form;
}

function chooseCsv(body: string | Uint8Array, name = "history.csv") {
  const file = new File([typeof body === "string" ? `${HEADER}\r\n${body}` : new Uint8Array(body)], name, { type: "text/csv" });
  fireEvent.change(screen.getByLabelText("이력 파일 (엑셀·PDF·CSV)"), { target: { files: [file] } });
}
const csvRow = (line: number) => screen.getByTestId("csv-rows").querySelector(`tr[data-line="${line}"]`) as HTMLElement;
const checked = (line: number) => (within(csvRow(line)).getByRole("checkbox") as HTMLInputElement).checked;

async function confirmAndSave() {
  click("저장하기");
  click("확인하고 저장");
}

describe("내 이력 화면: 직접 입력 (W2-GH-01)", () => {
  it("관심 분야가 서버 한도(하나에 100자, 모두 50개)를 넘으면 그 칸에서 알리고, 고칠 때까지 확인으로 넘기지 않는다", async () => {
    expect(interestsProblem(parseInterests(Array.from({ length: 50 }, (_, i) => `관심${i}`).join(",")))).toBeNull();
    expect(interestsProblem(parseInterests(Array.from({ length: 51 }, (_, i) => `관심${i}`).join(",")))).toContain("50개");
    open(historyServer());
    await ready();
    const field = screen.getByLabelText("관심 분야 (쉼표로 구분)");
    fireEvent.change(field, { target: { value: "가".repeat(101) } });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toContain("100자");
    expect(screen.getByRole("button", { name: "저장하기" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(field, { target: { value: "가".repeat(100) } });
    expect(field.getAttribute("aria-invalid")).toBe("false");
    expect(screen.getByRole("button", { name: "저장하기" }).hasAttribute("disabled")).toBe(false);
  });

  it("아무것도 적지 않아도 추천을 시작할 수 있고, 목표가 없는 학생은 미정으로 안내한다", async () => {
    const server = historyServer();
    const router = open(server);
    await ready();
    expect(screen.getByText("비워 두면 목표 미정으로 시작합니다.")).toBeTruthy();
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "저장한 이력으로 추천 보기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/recommendations"));
    expect(server.patches()).toHaveLength(0);
  });

  it("과목·동아리·자격증·포트폴리오·목표를 적고 확인하면 한 번만 저장하고, 다시 접속해도 그대로다", async () => {
    const server = historyServer();
    open(server);
    await ready();
    fireEvent.change(screen.getByLabelText("목표 직무"), { target: { value: "서비스 기획자" } });
    fireEvent.change(screen.getByLabelText("관심 분야 (쉼표로 구분)"), { target: { value: "사용자 조사, 서비스 기획, 사용자 조사," } });
    addCourse({ 이수구분: "liberal_required" });
    const activity = screen.getByRole("form", { name: "활동 이력 추가" });
    const addActivity = (values: Record<string, string>) => {
      for (const [name, value] of Object.entries(values)) type(activity, name, value);
      fireEvent.click(within(activity).getByRole("button", { name: "활동 이력에 추가" }));
    };
    addActivity({ 종류: "club", 이름: "합성 발표 동아리", "학기 (선택)": "2026-1", "관련 역량 (선택)": "presentation" });
    addActivity({ 종류: "certificate", 이름: "합성 자격증" });
    addActivity({ 종류: "portfolio", 이름: "합성 포트폴리오", "링크 (선택)": "https://example.com/portfolio", "요약 (선택)": "합성 과제 모음" });
    expect(server.patches()).toHaveLength(0); // 확인 전에는 보내지 않는다

    click("저장하기");
    const confirm = screen.getByTestId("confirm-history").textContent!;
    expect(confirm).toContain("목표: 적지 않음 → 서비스 기획자");
    expect(confirm).toContain("과목 추가: 2026-1 · 합성 교양 글쓰기 (SYN-HIST-101) · 3학점 · 필수교양 · 이수");
    expect(confirm).toContain("활동 추가: 동아리 · 합성 발표 동아리 · 2026-1 · 발표(활용 경험)");
    doubleClick(screen.getByRole("button", { name: "확인하고 저장" }));
    await version("1");
    expect(server.patches()).toHaveLength(1);
    expect(server.patches()[0]).toEqual({
      expectedVersion: 0,
      studentId: A.studentId, // 그사이 서버의 학생이 바뀌었으면 서버가 409로 거부하게 한다
      goal: "서비스 기획자",
      interests: ["사용자 조사", "서비스 기획"],
      courses: [course()],
      activities: [
        { type: "club", title: "합성 발표 동아리", term: "2026-1", url: null, summary: null, skill: "presentation", level: "demonstrated" },
        { type: "certificate", title: "합성 자격증", term: null, url: null, summary: null, skill: null, level: null },
        { type: "portfolio", title: "합성 포트폴리오", term: null, url: "https://example.com/portfolio", summary: "합성 과제 모음", skill: null, level: null },
      ],
    });

    cleanup();
    open(server);
    await ready();
    expect((screen.getByLabelText("목표 직무") as HTMLInputElement).value).toBe("서비스 기획자");
    expect(screen.getByTestId("history-courses").textContent).toContain("합성 교양 글쓰기 (SYN-HIST-101)");
    expect(screen.getByTestId("history-courses").textContent).toContain("확인 전"); // 인정 상태는 서버 값
    expect(within(screen.getByTestId("history-activities")).getAllByRole("row")).toHaveLength(4);
    expect(screen.getByRole("link", { name: "링크 열기" }).getAttribute("href")).toBe("https://example.com/portfolio");
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
  });

  it("잘못 적은 칸을 표시하고 고칠 때까지 넣지 않는다. 이미 있는 과목·학기는 다시 넣지 않는다", async () => {
    const server = historyServer({ courses: [{ recordId: "R1", recognitionStatus: "approved", ...course() }] });
    open(server);
    await ready();
    const form = addCourse({ 학기: "2027-1", 학점: "세 개" });
    expect(within(form).getByRole("alert").textContent).toBe("표시된 칸을 고쳐 주세요.");
    const credits = within(form).getByLabelText("학점");
    expect(credits.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(credits.getAttribute("aria-describedby")!)!.textContent).toContain("0.5 단위 숫자");
    addCourse({ 과목코드: "syn-hist-101" });
    expect(within(form).getByRole("alert").textContent).toContain("이미 있는 이력입니다: 2026-1 · 합성 교양 글쓰기");
    addCourse({ 학기: "2026-2", 상태: "registered" }); // 다른 학기(재수강)는 넣을 수 있다
    expect(within(form).queryByRole("alert")).toBeNull();
    expect(within(screen.getByTestId("history-courses")).getAllByRole("row")).toHaveLength(3);
  });

  it("저장된 이력을 고치고 지운 뒤 확인하면 recordId를 유지해 저장한다. 수정·삭제는 취소할 수 있다", async () => {
    const server = historyServer({
      version: 2,
      courses: [
        { recordId: "R1", recognitionStatus: "approved", ...course() },
        { recordId: "R2", recognitionStatus: "needs_review", ...course({ courseCode: "SYN-HIST-201", title: "합성 전공 기초" }) },
      ],
    });
    open(server);
    await ready();
    click("합성 교양 글쓰기 2026-1 수정");
    const form = screen.getByRole("form", { name: "합성 교양 글쓰기 2026-1 수정" });
    type(form, "학점", "2");
    fireEvent.click(within(form).getByRole("button", { name: "편집본에 반영" }));
    click("합성 전공 기초 2026-1 삭제");
    click("저장하기");
    expect(screen.getByTestId("confirm-history").textContent).toContain("과목 수정: 합성 교양 글쓰기 — 학점 3 → 2");
    expect(screen.getByTestId("confirm-history").textContent).toContain("과목 삭제: 2026-1 · 합성 전공 기초");
    click("계속 편집");
    click("합성 전공 기초 2026-1 삭제 취소");
    await confirmAndSave();
    await version("3");
    expect(server.patches()[0].courses.map((c) => [c.recordId, c.credits])).toEqual([
      ["R1", 2],
      ["R2", 3],
    ]);
  });
});

describe("내 이력 화면: CSV 가져오기 (W2-GH-01)", () => {
  const good = "2026-1,SYN-HIST-101,합성 교양 글쓰기,3,교양필수,,이수";
  const bad = "2026-3,SYN-HIST-201,합성 전공 기초,세 개,전공기초,1,이수";

  it("미리보기와 취소는 서버에 아무것도 보내지 않고 편집본도 그대로 둔다", async () => {
    const server = historyServer();
    open(server);
    await ready();
    const before = server.calls.length;
    chooseCsv(good);
    await screen.findByTestId("csv-preview");
    expect(checked(2)).toBe(true);
    click("가져오기 취소");
    expect(screen.queryByTestId("csv-preview")).toBeNull();
    expect(screen.getByText("가져오기를 취소했습니다. 편집본과 저장된 이력은 그대로입니다.")).toBeTruthy();
    expect(screen.getByText("저장할 변경이 없습니다.")).toBeTruthy();
    expect(server.calls.length).toBe(before);
  });

  it("오류 행은 이유와 함께 막고, 고치면 가져올 수 있다. 고른 행만 확인 후 저장한다", async () => {
    const server = historyServer();
    open(server);
    await ready();
    chooseCsv(`${good}\r\n${bad}\r\n2026-2,SYN-HIST-301,합성 전공 실습,2,,,수강 중`);
    await screen.findByTestId("csv-preview");
    expect(screen.getByTestId("csv-summary").textContent).toContain("전체 3행 · 가져올 수 있음 2행 · 고쳐야 함 1행");
    expect(csvRow(3).textContent).toContain("하계는 2026-S");
    expect(csvRow(3).textContent).toContain("0.5 단위 숫자");
    expect(within(csvRow(3)).getByRole("checkbox").hasAttribute("disabled")).toBe(true);

    click("3번째 줄 고치기");
    const form = screen.getByRole("form", { name: "3번째 줄 고치기" });
    type(form, "학기", "2026-1");
    fireEvent.click(within(form).getByRole("button", { name: "고친 값으로 확인" }));
    expect(csvRow(3).dataset.kind).toBe("invalid"); // 학점은 아직 틀렸다
    type(screen.getByRole("form", { name: "3번째 줄 고치기" }), "학점", "3");
    click("고친 값으로 확인");
    expect(csvRow(3).dataset.kind).toBe("new");
    expect(checked(3)).toBe(true);

    fireEvent.click(within(csvRow(4)).getByRole("checkbox")); // 4번째 줄은 빼기로 했다
    click("고른 2행을 편집본에 넣기");
    expect(server.patches()).toHaveLength(0);
    await confirmAndSave();
    await version("1");
    expect(server.patches()[0].courses).toEqual([course(), course({ courseCode: "SYN-HIST-201", title: "합성 전공 기초", category: "major_basic", trackSlot: 1 })]);
  });

  it.each(["constructor", "toString", "__proto__"])("이수구분·상태에 %s처럼 엉뚱한 값이 있어도 화면이 멈추지 않고 그 행만 고치게 한다", async (word) => {
    open(historyServer());
    await ready();
    addCourse({ 학기: "2026-1", 과목코드: "SYN-HIST-300", 과목명: "합성 적던 과목", 학점: "3" });
    chooseCsv([`2026-1,SYN-HIST-101,합성 교양 글쓰기,3,${word},,이수`, `2026-1,SYN-HIST-201,합성 전공 기초,3,,,${word}`].join("\r\n"));
    await screen.findByTestId("csv-preview");
    expect([csvRow(2).dataset.kind, csvRow(3).dataset.kind]).toEqual(["invalid", "invalid"]);
    expect(csvRow(2).textContent).toContain(word);
    expect(csvRow(2).textContent).toContain("이수구분은 전공기초·");
    expect(csvRow(3).textContent).toContain(word);
    expect(csvRow(3).textContent).toContain("상태는 이수·");
    click("3번째 줄 고치기");
    const form = screen.getByRole("form", { name: "3번째 줄 고치기" });
    expect(within(form).getByRole("option", { name: `${word} (알 수 없는 값)` })).toBeTruthy();
    type(form, "상태", "completed");
    click("고친 값으로 확인");
    expect(csvRow(3).dataset.kind).toBe("new");
    expect(screen.getByText("합성 적던 과목 (SYN-HIST-300)", { exact: false })).toBeTruthy(); // 적던 편집본도 그대로다
  });

  it("이미 저장된 이력과 같은 행은 건너뛰고, 값이 다르면 학생이 골라야 그 기록을 바꾼다", async () => {
    const server = historyServer({
      version: 1,
      courses: [
        { recordId: "R1", recognitionStatus: "approved", ...course() },
        { recordId: "R2", recognitionStatus: "needs_review", ...course({ courseCode: "SYN-HIST-301", title: "합성 전공 실습", category: null, status: "registered" }) },
      ],
    });
    open(server);
    await ready();
    chooseCsv(`${good}\r\n2026-1,SYN-HIST-301,합성 전공 실습,3,,,이수`);
    await screen.findByTestId("csv-preview");
    expect([csvRow(2).dataset.kind, csvRow(3).dataset.kind]).toEqual(["same", "update"]);
    expect([checked(2), checked(3)]).toEqual([false, false]);
    expect(screen.getByRole("button", { name: "고른 0행을 편집본에 넣기" }).hasAttribute("disabled")).toBe(true);
    expect(csvRow(3).textContent).toContain("이미 있는 이력을 바꿉니다: 상태 수강 중 → 이수");
    fireEvent.click(within(csvRow(3)).getByRole("checkbox"));
    click("고른 1행을 편집본에 넣기");
    await confirmAndSave();
    await version("2");
    expect(server.patches()[0].courses.map((c) => [c.recordId, c.status])).toEqual([
      ["R1", "completed"],
      ["R2", "completed"],
    ]);
  });

  it("파일 안에서 값이 다른 같은 과목은 하나만 고를 수 있다", async () => {
    const server = historyServer();
    open(server);
    await ready();
    chooseCsv(`${good}\r\n${good.replace(",3,", ",2,")}`);
    await screen.findByTestId("csv-preview");
    expect([checked(2), checked(3)]).toEqual([false, false]);
    fireEvent.click(within(csvRow(2)).getByRole("checkbox"));
    fireEvent.click(within(csvRow(3)).getByRole("checkbox"));
    expect([checked(2), checked(3)]).toEqual([false, true]);
    click("고른 1행을 편집본에 넣기");
    await confirmAndSave();
    await version("1");
    expect(server.patches()[0].courses.map((c) => c.credits)).toEqual([2]);
  });

  it("읽을 수 없는 파일은 이유를 알리고, 파일을 바꿔 다시 고를 수 있다", async () => {
    const server = historyServer();
    open(server);
    await ready();
    chooseCsv(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0xff]), "invalid.csv");
    expect((await screen.findByTestId("csv-error")).textContent).toContain("CSV로 읽을 수 없는 파일");
    chooseCsv(good);
    await screen.findByTestId("csv-preview");
    expect(screen.queryByTestId("csv-error")).toBeNull();
    expect(server.patches()).toHaveLength(0);
  });
});

describe("내 이력 화면: 저장 실패·충돌·학생 전환 (W2-GH-01)", () => {
  it("이력 기능이 없는 서버(week2-v1 전)에서는 저장하는 척하지 않고, 입력·미리보기와 추천 시작은 된다", async () => {
    const server = historyServer({}, { "GET /history": () => apiError(404, "NOT_FOUND", "없는 API 경로입니다.") });
    const router = open(server);
    expect((await screen.findByTestId("history-unsupported")).textContent).toContain("이력을 저장하는 기능이 아직 없습니다");
    addCourse({});
    chooseCsv("2026-1,SYN-HIST-201,합성 전공 기초,3,전공기초,1,이수");
    await screen.findByTestId("csv-preview");
    expect(screen.queryByRole("button", { name: "저장하기" })).toBeNull();
    expect(screen.getByText(/이 서버에서는 저장할 수 없어/)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "이력 없이 추천 보기" }));
    fireEvent.click(await screen.findByRole("button", { name: "변경을 버리고 이동" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/recommendations"));
    expect(server.patches()).toHaveLength(0);
  });

  it("다른 오류(500)는 기능 없음으로 보지 않고 다시 시도하게 한다", async () => {
    let fail = true;
    const server = historyServer({}, { "GET /history": () => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : json(200, savedHistory())) });
    open(server);
    expect((await screen.findByText("이력을 불러오지 못했습니다")).closest("[role=alert]")!.textContent).toContain("INTERNAL_ERROR");
    expect(screen.queryByTestId("history-unsupported")).toBeNull();
    fail = false;
    click("다시 시도");
    await version("3");
  });

  it("저장에 실패하면 적은 내용을 그대로 두고 오류 코드를 보여 준다", async () => {
    const server = historyServer({}, { "PATCH /history": () => apiError(400, "INVALID_INPUT", "학점을 확인하세요.", "req-bad") });
    open(server);
    await ready();
    addCourse({});
    await confirmAndSave();
    const alert = (await screen.findByText(/이력을 저장하지 못했습니다/)).closest("[role=alert]")!;
    expect(alert.textContent).toMatch(/INVALID_INPUT.*req-bad/);
    expect(screen.getByText("새 이력 · 저장 전")).toBeTruthy();
    expect(screen.getByTestId("history").dataset.version).toBe("0");
  });

  it("409면 덮어쓰지 않고 최신본을 보여 준다. 다시 적용해 확인하면 새 version으로 저장한다", async () => {
    const server = historyServer({ version: 1 });
    open(server);
    await ready();
    addCourse({});
    server.stores[A.studentId] = { ...server.stores[A.studentId], version: 2, goal: "다른 탭의 목표" };
    await confirmAndSave();
    const conflict = await screen.findByTestId("history-conflict");
    await within(conflict).findByText(/목표 다른 탭의 목표/);
    expect(server.patches()).toHaveLength(1);
    click("서버 최신본에 내 변경 다시 적용");
    expect(server.patches()).toHaveLength(1); // 다시 적용만으로는 저장하지 않는다
    await confirmAndSave();
    await version("3");
    expect(server.patches()[1]).toMatchObject({ expectedVersion: 2, goal: "다른 탭의 목표", courses: [course({ category: null })] });
  });

  it("저장 중에 다른 탭에서 학생이 바뀌면 늦은 응답을 버리고 새 학생의 이력만 보여 준다", async () => {
    const late = deferred<Response>();
    const server = historyServer({}, { "PATCH /history": () => late.promise });
    open(server);
    await ready();
    addCourse({});
    await confirmAndSave();
    server.box.current = B;
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await screen.findByText(`비워 두면 가상 학생의 기본 목표(${B.goal})로 시작합니다.`);
    await act(async () => late.resolve(json(200, savedHistory({ version: 9 }))));
    expect(screen.getByTestId("history").dataset.version).toBe("0");
    expect(screen.queryByText(/합성 교양 글쓰기/)).toBeNull();
  });

  const syncedToB = () => screen.findByText(`비워 두면 가상 학생의 기본 목표(${B.goal})로 시작합니다.`);

  it("다른 탭에서 학생이 바뀐 것을 화면이 아직 몰라도, 저장을 보내지 않고 새 학생의 이력으로 바꾼다", async () => {
    const server = historyServer();
    open(server);
    await ready();
    addCourse({});
    server.box.current = B; // 신호 없이 서버 학생만 바뀐 상태
    await confirmAndSave();
    await syncedToB();
    expect(server.patches()).toHaveLength(0);
    expect(screen.queryByText(/합성 교양 글쓰기/)).toBeNull();
  });

  it("확인한 직후에 학생이 바뀌어도 서버가 거부하고(409 STUDENT_CHANGED), 화면은 새 학생으로 바뀐다", async () => {
    const server = historyServer();
    server.routes["PATCH /history"] = (request) => {
      server.box.current = B; // 확인과 저장 사이에 바뀐 경우
      return server.save(request);
    };
    open(server);
    await ready();
    addCourse({});
    await confirmAndSave();
    await syncedToB();
    expect(server.patches()).toHaveLength(1);
    expect(server.stores[A.studentId].version).toBe(0);
    expect(server.stores[B.studentId].version).toBe(0);
    expect(screen.queryByText(/합성 교양 글쓰기/)).toBeNull();
  });

  it("같은 학생이어도 다른 탭에서 세션을 새로 시작했으면, 이전 화면의 입력을 새 세션에 저장하지 않는다", async () => {
    let scopeId = "scope-1";
    const server = historyServer({}, { "GET /demo/sessions/current": () => json(200, { student: A, scopeId }) });
    open(server);
    await ready();
    addCourse({});
    scopeId = "scope-2";
    await confirmAndSave();
    await screen.findByText(/같은 학생이지만 세션이 새로 시작되어/);
    await ready();
    expect(server.patches()).toHaveLength(0);
    expect(screen.queryByText(/합성 교양 글쓰기/)).toBeNull();
  });

  it("받은 이력이 화면의 학생 것이 아니면 보여 주지 않고 서버의 학생으로 다시 맞춘다", async () => {
    const server = historyServer();
    server.routes["GET /history"] = () => {
      server.box.current = B; // 학생을 확인한 뒤, 이력을 받기 전에 바뀐 경우
      return json(200, server.stores[B.studentId]);
    };
    server.stores[B.studentId] = { ...server.stores[B.studentId], version: 4, goal: "다른 학생의 목표" };
    const shown: string[] = [];
    const watch = new MutationObserver(() => {
      const student = document.body.textContent!.includes(`비워 두면 가상 학생의 기본 목표(${B.goal})`) ? B.studentId : A.studentId;
      const goal = (document.querySelector('[data-testid="history"] [aria-describedby="goal-hint"]') as HTMLInputElement | null)?.value;
      if (goal !== undefined) shown.push(`${student}:${goal}`);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    open(server);
    await syncedToB();
    watch.disconnect();
    expect(new Set(shown)).toEqual(new Set([`${B.studentId}:다른 학생의 목표`])); // 이전 학생 화면에는 한 번도 나오지 않았다
  });
});
