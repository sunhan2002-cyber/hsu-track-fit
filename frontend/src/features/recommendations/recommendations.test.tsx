import { careerFixture } from "../../test/careerFixture";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { buildRoutes } from "../../app/router";
import { createFakeServer, deferred, json, sessionRequired, students } from "../../test/fakeServer";
import { loadDemoRecommendations, programs } from "./data";
import { programStatus, recommendPrograms, type HistorySignal, type PlanPreview, type RecommendationLoader } from "./model";
import { Recommendations } from "./Recommendations";

afterEach(cleanup);

const profile = { studentId: "A", trackIds: ["track-a"], cohortYear: 2026, goal: null };
const demo = programs[3];
const at = (value: string) => Date.parse(value);

it("모집 시작은 포함하고 마감은 제외하며, 미확인과 대상 불일치를 숨기지 않는다", () => {
  const window = demo.application!;
  expect(programStatus(demo, profile, at(window.opensAt) - 1)).toBe("upcoming");
  expect(programStatus(demo, profile, at(window.opensAt))).toBe("open");
  expect(programStatus(demo, profile, at(window.closesAt) - 1)).toBe("open");
  expect(programStatus(demo, profile, at(window.closesAt))).toBe("closed");
  expect(programStatus({ ...demo, source: { ...demo.source, label: " " } }, profile, at(window.opensAt))).toBe("unknown");
  expect(programStatus({ ...demo, eligibility: { trackIds: ["track-b"] } }, profile, at(window.opensAt))).toBe("ineligible");
  expect(programStatus(programs[0], profile, at(window.opensAt))).toBe("unknown");
});

it("직접 입력을 우선하고 이력이 상반되면 추정 근거를 제외한다", () => {
  const history: HistorySignal[] = [
    { type: "activity", label: "발표 연습", tag: "presentation", level: "needs-practice" },
    { type: "course", label: "발표 활용", tag: "presentation", level: "demonstrated" },
  ];
  const ranked = recommendPrograms([...programs, programs[0]], profile, ["presentation"], history, [], at(demo.application!.opensAt));
  expect(ranked.filter((item) => item.program.id === programs[0].id)).toHaveLength(1);
  expect(ranked[0].input).toEqual(["presentation"]);
  expect(ranked.every((item) => item.estimated.length === 0)).toBe(true);
  const empty = recommendPrograms(programs, profile, [], [], [], at(demo.application!.opensAt));
  expect(empty.every((item) => item.score === 0)).toBe(true);
});

it("학생 번호는 개발용 학생에게만 적는다", async () => {
  const line = async (studentId: string) => {
    render(<Recommendations profile={{ ...profile, studentId }} />);
    const text = (await screen.findByText(/현재 목표/)).textContent;
    cleanup();
    return text;
  };
  expect([await line("SYN-STU-02"), await line("SYN-HSU-T1-1a2b"), await line("ACC-1")]).toEqual(["학생 SYN-STU-02 · 현재 목표 미정", "현재 목표 미정", "현재 목표 미정"]);
});

it("출처, 목표 탐색을 보여 주고 고른 것만 승인 화면에 넘긴다", async () => {
  const confirm = vi.fn<(preview: PlanPreview) => void>();
  render(<Recommendations profile={profile} onConfirmPreview={confirm} client={createFakeServer({"GET /careers":()=>json(200,careerFixture("A"))}).api} />);
  await screen.findByText("현재 목표 미정", { exact: false });
  const choose = await screen.findByRole("button", { name: "서비스 기획자 목표로 담기" });
  expect(choose.getAttribute("aria-pressed")).toBe("false");
  const official = screen.getByRole("heading", { name: "한성인 프레젠테이션 대회" }).closest("article")!;
  fireEvent.click(within(official).getByText("근거 보기"));
  expect(within(official).getByRole("link").getAttribute("href")).toMatch(/hansung\.ac\.kr/);
  expect(screen.queryByText("보완할 역량")).toBeNull();
  const add = () => within(screen.getByTestId("save-dock")).getByRole("button", { name: /로드맵에 넣기$/ });
  expect(add().hasAttribute("disabled")).toBe(true); // 고른 것이 없으면 넘길 것도 없다
  expect(within(screen.getByRole("heading", { name: "발표와 글쓰기 (표본)" }).closest("article")!).getByText(/과거 개설 참고/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "발표와 글쓰기 (표본) 담기" }));
  fireEvent.click(choose);
  expect(screen.getByText("현재 목표 미정", { exact: false })).toBeTruthy();
  expect(confirm).not.toHaveBeenCalled();
  expect(add().textContent).toBe("1개 로드맵에 넣기");
  fireEvent.click(add());
  expect(confirm).toHaveBeenCalledExactlyOnceWith({
    term: "2027-1", studentId: "A", goal: "서비스 기획자",
    items: [expect.objectContaining({ kind: "general", courseId: "SYN-COURSE-02", offering: "past", offeredTerm: "2026-2", sourceKind: "synthetic" })],
  });
});

