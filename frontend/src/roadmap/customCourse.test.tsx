import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, json, students, type Handler } from "../test/fakeServer";
import { categoryText, kindsOf, MINE } from "./categories";
import type { Course, CustomCourseInput, ParsedCourses, Roadmap, RoadmapChange } from "./roadmapApi";

afterEach(cleanup);

const A = students.noGoal;
const tracks = [
  { code: "V021", name: "모바일소프트웨어", slot: 1 as const },
  { code: "V022", name: "빅데이터", slot: 2 as const },
  { code: "V023", name: "웹공학", slot: null },
];
const base = { credits: 3, sourceStatus: "verified", applicabilityStatus: "applies" };
const listed: Course[] = [
  { ...base, courseId: "V021001", title: "모바일 프로그래밍", category: "major_elective", trackSlot: 1, trackSlots: [1], tracks: { V021: "major_elective" } },
  { ...base, courseId: "V020001", title: "자료구조", category: null, trackSlot: null, trackSlots: [1, 2], tracks: { V021: "major_required", V022: "major_elective" } },
  { ...base, courseId: "V023001", title: "웹 프레임워크", category: null, trackSlot: null, trackSlots: [], tracks: { V023: "major_elective" } },
  { ...base, courseId: "LIB0001", title: "세계 문화", category: "liberal_distribution", trackSlot: null, trackSlots: [], tracks: {} },
];

const parsed = (change: Partial<ParsedCourses["drafts"][number]> = {}): ParsedCourses => ({
  source: "ai", notice: null, usage: { inputTokens: 400, outputTokens: 60 }, remainingToday: 9,
  drafts: [{ title: "머신러닝 실습", professor: "김하나", section: "02", credits: null, category: null, trackSlot: null, term: "2027-1", filled: [], matches: [], ...change }],
});

function open(parse: Handler = () => json(200, parsed())) {
  let roadmap: Roadmap = { roadmapId: "RM", studentId: A.studentId, version: 1, updatedAt: "2026-12-30T00:00:00+00:00", items: [] } as unknown as Roadmap;
  const own: Course[] = [];
  const checks = { studentId: A.studentId, roadmapId: "RM", version: 1,
    checks: { roadmapId: "RM", version: 1, issues: [], credits: { plannedCredits: 0, plannedCreditsByTerm: {}, earnedCredits: 0, issues: [] }, assessmentStatus: "checked", coverage: "loaded_rules_only", graduationDecision: "not_evaluated" },
    progress: { targetPoints: null, approvedPoints: 0, remainingPoints: null, remainingTerms: null, averagePerTerm: null, status: "needs_review" } };
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: A, scopeId: "scope-1" }),
    "GET /catalog": () => json(200, { courses: [...listed, ...own], rules: [], calendar: [], tracks }),
    "GET /roadmaps": () => json(200, [roadmap]),
    "GET /roadmaps/RM": () => json(200, roadmap),
    "POST /roadmaps/RM/checks": () => json(200, { ...checks, version: roadmap.version }),
    "PATCH /roadmaps/RM": ({ body }) => {
      const change = body as RoadmapChange;
      roadmap = { ...roadmap, version: roadmap.version + 1, items: change.items.map((item, i) => ({ ...item, itemId: item.itemId ?? `N${i}`, recognitionStatus: "needs_review" })) } as Roadmap;
      return json(200, roadmap);
    },
    "POST /custom-courses/parse": parse,
    "POST /custom-courses": ({ body }) => {
      const { title, credits, professor, section, category, trackSlot } = body as CustomCourseInput;
      const course: Course = { courseId: `MY-${own.length + 1}`, title, credits, category, trackSlot, trackSlots: trackSlot ? [trackSlot] : [], tracks: {},
        sourceStatus: "needs_review", applicabilityStatus: "needs_review", custom: { professor, section, category, trackSlot } };
      own.push(course);
      return json(201, course);
    },
    "DELETE /custom-courses/MY-1": () => new Response(null, { status: 204 }),
  });
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/roadmap"] });
  render(<RouterProvider router={router} />);
  return { bodies: (path: string) => server.calls.filter((c) => c.path === path && c.method !== "GET").map((c) => c.body) };
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const survey = () => within(screen.getByRole("form", { name: "과목 정보 확인" }));
async function write(text: string) {
  fireEvent.click(await screen.findByRole("button", { name: "직접 입력", pressed: false }));
  fireEvent.change(screen.getByLabelText("듣고 싶은 과목을 편하게 적으세요"), { target: { value: text } });
  click("AI로 칸 채우기");
  await screen.findByRole("form", { name: "과목 정보 확인" });
}

