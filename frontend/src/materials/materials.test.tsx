import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import type { SharedCard, SharedRoadmap } from "../explore/exploreApi";
import { apiError, createFakeServer, doubleClick, json, students, type FakeRequest, type Handler } from "../test/fakeServer";
import type { CatalogReading, Materials, RoadmapReading } from "./materialsApi";

/*
 * 자료 올리기 화면. 파일을 읽고 무엇이 바뀌는지 세는 일은 서버가 한다(tests/server/test_materials.py).
 * 여기서는 미리 본 것만 공개하거나 넣는지, 고칠 곳과 달라지는 것을 빠짐없이 알리는지, 시연에서 할 수 없는 일을 권하지 않는지 확인한다. 자료는 모두 합성이다.
 */
afterEach(cleanup);

const card = (shareId: string, title: string, extra: Partial<SharedCard> = {}): SharedCard => ({
  shareId, title, kind: "center", label: "우수 졸업생", mine: true, roadmapId: null, hidden: false, popular: false, job: "합성 분석가", intro: "", tracks: ["합성 가트랙"],
  courseCount: 2, credits: 6, activityCount: 0, views: 3, imports: 1, publishedAt: "2027-01-01T16:00:00+00:00", ...extra,
});
const preview: SharedRoadmap = {
  ...card("NEW", "합성 선배의 로드맵", { mine: false, views: 0, imports: 0 }), after: [],
  terms: [{ level: "1-1", courses: [{ courseId: "X1", title: "합성 입문", credits: 3, category: "major_basic", track: "합성 가트랙" }, { courseId: null, title: "합성 옛 과목", credits: 3, category: "major_elective", track: null }], activities: [] }],
};
const base: Materials = {
  sample: false, roadmaps: [], nextTerm: "2027-1", cohorts: [2016, 2026], freeMb: 1234, reservedMb: 300,
  catalogs: [{ catalogId: "HSU-2026-2", term: "2026-2", checkedOn: "2026-12-20", verified: false, sourceUrl: null, courses: 778, sections: 1489 }],
  rules: [
    { label: "합성 인증", metric: "evidence", minimum: null, cohorts: null, verified: false, sourceUrl: "https://example.invalid/a" },
    { label: "합성 총학점", metric: "credits", minimum: 130, cohorts: [2016, 2026], verified: true, sourceUrl: "https://example.invalid/b" },
    { label: "합성 작품", metric: "evidence", minimum: 1, cohorts: [1900, 2023], verified: true, sourceUrl: "https://example.invalid/c" },
    { label: "합성 면제", metric: "evidence", minimum: 0, cohorts: [2024, 2024], verified: true, sourceUrl: "https://example.invalid/d" },
  ],
  sources: [{ name: "합성 교육과정", about: "트랙 2개", checkedOn: "2027-01-01", url: "https://example.invalid/e" }, { name: "합성 제도", about: "제도 1개", checkedOn: "2027-01-02", url: null }],
  ai: { today: 3, limit: 50, perAccount: 10 },
};
const read: RoadmapReading = { problemCount: 0, problems: [], unread: [], saved: false, preview, unmatched: [], renamed: [] };
const counted: CatalogReading = {
  problemCount: 0, problems: [], unread: [], saved: false, unknown: [],
  changes: { term: "2027-1", courses: 3, sections: 1200, added: 1200, updated: 0, unchanged: 0, unlisted: 0, missingObjective: 2, renamed: [] },
};

