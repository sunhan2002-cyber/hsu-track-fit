import {afterEach,it,expect,vi} from "vitest";
import {cleanup,render,screen,fireEvent,waitFor,within} from "@testing-library/react";
import {AiCareers} from "./AiCareers";
import {createFakeServer,json,apiError,deferred} from "../../test/fakeServer";
import {careerFixture} from "../../test/careerFixture";
import type {PlanCandidate} from "./model";
afterEach(cleanup);
const ready=()=>careerFixture("A",1);
const pending=()=>({...ready(),careers:[],status:"not_generated" as const,cached:false});
function open(server:ReturnType<typeof createFakeServer>){return render(<AiCareers client={server.api} studentId="A" historyVersion={1} picks={{items:[],toggle:vi.fn()}} onSelect={vi.fn()} onSkills={vi.fn()}/>);}
it("status load never generates; click once shows exact input evidence",async()=>{
 const server=createFakeServer({"GET /careers":()=>json(200,pending()),"POST /careers":()=>json(200,{...ready(),cached:false})});open(server);
 const button=await screen.findByRole("button",{name:"AI 진로 추천받기"});expect(server.count("POST","/careers")).toBe(0);fireEvent.click(button);
 await screen.findByRole("heading",{name:"서비스 기획자"});expect(screen.getByText(/목표 · 서비스 기획 탐색/)).toBeTruthy();expect(server.count("POST","/careers")).toBe(1);
 expect(screen.getByText("입력한 목표와 연결")).toBeTruthy();expect(screen.getByText(/다음 탐색/)).toBeTruthy();
});
it("cached careers need no generation and cannot trigger another paid call",async()=>{
 const server=createFakeServer({"GET /careers":()=>json(200,ready())});open(server);await screen.findByText("저장된 추천 재사용 · 추가 API 호출 없음");
 expect(screen.queryByRole("button",{name:"AI 진로 추천받기"})).toBeNull();expect(server.count("POST","/careers")).toBe(0);
});
it("API failure displays no static fallback and does not retry",async()=>{
 const server=createFakeServer({"GET /careers":()=>json(200,pending()),"POST /careers":()=>apiError(503,"CAREER_MODEL_UNAVAILABLE","AI 연결에 실패했습니다.")});open(server);
 fireEvent.click(await screen.findByRole("button",{name:"AI 진로 추천받기"}));await screen.findByRole("alert");expect(screen.queryByRole("heading",{name:"서비스 기획자"})).toBeNull();expect(server.count("POST","/careers")).toBe(1);
});
it("empty history disables the model call",async()=>{
 const server=createFakeServer({"GET /careers":()=>json(200,{...pending(),status:"needs_input"})});open(server);const b=await screen.findByRole("button",{name:"AI 진로 추천받기"});expect((b as HTMLButtonElement).disabled).toBe(true);expect(server.count("POST","/careers")).toBe(0);
});
it("late result after unmount cannot affect the next student view",async()=>{
 const late=deferred<Response>();const server=createFakeServer({"GET /careers":()=>json(200,pending()),"POST /careers":()=>late.promise});const view=open(server);fireEvent.click(await screen.findByRole("button",{name:"AI 진로 추천받기"}));view.unmount();late.resolve(json(200,ready()));await waitFor(()=>expect(server.count("POST","/careers")).toBe(1));expect(screen.queryByRole("heading",{name:"서비스 기획자"})).toBeNull();
});

/** 저장된 카드 한 장을 연다. change로 카드의 값을 바꾼다. */
async function openCard(change: (card: ReturnType<typeof ready>["careers"][number]) => object = () => ({}), items: PlanCandidate[] = []) {
  const result = ready(), toggle = vi.fn();
  result.careers = result.careers.map((card) => ({ ...card, ...change(card) }));
  const server = createFakeServer({ "GET /careers": () => json(200, result) });
  render(<AiCareers client={server.api} studentId="A" historyVersion={1} picks={{ items, toggle }} onSelect={vi.fn()} onSkills={vi.fn()} />);
  const card = (await screen.findByRole("heading", { name: "서비스 기획자" })).closest("article")!;
  return { card, toggle };
}
const group = (card: HTMLElement, name: string) => within(card).getByRole("heading", { name }).closest("section")!;

it("필요한 역량을 준비한 것, 배우거나 계획한 것, 부족한 것으로 나누고 근거를 학기와 함께 적는다", async () => {
  const { card } = await openCard();
  expect(within(card).getAllByRole("heading", { level: 5 }).map((heading) => heading.textContent)).toEqual(["준비한 역량 1개", "배우는 중이거나 계획한 역량 1개", "부족한 경험 2개"]);
  const done = group(card, "준비한 역량 1개");
  expect(done.textContent).toContain("통계 해석검증 통계(2026년 1학기 이수), 검증 경진대회(활동)");
  expect(within(done).getAllByRole("list")).toHaveLength(1); // 채울 것이 없으면 빈 목록을 만들지 않는다.
  expect(group(card, "배우는 중이거나 계획한 역량 1개").textContent).toContain("화면 설계검증 설계(2027년 1학기 계획), 검증 실습(2026년 2학기 수강 중)");
  const gaps = group(card, "부족한 경험 2개");
  expect(within(gaps).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["검증 조사 실습 담기", "검증 조사론 담기", "검증 조사 캠프 담기"]);
  expect(gaps.textContent).toContain("필수교양 · 3학점 · 2026-2 과거 개설 참고");
  expect(gaps.textContent).toContain("전공 · 3학점 · 3학년 1학기"); // 두 트랙에서 이수구분이 다르면 전공이라고만 적는다.
  expect(gaps.textContent).toContain("비교과 · 검증 기관");
  expect(gaps.textContent).toContain("현장 경험내 트랙의 과목과 지금 신청하는 비교과에서는 채울 것을 찾지 못했습니다.");
  expect(within(gaps).getAllByText(/찾지 못했습니다/)).toHaveLength(1);
});