describe("과목 직접 입력", () => {
  it("적은 글을 칸으로 나누고, 비어 있는 값은 설문으로 물어 내 과목으로 넣은 뒤 로드맵에 저장한다", async () => {
    const { bodies } = open();
    await write("2027-1에 머신러닝 실습, 김하나 교수님 02분반");
    expect((survey().getByLabelText("과목명 (필수)") as HTMLInputElement).value).toBe("머신러닝 실습");
    expect((survey().getByLabelText("교수명") as HTMLInputElement).value).toBe("김하나");
    fireEvent.click(survey().getByRole("button", { name: "이 과목을 로드맵에 넣기" }));
    expect(survey().getByRole("alert").textContent).toContain("학점을 골라 주세요"); // AI가 비워 둔 값은 학생이 고른다
    expect(bodies("/custom-courses")).toHaveLength(0);
    for (const name of ["전공기초", "전공필수", "전공선택", "필수교양", "선택필수교양", "일반교양", "일반선택", "모르겠어요"]) expect(survey().getByLabelText(name)).toBeTruthy();
    fireEvent.click(survey().getByLabelText("3학점"));
    fireEvent.click(survey().getByLabelText("전공선택"));
    fireEvent.click(survey().getByLabelText("2트랙 빅데이터"));
    fireEvent.click(survey().getByRole("button", { name: "이 과목을 로드맵에 넣기" }));
    await screen.findByText(/2027-1에 '머신러닝 실습'을\(를\) 넣었습니다/);
    expect(bodies("/custom-courses")).toEqual([
      expect.objectContaining({ title: "머신러닝 실습", professor: "김하나", section: "02", credits: 3, category: "major_elective", trackSlot: 2 }),
    ]);
    const dock = within(screen.getByTestId("save-dock"));
    fireEvent.click(dock.getByRole("button", { name: "저장하기" }));
    click("확인하고 저장");
    await within(screen.getByTestId("save-dock")).findByText(/저장했습니다/);
    expect(bodies("/roadmaps/RM")).toEqual([expect.objectContaining({ expectedVersion: 1, items: [expect.objectContaining({ courseId: "MY-1", term: "2027-1" })] })]);
  });

  it("내 과목을 지우면 저장하지 않은 계획에서도 빠진다", async () => {
    open(() => json(200, parsed({ credits: 3, category: "free_elective" })));
    await write("머신러닝 실습 3학점 일반선택");
    fireEvent.click(survey().getByRole("button", { name: "이 과목을 로드맵에 넣기" }));
    await screen.findByText(/2027-1에 '머신러닝 실습'을\(를\) 넣었습니다/);
    expect(screen.getByTestId("save-dock").textContent).toContain("저장하지 않은 변경");
    click("머신러닝 실습 내 과목에서 지우기");
    await screen.findByText(/내 과목에서 지웠습니다/);
    expect(screen.getByTestId("save-dock").textContent).toContain("저장할 변경이 없습니다");
    expect(screen.queryByTestId("roadmap-items")).toBeNull();
  });

  it("앱에 같은 과목이 있으면 새로 만들지 않고 그 과목을 넣을 수 있다", async () => {
    const { bodies } = open(() => json(200, parsed({ title: "자료구조", matches: [{ courseId: "V020001", title: "자료구조", credits: 3, category: "major_required", exact: true }] })));
    await write("자료구조 듣고 싶어요");
    fireEvent.click(survey().getByRole("button", { name: "자료구조 (V020001) 넣기" }));
    await screen.findByText(/2027-1에 '자료구조'을\(를\) 넣었습니다/);
    expect(bodies("/custom-courses")).toHaveLength(0);
  });

  it("칸 나누기에 실패하면 이유를 알리고 적은 글을 남긴다", async () => {
    open(() => apiError(500, "INTERNAL_ERROR", "서버 오류"));
    fireEvent.click(await screen.findByRole("button", { name: "직접 입력", pressed: false }));
    const text = screen.getByLabelText("듣고 싶은 과목을 편하게 적으세요") as HTMLTextAreaElement;
    fireEvent.change(text, { target: { value: "머신러닝 실습" } });
    click("AI로 칸 채우기");
    expect((await screen.findByRole("alert")).textContent).toContain("직접 입력을 끝내지 못했습니다");
    expect(text.value).toBe("머신러닝 실습");
  });
});

describe("이수구분으로 과목 찾기", () => {
  it("전공선택을 고르면 내 트랙의 전공선택이 나오고, 다른 트랙 과목은 따로 열어 볼 수 있다", async () => {
    open();
    const form = within(await screen.findByRole("form", { name: "과목 추가" }));
    const kind = form.getByRole("combobox", { name: "이수구분" });
    expect(within(kind).getByRole("option", { name: "전공선택 (2)" })).toBeTruthy();
    expect(within(kind).getByRole("option", { name: "선택필수교양 (1)" })).toBeTruthy();
    fireEvent.change(kind, { target: { value: "major_elective" } });
    const names = () => [...(form.getByRole("combobox", { name: "과목" }) as HTMLSelectElement).options].slice(1).map((option) => option.text);
    expect(names()).toEqual(["모바일 프로그래밍 (V021001) · 3학점 · 전공선택 · 1트랙", "자료구조 (V020001) · 3학점 · 전공필수(1트랙) · 전공선택(2트랙)"]);
    fireEvent.click(form.getByRole("button", { name: /다른 트랙에 1개 더 있습니다/ }));
    expect(names()[2]).toBe("웹 프레임워크 (V023001) · 3학점 · 다른 트랙 전공선택");
  });

  it("트랙 범위마다 이수구분을 따로 센다", () => {
    const [, both, other, liberal] = listed;
    expect(kindsOf(both, MINE, tracks)).toEqual(["major_required", "major_elective"]);
    expect(kindsOf(both, "V022", tracks)).toEqual(["major_elective"]);
    expect(kindsOf(other, MINE, tracks)).toEqual([]);
    expect(kindsOf(liberal, "V022", tracks)).toEqual(["liberal_distribution"]);
    expect(categoryText(liberal, tracks)).toBe("선택필수교양");
  });
});