type Setup = { operator?: "real" | "sample" | null; found?: Partial<Materials>; roadmap?: Handler; catalog?: Handler; routes?: Record<string, Handler> };
async function open({ operator = "real", found = {}, roadmap, catalog, routes = {} }: Setup = {}) {
  const kept: Materials = { ...base, sample: operator === "sample", ...found };
  const saving = ({ body }: FakeRequest) => (body as FormData).get("save") === "true";
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: students.noGoal, scopeId: "scope-1", operator }),
    "GET /students/me": () => json(200, students.noGoal),
    "GET /tracks": () => json(200, { studentId: students.noGoal.studentId, held: [], tracks: [{ code: "V021", name: "합성 가트랙", college: "합성대학" }, { code: "X002", name: "합성 나트랙", college: "합성대학" }], notes: [] }),
    "GET /operations/materials": () => json(200, kept),
    "GET /operations/templates/roadmap.csv": () => new Response("학년,학기\n1,1\n"),
    "GET /operations/templates/catalog.csv": () => new Response("과목코드,분반\nX1,A\n"),
    "POST /operations/roadmaps": roadmap ?? ((request) => {
      if (saving(request)) kept.roadmaps = [card("NEW", preview.title, { views: 0, imports: 0 })];
      return json(200, { ...read, saved: saving(request) });
    }),
    "POST /operations/catalogs": catalog ?? ((request) => json(200, { ...counted, saved: saving(request) })),
    "DELETE /operations/roadmaps/S1": () => ((kept.roadmaps = kept.roadmaps.filter(({ shareId }) => shareId !== "S1")), json(204, undefined)),
    ...routes,
  });
  render(<RouterProvider router={createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/materials"] })} />);
  if (operator) await screen.findByRole("heading", { level: 2, name: "앱이 쓰는 학사 자료와 한도" });
  /** 올린 값과 파일의 내용. */
  const sent = (path: string) =>
    Promise.all(server.calls.filter((call) => call.method === "POST" && call.path === path).map(async ({ body }): Promise<Record<string, unknown>> => {
      const values = Object.fromEntries(body as FormData);
      const file = values.file as File;
      return { ...values, file: `${file.name}: ${await file.text()}` };
    }));
  return { ...server, sent };
}
const form = (name: string) => within(screen.getByRole("form", { name }));
const roadmapForm = () => form("로드맵 올리기");
const catalogForm = () => form("과목 목록 올리기");
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const choose = (place: ReturnType<typeof form>, name: string, text = "합성 내용") => {
  const input = place.getByLabelText<HTMLInputElement>("표 파일");
  Object.defineProperty(input, "value", { configurable: true, writable: true, value: `C:\\fakepath\\${name}` }); // jsdom은 고른 파일의 이름을 적지 않는다
  fireEvent.change(input, { target: { files: [new File([text], name)] } });
  return input;
};
const write = (label: string, value: string) => fireEvent.change(roadmapForm().getByLabelText(label), { target: { value } });
const look = async (name = "합성.xlsx") => {
  write("제목", "합성 선배의 로드맵");
  const input = choose(roadmapForm(), name);
  press("학생에게 보일 모습 보기");
  return input;
};
const agree = () => fireEvent.click(screen.getByRole("checkbox", { name: /본인의 동의를 받았습니다/ }));

it("운영자가 아니면 자료를 부르지 않는다", async () => {
  const server = await open({ operator: null });
  expect(await screen.findByText("운영자로 정한 계정만 볼 수 있는 화면입니다.")).toBeTruthy();
  expect(server.count("GET", "/operations/materials")).toBe(0);
});

describe("로드맵 올리기", () => {
  it("학생에게 보일 모습을 먼저 보고, 확인한 것과 똑같은 파일과 값을 공개한다", async () => {
    const server = await open();
    expect(screen.getByRole("link", { name: "로드맵 양식 받기" }).getAttribute("href")).toBe("/api/operations/templates/roadmap.csv");
    expect([screen.queryAllByRole("button", { name: "예시로 해 보기" }), screen.queryByTestId("uploaded-roadmaps")]).toEqual([[], null]);
    write("구분", "우수 졸업생");
    write("진로", "합성 분석가");
    write("제1트랙", "V021");
    write("제2트랙", "X002");
    await look();
    const shown = within(await screen.findByTestId("roadmap-preview"));
    expect(shown.getByRole("heading", { level: 3, name: "합성 선배의 로드맵" })).toBeTruthy();
    expect(shown.getByTestId("shared-terms").textContent).toContain("합성 옛 과목전공선택 · 3학점 · 과목 목록에 없음");
    expect(screen.queryByText(/읽지 않은 열|시연에서|찾지 못한 과목|이름을 바꾼 과목/)).toBeNull(); // 알릴 것이 없으면 적지 않는다
    expect(server.calls.filter(({ method }) => method === "POST")).toHaveLength(1);

    press("학생에게 공개하기"); // 동의를 확인하지 않으면 보내지 않는다
    expect(server.calls.filter(({ method }) => method === "POST")).toHaveLength(1);
    agree();
    doubleClick(screen.getByRole("button", { name: "학생에게 공개하기" }));
    expect((await screen.findByText(/을 공개했습니다/)).textContent).toBe("‘합성 선배의 로드맵’을 공개했습니다. 로드맵 찾기에서 보기");
    expect(screen.getByRole("link", { name: "로드맵 찾기에서 보기" }).getAttribute("href")).toBe("/explore?id=NEW");
    const text = { label: "우수 졸업생", title: "합성 선배의 로드맵", job: "합성 분석가", intro: "", primary: "V021", secondary: "X002", file: "합성.xlsx: 합성 내용" };
    expect(await server.sent("/operations/roadmaps")).toEqual([{ ...text, save: "false" }, { ...text, save: "true" }]);

    expect(screen.queryByTestId("roadmap-preview")).toBeNull();
    expect(within(await screen.findByTestId("uploaded-roadmaps")).getByRole("listitem").textContent).toBe("합성 선배의 로드맵우수 졸업생 · 합성 가트랙 · 과목 2개(6학점) · 아직 본 사람 없음 · 2027-01-02 공개내리기");
    expect(["제목", "진로", "제1트랙"].map((label) => roadmapForm().getByLabelText<HTMLInputElement>(label).value)).toEqual(["", "", "V021"]); // 같은 트랙의 로드맵을 이어 올리기 쉽게 트랙은 둔다
    expect(screen.queryByText(/고른 파일:/)).toBeNull();
    await look();
    await screen.findByTestId("roadmap-preview");
    expect(screen.queryByText(/을 공개했습니다/)).toBeNull(); // 다음 로드맵을 미리 보는 동안 앞의 것을 공개했다는 말이 남지 않는다
  });

  it("미리 본 뒤에 값을 바꾸면 다시 미리 봐야 공개할 수 있다", async () => {
    const server = await open();
    await look();
    await screen.findByTestId("roadmap-preview");
    write("소개", "합성 소개");
    expect(screen.queryByTestId("roadmap-preview")).toBeNull();
    press("학생에게 보일 모습 보기"); // 고른 파일은 그대로 쓴다
    await screen.findByTestId("roadmap-preview");
    expect((await server.sent("/operations/roadmaps")).map(({ intro, file }) => [intro, file])).toEqual([["", "합성.xlsx: 합성 내용"], ["합성 소개", "합성.xlsx: 합성 내용"]]);
  });

  it("미리 본 뒤에 원본 파일이 바뀌어도 본 그대로 올리고, 열지 못한 파일은 다시 고르게 한다", async () => {
    const server = await open();
    write("제목", "합성 선배의 로드맵");
    const changed = (read: () => Promise<ArrayBuffer>) => Object.assign(new File(["그사이 바뀐 내용"], "합성.csv"), { arrayBuffer: read });
    const pick = (file: File) => (fireEvent.change(roadmapForm().getByLabelText("표 파일"), { target: { files: [file] } }), press("학생에게 보일 모습 보기"));
    pick(changed(() => Promise.reject(new DOMException("합성", "NotReadableError"))));
    expect((await screen.findByRole("alert")).textContent).toContain("고른 파일을 열지 못했습니다. 그사이 파일이 바뀌었을 수 있으니 다시 골라 주세요.");
    pick(changed(() => new Blob(["미리 본 내용"]).arrayBuffer()));
    await screen.findByTestId("roadmap-preview");
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await server.sent("/operations/roadmaps")).map(({ file }) => file)).toEqual(["합성.csv: 미리 본 내용"]);
  });

  it("고칠 곳은 줄 번호와 함께 적고, 파일을 다시 고르게 한다", async () => {
    await open({ roadmap: () => json(200, { ...read, preview: null, problemCount: 52, unread: ["합성 비고"], problems: [{ line: null, message: "합성 파일 전체 문제" }, { line: 7, message: "합성 줄 문제" }] }) });
    const input = await look();
    const told = await screen.findByTestId("file-problems");
    expect(told.textContent).toBe("고칠 곳이 52개 있어 아무것도 올리지 않았습니다합성 파일 전체 문제7번째 줄 합성 줄 문제앞의 2개만 적었습니다.파일을 고쳐 저장한 뒤 다시 골라 주세요.");
    expect([screen.queryByTestId("roadmap-preview"), screen.queryByRole("button", { name: "학생에게 공개하기" }), input.value, input.required]).toEqual([null, null, "", true]);
    expect(screen.queryByText(/읽지 않은 열/)).toBeNull(); // 고칠 곳부터 알린다
    write("소개", "합성 소개");
    expect(screen.getByTestId("file-problems")).toBeTruthy(); // 고치는 동안 목록을 볼 수 있다
    choose(roadmapForm(), "고친 합성.xlsx");
    expect(screen.queryByTestId("file-problems")).toBeNull();
  });

  it("찾지 못한 과목, 이름을 바꾼 과목, 읽지 않은 열을 알린다", async () => {
    await open({ roadmap: () => json(200, { ...read, unmatched: ["합성 옛 과목", "합성 없는 과목"], renamed: [{ written: "합성 입 문", course: "합성 입문" }], unread: ["이름", "비고"] }) });
    await look();
    const shown = (await screen.findByTestId("roadmap-preview")).textContent;
    expect(shown).toContain("앱의 과목 목록에서 찾지 못한 과목 2개: 합성 옛 과목, 합성 없는 과목.");
    expect(shown).toContain("과목코드를 따라 이름을 바꾼 과목 1개: ‘합성 입 문’을 ‘합성 입문’로.");
    expect(screen.getByText("읽지 않은 열: 이름, 비고. 이 열의 내용은 저장하지 않습니다.")).toBeTruthy();
  });

  it("서버가 막은 까닭을 그대로 보여 주고, 공개하지 못했으면 미리 본 것을 남긴다", async () => {
    await open({ roadmap: ({ body }) => ((body as FormData).get("save") === "true" ? apiError(409, "ROADMAP_LIMIT", "합성 한도를 넘었습니다.") : json(200, read)) });
    await look();
    await screen.findByTestId("roadmap-preview");
    agree();
    press("학생에게 공개하기");
    expect((await screen.findByRole("alert")).textContent).toContain("합성 한도를 넘었습니다.");
    expect(screen.queryByText(/을 공개했습니다/)).toBeNull();
    expect(screen.getByTestId("roadmap-preview")).toBeTruthy();
    choose(roadmapForm(), "다른 합성.xlsx");
    expect(screen.queryByRole("alert")).toBeNull(); // 다른 파일을 고르면 앞의 오류는 지운다
  });

  it("시연에서는 양식에 든 예시로 해 볼 수 있고, 시연 안에서만 보인다고 알린다", async () => {
    const server = await open({ operator: "sample" });
    fireEvent.click(roadmapForm().getByRole("button", { name: "예시로 해 보기" }));
    await screen.findByTestId("roadmap-preview");
    expect(await server.sent("/operations/roadmaps")).toEqual([
      { label: "취업한 졸업생", title: "예시: 앱 개발자로 취업한 졸업생", job: "모바일 앱 개발자", intro: "화면을 살펴보려고 지어낸 로드맵입니다.", primary: "V021", secondary: "", save: "false", file: "roadmap-example.csv: 학년,학기\n1,1\n" },
    ]);
    expect(roadmapForm().getByLabelText<HTMLInputElement>("제목").value).toBe("예시: 앱 개발자로 취업한 졸업생");
    expect(screen.getByText("시연에서 공개한 로드맵은 이 브라우저의 시연 안에서만 보입니다.")).toBeTruthy();
    expect(screen.getByText(/^고른 파일: roadmap-example.csv\./)).toBeTruthy();
  });

  it("제1트랙을 비우거나 제2트랙과 같게 고르면 제2트랙을 비운다", async () => {
    const server = await open();
    const second = () => roadmapForm().getByLabelText<HTMLSelectElement>("제2트랙");
    expect(second().disabled).toBe(true);
    write("제1트랙", "V021");
    expect([...second().options].map(({ value }) => value)).toEqual(["", "X002"]);
    write("제2트랙", "X002");
    write("제1트랙", "X002");
    await look();
    await screen.findByTestId("roadmap-preview");
    expect((await server.sent("/operations/roadmaps")).map(({ primary, secondary }) => [primary, secondary])).toEqual([["X002", ""]]);
    write("제2트랙", "V021");
    write("제1트랙", "");
    expect([second().value, second().disabled]).toEqual(["", true]);
  });

  it("공개한 로드맵을 한 번 더 묻고 내린다", async () => {
    const server = await open({ found: { roadmaps: Array.from({ length: 7 }, (_, n) => card(`S${n + 1}`, `합성 ${n + 1}번`)) } });
    const rows = () => within(screen.getByTestId("uploaded-roadmaps")).getAllByRole("listitem");
    expect(rows()).toHaveLength(5);
    press("2개 더 보기");
    expect(rows()).toHaveLength(7);
    expect(rows()[0]!.textContent).toContain("3명이 보고 1명이 가져감");
    press("합성 1번 내리기");
    press("그대로 두기");
    press("합성 1번 내리기");
    expect(server.count("DELETE", "/operations/roadmaps/S1")).toBe(0);
    press("내리기");
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "공개한 로드맵 6개" })).toBeTruthy());
    expect(server.count("DELETE", "/operations/roadmaps/S1")).toBe(1);
  });

  it("내리지 못하면 까닭을 알리고 목록에 둔다", async () => {
    await open({ found: { roadmaps: [card("S1", "합성 1번")] }, routes: { "DELETE /operations/roadmaps/S1": () => apiError(500, "INTERNAL_ERROR", "합성 오류입니다.") } });
    press("합성 1번 내리기");
    press("내리기");
    expect((await screen.findByRole("alert")).textContent).toContain("로드맵을 내리지 못했습니다합성 오류입니다.");
    expect(screen.getByRole("link", { name: "합성 1번" })).toBeTruthy();
  });
});