it("부족한 경험을 채울 것을 이유와 함께 담고, 위의 목록에서 담은 같은 과목이면 그것을 뺀다", async () => {
  const other: PlanCandidate = { kind: "major", id: "required:SYN-COURSE-77", title: "검증 조사론", courseId: "SYN-COURSE-77" };
  const { card, toggle } = await openCard(undefined, [other]);
  const first = within(card).getByRole("button", { name: "검증 조사 실습 담기" });
  expect(first.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(first);
  expect(toggle).toHaveBeenLastCalledWith({
    kind: "general", id: "course:SYN-COURSE-76", title: "검증 조사 실습", courseId: "SYN-COURSE-76", sourceKind: "official", offeredTerm: "2026-2", offering: "past",
    reason: "'서비스 기획자'에 필요한 역량 '사용자 조사'의 부족한 경험을 채우려고 담았습니다.", source: expect.objectContaining({ checkedOn: "2026-12-20" }),
  });
  fireEvent.click(within(card).getByRole("button", { name: "검증 조사 캠프 담기" }));
  expect(toggle).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "program", id: "SYN-PROGRAM-77", sourceKind: "official", reason: expect.stringContaining("사용자 조사") }));
  const chosen = within(card).getByRole("button", { name: "검증 조사론 담았어요" });
  expect(chosen.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(chosen);
  expect(toggle).toHaveBeenLastCalledWith(other);
});

it("위의 목록에서 담은 비교과는 카드에서도 담은 것으로 보인다", async () => {
  const other: PlanCandidate = { kind: "program", id: "SYN-PROGRAM-77", title: "검증 조사 캠프" };
  const { card } = await openCard(undefined, [other, { kind: "program", id: "SYN-PROGRAM-78", title: "다른 캠프" }]);
  expect(within(card).getAllByRole("button", { pressed: true }).map((button) => button.getAttribute("aria-label"))).toEqual(["검증 조사 캠프 담았어요"]);
});

it("여러 역량을 채우는 과목의 출처는 한 번만 적고, 해당하는 역량이 없는 묶음은 만들지 않는다", async () => {
  const gap = ready().careers[0].needs[2];
  const { card } = await openCard(() => ({ needs: [gap, { ...gap, ability: "자료 정리" }] }));
  expect(within(card).getAllByRole("heading", { level: 5 }).map((heading) => heading.textContent)).toEqual(["부족한 경험 2개"]);
  expect(within(card).getAllByText(/^검증 조사 실습 · 2026-2 과목 목록/)).toHaveLength(1);
});

it("공식 진로로 적은 트랙과 모든 출처를 확인일과 함께 적고, AI가 쓴 부분을 밝힌다", async () => {
  const { card } = await openCard();
  expect(within(card).getByText("검증 트랙(내 트랙), 다른 트랙")).toBeTruthy();
  const sources = within(card).getByText("근거와 출처").closest("details")!;
  expect(within(sources).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "목표 · 서비스 기획 탐색",
    "수강·이수 입력 · 검증 통계 · 2026-1 · 이수",
    "활동 입력 · 검증 경진대회 자료를 모았다 · 자료 조사 활용 경험",
    "검증 트랙 안내의 진로 · 서비스 기획자 · 확인 2027-01-01 안내 열기 (새 탭)",
    "다른 트랙 안내의 진로 · 모바일 서비스 기획자 · 확인 2027-01-01 안내 열기 (새 탭)",
    "검증 조사 실습 · 2026-2 과목 목록(확인 필요) · 확인 2026-12-20 출처 열기 (새 탭)",
    "검증 조사 캠프 · 검증 공고 · 확인 2027-01-01 출처 열기 (새 탭)",
  ]);
  expect(sources.textContent).toContain("AI가 2027-01-02에 쓴 제안입니다.");
  expect(within(card).getByText("검증용 기획서 한 편")).toBeTruthy();
});

it("역량이나 공식 트랙을 찾지 못한 답도 나머지를 보여 준다", async () => {
  const { card } = await openCard(() => ({ needs: [], tracks: [], portfolio: "" }));
  expect(card.querySelector(".needs")).toBeNull();
  expect(within(card).queryByText("포트폴리오 예시")).toBeNull();
  expect(within(card).getByText("학교 트랙 안내에 같은 이름의 진로가 없습니다.")).toBeTruthy();
  expect(within(card).getByText("직무 탐색")).toBeTruthy();
});

it("AI를 쓰기 전에도 학교가 안내하는 내 트랙의 진로를 보여 주고, 공식 안내가 없는 트랙이면 칸을 만들지 않는다", async () => {
  const guide = { ...pending(), madeAt: null };
  const view = open(createFakeServer({ "GET /careers": () => json(200, guide) }));
  const list = (await screen.findByText("학교가 안내하는 내 트랙의 진로")).closest("details")!;
  expect(within(list).getByRole("listitem").textContent).toBe("검증 트랙 · 서비스 기획자, 검증 분석가 안내 열기 (새 탭)");
  view.unmount();
  open(createFakeServer({ "GET /careers": () => json(200, { ...guide, trackGuide: { ...guide.trackGuide, tracks: [] } }) }));
  await screen.findByRole("button", { name: "AI 진로 추천받기" });
  expect(screen.queryByText("학교가 안내하는 내 트랙의 진로")).toBeNull();
});