it("직업 카드에서 담은 과목도 함께 넘기고, 계획이 바뀌면 카드의 상태를 새로 읽는다", async () => {
  const confirm = vi.fn<(preview: PlanPreview) => void>(), server = createFakeServer({ "GET /careers": () => json(200, careerFixture("A")) });
  const load = (roadmapVersion: number): RecommendationLoader => async (mine, signal) => ({
    ...(await loadDemoRecommendations(mine, signal)), basis: { studentId: "A", historyVersion: 0, roadmapId: "R", roadmapVersion } as never,
  });
  const show = (version: number) => <Recommendations profile={profile} load={loads[version]} onConfirmPreview={confirm} client={server.api} />;
  const loads = [load(1), load(2)];
  const view = render(show(0));
  fireEvent.click(await screen.findByRole("button", { name: "검증 조사론 담기" }));
  expect(screen.getByRole("button", { name: "검증 조사론 담았어요" })).toBeTruthy();
  fireEvent.click(within(screen.getByTestId("save-dock")).getByRole("button", { name: "1개 로드맵에 넣기" }));
  expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ items: [expect.objectContaining({ courseId: "SYN-COURSE-77", offering: "unverified", reason: expect.stringContaining("사용자 조사") })] }));
  expect(server.count("GET", "/careers")).toBe(1);
  view.rerender(show(1));
  await waitFor(() => expect(server.count("GET", "/careers")).toBe(2));
});

it("과목 소감이 순서를 바꾼 까닭을 맞는 점과 다른 점으로 나눠 적고, 반영한 소감이 없으면 적지 않는다", async () => {
  const load: RecommendationLoader = async (mine, signal) => {
    const data = await loadDemoRecommendations(mine, signal);
    const notes = [{ effect: "down", text: "합성 시험 근거" }, { effect: "up", text: "합성 과제 근거" }, { effect: "up", text: "합성 주제 근거" }] as const;
    return { ...data, courses: data.courses.map((course, index) => ({ ...course, notes: index === 0 ? notes : [] })) };
  };
  render(<Recommendations profile={profile} load={load} />);
  const [first] = (await loadDemoRecommendations(profile, new AbortController().signal)).courses;
  const row = (await screen.findByRole("heading", { name: first!.title })).closest("article")!;
  expect(within(row).getByText("소감과 맞는 점 · 합성 과제 근거 · 합성 주제 근거")).toBeTruthy();
  expect(within(row).getByText("소감과 다른 점 · 합성 시험 근거")).toBeTruthy();
  expect(screen.getAllByText(/^소감과/)).toHaveLength(2);
});