describe("과목 목록 올리기", () => {
  it("무엇이 바뀌는지 세어 보인 뒤에 넣고, 넣은 목록을 다시 불러온다", async () => {
    const server = await open();
    expect(screen.getByText("2027년 1학기 과목 목록이 아직 없어요")).toBeTruthy();
    const row = within(screen.getByTestId("loaded-catalogs")).getByRole("listitem");
    expect(row.textContent).toBe("2026년 2학기과목 778개, 분반 1,489개 · 2026-12-20 확인 · 확인한 주소 없음 · 학생에게 ‘개설 미확인’으로 보임지금 목록 받기");
    expect(within(row).getByRole("link").getAttribute("href")).toBe("/api/operations/catalogs/HSU-2026-2.csv");
    const term = catalogForm().getByLabelText<HTMLSelectElement>("학기");
    expect([[...term.options].map(({ text }) => text), term.value]).toEqual([["2026년 2학기", "2027년 1학기", "2027년 2학기"], "2027-1"]);
    fireEvent.change(catalogForm().getByLabelText("확인한 주소 (선택)"), { target: { value: " https://example.invalid/list " } });
    choose(catalogForm(), "합성 목록.csv");
    press("무엇이 바뀌는지 보기");
    const shown = await screen.findByTestId("catalog-changes");
    expect(shown.textContent).toContain("파일에 과목 3개, 분반 1,200개가 있습니다. 아직 넣지 않았습니다.새로 들어가는 분반1,200개내용이 바뀌는 분반0개그대로인 분반0개이 파일에 없어 빠지는 분반0개수업목표가 없는 분반2개");
    expect(shown.textContent).not.toMatch(/확인 필요|미확인|앱이 모르는 값/);
    press("이 목록 넣기");
    expect(await screen.findByText("2027년 1학기 과목 목록을 넣었습니다. 과목 3개, 분반 1,200개가 있습니다.")).toBeTruthy();
    const text = { term: "2027-1", sourceUrl: "https://example.invalid/list", file: "합성 목록.csv: 합성 내용" };
    expect(await server.sent("/operations/catalogs")).toEqual([{ ...text, save: "false" }, { ...text, save: "true" }]);
    await waitFor(() => expect(server.count("GET", "/operations/materials")).toBe(2));
    expect(screen.queryByTestId("catalog-changes")).toBeNull();

    fireEvent.change(catalogForm().getByLabelText("확인한 주소 (선택)"), { target: { value: "" } });
    choose(catalogForm(), "합성 목록.csv");
    press("무엇이 바뀌는지 보기");
    expect(await screen.findByText(/확인한 주소를 적지 않아 학생에게 ‘개설 미확인’으로 보입니다\./)).toBeTruthy();
    expect(screen.queryByText(/과목 목록을 넣었습니다/)).toBeNull();
  });

  it.each([[1303, true], [90, false]])("빠지는 분반이 %i개면 일부만 든 파일인지 묻는지: %s", async (unlisted, asked) => {
    await open({ catalog: () => json(200, { ...counted, changes: { ...counted.changes!, added: 5000, updated: 100, unchanged: 86, unlisted, renamed: ["합성 새 이름(X1)"] }, unknown: [{ column: "트랙", value: "합성 모르는 트랙", rows: 4 }] }) });
    choose(catalogForm(), "합성.csv");
    press("무엇이 바뀌는지 보기");
    const changes = await screen.findByTestId("catalog-changes");
    const shown = changes.textContent;
    expect([shown!.includes("지금 목록의 절반이 넘게 빠집니다."), changes.querySelector("p.notice") !== null]).toEqual([asked, asked]);
    expect(shown).toContain("이미 담은 학생에게 ‘확인 필요’로 알립니다.");
    expect(shown).toContain("이름이나 학점이 바뀌는 과목 1개: 합성 새 이름(X1)");
    expect(shown).toContain("트랙 ‘합성 모르는 트랙’ 4줄");
  });

  it("시연에서는 바뀌는 것만 보여 주고 넣기와 지금 목록 받기를 권하지 않는다", async () => {
    const server = await open({ operator: "sample" });
    expect(screen.queryByRole("link", { name: "2026년 2학기 목록 받기" })).toBeNull();
    fireEvent.click(catalogForm().getByRole("button", { name: "예시로 해 보기" }));
    expect((await screen.findByTestId("catalog-changes")).textContent).toContain("시연은 여기까지입니다.");
    expect(screen.queryByRole("button", { name: "이 목록 넣기" })).toBeNull();
    expect(await server.sent("/operations/catalogs")).toEqual([{ term: "2027-1", sourceUrl: "", save: "false", file: "catalog-example.csv: 과목코드,분반\nX1,A\n" }]);
  });

  it("넣는 사이에 고칠 곳이 생기면 넣었다고 하지 않는다", async () => {
    const server = await open({ catalog: ({ body }) => json(200, (body as FormData).get("save") === "true" ? { ...counted, changes: null, problemCount: 1, problems: [{ line: 3, message: "합성 새 문제" }] } : counted) });
    choose(catalogForm(), "합성.csv");
    press("무엇이 바뀌는지 보기");
    await screen.findByTestId("catalog-changes");
    press("이 목록 넣기");
    expect((await screen.findByTestId("file-problems")).textContent).toContain("3번째 줄 합성 새 문제");
    expect(server.count("GET", "/operations/materials")).toBe(1);
    expect(screen.queryByText(/과목 목록을 넣었습니다/)).toBeNull();
  });
});