it("연결 응답의 잔여 구분과 수치를 변경하지 않고 오류 뒤 재시도한다", async () => {
  const { courses } = await loadDemoRecommendations(profile, new AbortController().signal);
  const [candidate, past] = courses;
  const load = vi.fn<RecommendationLoader>().mockRejectedValueOnce(new Error("조회 실패"))
    .mockResolvedValue({ kind: "connected", courses: [
      candidate, { ...past, offering: "confirmed" },
      { ...candidate, id: "confirmed", title: "공식 확인 계약 표본", offering: "confirmed", source: programs[0].source },
    ], observed: [], graduation: [
      { ruleId: "R", area: "교양", status: "확인 필요", remainingCredits: null, explanation: "대체인정 증빙 없음" },
      { ruleId: "Q", area: "전공", status: "미충족", remainingCredits: 3, explanation: "필수 과목 미이수" },
    ] });
  render(<Recommendations profile={profile} load={load} />);
  expect(screen.getByRole("status").textContent).toContain("불러오고");
  const alert = await screen.findByRole("alert");
  fireEvent.click(within(alert).getByRole("button"));
  await screen.findByText("대체인정 증빙 없음");
  expect(screen.getByText(/미충족.*잔여 3학점/)).toBeTruthy();
  expect(screen.getByText(/2026-2.*과거 개설 참고/)).toBeTruthy();
  expect(screen.getByText(/2027-1.*개설 미확인/)).toBeTruthy();
  expect(screen.getByText(/ · 2027-1 · 개설 확인$/)).toBeTruthy();
});

it("학생 전환 시 기존 추천에서 골랐던 후보를 지운다", async () => {
  let student = students.noGoal;
  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student, scopeId: "same-owner" }),
  });
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/results?view=recommendations"] });
  render(<RouterProvider router={router} />);
  const choice = /^발표 실습 워크숍 담/; // 담기 전에는 '담기', 담은 뒤에는 '담았어요'
  fireEvent.click(await screen.findByRole("button", { name: choice }));
  expect(screen.getByRole("button", { name: choice }).getAttribute("aria-pressed")).toBe("true");
  student = students.withGoal;
  await act(async () => fireEvent.focus(window));
  await screen.findByText(/학생 SYN-STU-02 · 현재 목표/);
  expect((await screen.findByRole("button", { name: choice })).getAttribute("aria-pressed")).toBe("false");
  server.routes["GET /demo/sessions/current"] = sessionRequired;
  await act(async () => fireEvent.focus(window));
  expect(await screen.findByText(/세션이 만료/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: choice })).toBeNull();
});

const basis = { studentId: "A", historyVersion: 2, roadmapId: "P", roadmapVersion: 1, catalogs: { official: "2" } };
const evidence = "https://www.hansung.ac.kr/CreCon/2781/subview.do";
const areas = [
  { areaId: "MAJ", label: "전공 학점", ruleId: "MAJ-1", metric: "credits", status: "missing",
    remaining: 6, projectedRemaining: 0, reason: "전공 이수 부족", sourceStatus: "synthetic", sources: [] },
  { areaId: "CAP", label: "AI응용 캡스톤", ruleId: "CAP-1", metric: "evidence", status: "met",
    remaining: null, projectedRemaining: null, reason: "면제 승인 확인", sourceStatus: "verified", sources: [evidence] },
  { areaId: "CORP", label: "기업연계", ruleId: "CORP-1", metric: "evidence", status: "missing",
    remaining: 1, projectedRemaining: 1, reason: "기업연계 증빙 필요", sourceStatus: "verified", sources: [evidence] },
  { areaId: "UNK", label: "불명 조합", ruleId: null, metric: "credits", status: "needs_review",
    remaining: null, projectedRemaining: null, reason: "트랙 조합 확인 필요", sourceStatus: "needs_review", sources: [] },
];
const linkedRecommendation: RecommendationLoader = async (student, signal) => {
  const result = await loadDemoRecommendations(student, signal);
  return { ...result, basis: { ...basis, studentId: student.studentId }, kind: "connected",
    courses: result.courses.map((course, index) => index === 0 ? { ...course, ruleId: "MAJ-1" } : course) };
};