describe("학사 자료의 상태", () => {
  it("졸업 기준이 몇 학번까지 있고 무엇을 더 확인해야 하는지 알린다", async () => {
    await open();
    expect(screen.getByText(/졸업 기준은 2016학번부터 2026학번까지 있습니다/).textContent).toContain("2027학번부터는 학교 기준을 확인해 넣기 전까지 졸업 점검이 ‘확인 필요’로 나옵니다.");
    expect(screen.getByText("졸업 기준 4개 보기 (확인이 더 필요한 기준 1개)")).toBeTruthy();
    expect(within(screen.getByTestId("graduation-rules")).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "합성 인증 입학 연도로 나누지 않음 · 확인 필요 · 학교 안내",
      "합성 총학점 130학점 · 2016학번부터 2026학번까지 · 학교 안내",
      "합성 작품 학과나 학교의 확인 · 2023학번까지 · 학교 안내",
      "합성 면제 해당 없음 · 2024학번 · 학교 안내",
    ]);
    expect(within(screen.getByTestId("academic-sources")).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "합성 교육과정트랙 2개 · 2027-01-01 확인확인한 곳",
      "합성 제도제도 1개 · 2027-01-02 확인",
      "AI 사용오늘 3번 썼습니다. 하루 한도는 앱 전체 50번, 한 계정 10번이고, 한도를 넘으면 AI 없이 정해진 기준으로 답합니다.",
      "저장 공간1,234MB 남았습니다. 300MB보다 적게 남으면 학습 자료 PDF를 받지 않습니다.",
    ]);
  });

  it("다음 학기 목록과 기준이 모두 있으면 없다고 하지 않는다", async () => {
    await open({ found: { cohorts: [2016, 2027], rules: base.rules.slice(1), catalogs: [{ ...base.catalogs[0]!, term: "2027-1", verified: true, sourceUrl: "https://example.invalid/list" }], roadmaps: [card("S1", "합성 하나")] } });
    expect(screen.getByText("학생에게 공개한 로드맵이 1개 있어요")).toBeTruthy();
    expect(screen.queryByText(/2028학번부터는/)).toBeNull();
    expect(screen.getByText("졸업 기준 3개 보기")).toBeTruthy();
    expect(screen.queryByText(/미확인/)).toBeNull();
    expect(within(screen.getByTestId("loaded-catalogs")).getByRole("link", { name: "확인한 곳" }).getAttribute("href")).toBe("https://example.invalid/list");
  });
});