it("같은 서버 기준의 ruleId만 추천에 연결하고 학점·증빙·불명 수치를 구분한다", async () => {
  const server = createFakeServer({ "GET /graduation?roadmapId=P": () => json(200, { basis, areas }) });
  render(<Recommendations profile={profile} client={server.api} load={linkedRecommendation} />);
  const summary = await screen.findByRole("heading", { name: "전공 학점" });
  const card = within(summary.closest("article")!);
  expect(card.getByText("확정 잔여")).toBeTruthy();
  expect(card.getByText("6학점")).toBeTruthy();
  expect(card.getByText("예상 잔여")).toBeTruthy();
  expect(card.getByText("0학점")).toBeTruthy();
  expect(screen.getByText("연결된 졸업 요건 · 전공 학점")).toBeTruthy();
  const capstone = within(screen.getByRole("heading", { name: "AI응용 캡스톤" }).closest("article")!);
  expect(capstone.getByText("충족")).toBeTruthy();
  expect(capstone.getByRole("link").getAttribute("href")).toBe(evidence);
  expect(capstone.queryByText(/학점/)).toBeNull();
  const company = within(screen.getByRole("heading", { name: "기업연계" }).closest("article")!);
  expect(company.getByText("부족")).toBeTruthy();
  expect(company.getAllByText("1건")).toHaveLength(2);
  const unknown = within(screen.getByRole("heading", { name: "불명 조합" }).closest("article")!);
  expect(unknown.getByText("확인 필요")).toBeTruthy();
  expect(unknown.queryByText("0학점")).toBeNull();
});

it("다른 기준의 졸업 수치를 합치지 않고 현재 교과 후보를 유지한다", async () => {
  const server = createFakeServer({ "GET /graduation?roadmapId=P": () => json(200, {
    basis: { ...basis, roadmapVersion: 2 }, areas,
  }) });
  render(<Recommendations profile={profile} client={server.api} load={linkedRecommendation} />);
  await screen.findByText(/기준 버전이 달라/);
  expect(screen.getByRole("heading", { name: "자료구조 기초 (표본)" })).toBeTruthy();
  expect(screen.queryByText("0학점")).toBeNull();
  expect(screen.queryByText(/연결된 졸업 요건/)).toBeNull();
});

it("학생 범위가 바뀐 뒤 늦게 도착한 졸업 자료를 폐기한다", async () => {
  const previous = deferred<Response>();
  const server = createFakeServer({
    "GET /graduation?roadmapId=P": () => server.count("GET", "/graduation?roadmapId=P") === 1
      ? previous.promise : json(200, { basis: { ...basis, studentId: "B" }, areas: [] }),
  });
  const view = render(<Recommendations key="A" profile={profile} client={server.api} load={linkedRecommendation} />);
  await waitFor(() => expect(server.count("GET", "/graduation?roadmapId=P")).toBe(1));
  view.rerender(<Recommendations key="B" profile={{ ...profile, studentId: "B" }} client={server.api} load={linkedRecommendation} />);
  await screen.findByText("표시할 잔여 영역이 없습니다.");
  await act(async () => previous.resolve(json(200, { basis, areas })));
  expect(server.calls.find((call) => call.path === "/graduation?roadmapId=P")?.signal?.aborted).toBe(true);
  expect(screen.queryByText("6학점")).toBeNull();
});

it("늦게 도착한 A 학생의 추천으로 B 후보를 덮어쓰지 않는다", async () => {
  const previous = deferred<Awaited<ReturnType<RecommendationLoader>>>();
  const load = vi.fn<RecommendationLoader>((student, signal) =>
    student.studentId === "A" ? previous.promise : loadDemoRecommendations(student, signal));
  const view = render(<Recommendations key="A" profile={profile} load={load} />);
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  const oldSignal = load.mock.calls[0][1];
  view.rerender(<Recommendations key="B" profile={{ ...profile, studentId: "B" }} load={load} />);
  await screen.findByRole("heading", { name: "발표와 글쓰기 (표본)" });
  const old = await loadDemoRecommendations(profile, oldSignal);
  await act(async () => previous.resolve({ ...old, courses: old.courses.map((course) => ({ ...course, title: "A 학생 후보" })) }));
  expect(oldSignal.aborted).toBe(true);
  expect(screen.queryByRole("heading", { name: "A 학생 후보" })).toBeNull();
});

it("official application closing time is respected even when eligibility is unknown",()=>{
 const p={...programs[3],eligibility:"unknown" as const,source:{kind:"official" as const,label:"학교 공고",url:"https://hsportal.hansung.ac.kr/ko/program/all/view/1",checkedOn:"2026-12-30"}};
 expect(programStatus(p,{studentId:"TEST",trackIds:[],cohortYear:2026,goal:null},Date.parse(p.application!.closesAt))).toBe("closed");
});
