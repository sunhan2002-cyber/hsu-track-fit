/**
 * 2주차 세 페르소나 E2E (W2-GH-04): 직접 입력(W2-INT-01) · 이력 파일(W2-INT-02) · 예외 확인(W2-INT-03) · 추천 엔진 실패(W2-INT-04).
 *
 * 화면은 실제 서버·DB에 붙어 있고 응답을 꾸며 내지 않는다(저장 응답을 늦추기만 한다).
 * week2Api: 서버에 재겸 week2-v1(이력·비교과 계획·졸업 점검·추천)이 있는지. 없으면 그 검사는 통과로 적지 않고 skipped와 이유를 남긴다.
 * 서버는 과목 추천 엔진(원광) 없이 뜬다. 이때 실제로 주는 과목 후보는 졸업 규칙이 고른 필수 과목뿐이며, 이 후보의 승인은 W2-REAL-*가 본다.
 * 전공·교양을 함께 고르는 화면은 우영 합성 표본을 켜서(showSamples) 확인한다. 엔진이 답하는 경우는 서버 폴더에 원광 엔진이 있으면 그 엔진으로,
 * 그리고 늘 대역으로도 확인한다. 엔진이 실패하는 경우는 대역이 TimeoutError를 낸다.
 * aiAppliedRules·wongwangEngine: 서버 폴더에 선한 PR #9의 AI응용학과 규칙, 원광 엔진이 있는지. 없으면 그 검사도 skipped로 남긴다.
 * 페르소나마다 브라우저 컨텍스트(소유자)가 달라 서로 영향을 주지 않으므로 동시에 실행한다. 엔진은 서버를 다시 띄워 마지막에 확인한다.
 */
import fs from "node:fs";
import path from "node:path";

/** 비교과 표본의 모집 기간(2026-12-24~2027-01-04) 안으로 화면 시계를 고정한다. */
const BROWSER_CLOCK = "2026-12-26T12:00:00+09:00";
const CSV = "fixtures/week-02/gihoon-history.csv";
/** 선한 합성 졸업 예제와 같은 이력(이수 9·수강 중 3 + 교양 3). 서버 원장은 seed_students.py가 그 예제에서 읽는다. */
const FIFTEEN = `학기,과목코드,과목명,학점,이수구분,트랙,상태
2026-1,SYN-CORE-A,합성 전공 A,3,전공선택,1,이수
2026-1,SYN-CORE-B,합성 전공 B,3,전공선택,1,이수
2026-1,SYN-CORE-C,합성 전공 C,3,전공선택,1,이수
2026-2,SYN-CORE-D,합성 전공 D,3,전공선택,1,수강 중
2026-1,SYN-LIBERAL,합성 교양,3,교양선택,,이수
`;
const pick = {
  major: "자료구조 기초 (표본) 담기",
  general: "발표와 글쓰기 (표본) 담기",
  program: "발표 실습 워크숍 담기",
  required: "시연 전공기초 입문 담기", // 서버 졸업 규칙이 고른 필수 과목
  engineMajor: "시연 데이터 분석 실습 담기", // 대역 엔진(stand_in)이 서버 과목 목록에서 돌려준 과목
  engineGeneral: "시연 발표와 토론 담기",
};
/** 화면 이름이 들어 있는 주요 메뉴와 그 안의 탭. 탭이 없으면 메뉴를 누르자마자 그 화면이다. */
const places = { "추천": ["물어보기", "추천"], "내 이력": ["내 기록", "내 이력"], "학기 돌아보기": ["내 기록", "학기 돌아보기"], "포트폴리오": ["내 기록", "포트폴리오"], "로드맵": ["로드맵"], "로드맵 현황": ["이번 주", "로드맵 현황"] };
const REQUIRED = "major:required:SYN-BASIC-REGULAR";
/** 합성 표본이 아니라 서버가 그 학생에게 실제로 준 후보(졸업 규칙이 고른 필수 과목)로 확인하는 승인 (W2-GH-03). */
const REAL = {
  "W2-REAL-BASIS": "15학점 중 이수 9·수강 중 3인 학생: CSV 승인 뒤 확정 잔여 6·예상 잔여 3과 필수 미이수가 나오고, 서버가 그 필수 과목만 추천한다",
  "W2-REAL-CANCEL": "서버가 준 후보의 미리보기와 승인 화면을 열었다 취소 → 저장 0회",
  "W2-REAL-HISTORY-CHANGED": "추천을 받은 뒤 이력이 바뀌면 승인해도 저장하지 않고, 추천을 다시 받게 한다",
  "W2-REAL-STALE-SCOPE": "화면이 모르는 사이 서버의 학생이 바뀐 뒤 승인 → 저장 0회, 새 학생의 추천으로 바뀐다",
  "W2-REAL-409-REAPPROVE": "승인 직전 다른 탭이 저장 → 409로 저장하지 않고, 최신본과 다시 비교한 뒤 빠르게 두 번 눌러도 한 번만 저장",
  "W2-REAL-PLANNED": "저장한 계획으로 다시 점검하면 확정 잔여 6은 그대로, 예상 잔여는 0이 되고 필수 미이수가 사라진다(새로고침 뒤에도)",
  "W2-REAL-LATE-RESPONSE": "승인 저장 응답이 늦는 사이 학생 전환 → 늦은 결과를 새 학생에게 반영하지 않는다",
  "W2-P3-UNKNOWN-CODE": "졸업 잔여가 나온 화면에서 트랙 코드를 모르는 학생으로 전환 → 새 응답을 기다리는 동안에도 이전 결과가 없고, 확인 사유·출처만 나오며 과목을 강제로 추천하지 않는다",
};
const AI_WAIVER = "AI응용학과 25학번·2027-02 졸업 예정: 6학기 면제가 승인된 학생만 캡스톤이 충족이고(승인 대기는 부족), 기업연계는 부족으로 남는다";
const SELF_APPROVAL = "면제 승인을 기다리는 학생이 활동 이름이나 요청에 승인 증빙 코드를 적어도 면제가 되지 않는다";
const REAL_ENGINE = "원광 엔진이 준 전공·교양과 비교과 선택 → 취소 0회 → 승인한 것만 2027-1에 한 번 저장·복원 (목표 없는 학생의 직접 입력, 모델 호출 없음)";
const REAL_REQUIRED = "원광 엔진: 졸업 점검의 필수 미이수가 같은 규칙·이유로 맨 앞에 나오고, 승인하면 필수 후보에서 빠지며 확정 잔여는 그대로다";
const REVIEW = "원광 엔진: 한 과목의 소감만 저장되고, 더 배우고 싶은 주제의 과목이 앞으로 간 까닭이 학기 돌아보기와 추천에 같게 나오며, 새로고침해도 남고 다른 학생에게는 보이지 않는다";
const PDF_AGAIN = "과목 추천 엔진이 실패한 서버·같은 브라우저에서 PDF → 문항 확인 → 풀이 → 결과가 되고, 서버를 다시 띄워도 결과와 이력·계획이 남는다 (가짜 모델)";
const NO_API = "서버에 week2-v1 API가 없음(재겸 W2-JG-01·02·03 병합 전)";
const NO_AI_RULES = "서버에 AI응용학과 졸업 규칙이 없음(선한 PR #9의 d540fb6 병합 전)";
const NO_ENGINE = "서버 폴더에 원광 추천 엔진(trackfit_courses)이 없음(W2-WG-02·04 병합 전)";

export async function week2Scenarios({
  browser, base, week2Api, aiAppliedRules, wongwangEngine, repoRoot, outDir, step, skip, group, expect, api, startAs, switchTo, save, addCourse, versionIs,
  watch, pdfRoundTrip, restartWithEngine,
}) {
  /** 학번·편입·대체인정이 확인되지 않은 학생. 그 칸이 없던 서버에서는 seed_students.py가 넣은 학생을 쓴다. */
  const EXCEPTION_STUDENT = week2Api ? "SYN-STU-03" : "SYN-STU-E2E-EX";
  /** 새 브라우저 컨텍스트 하나 = 새 소유자. writes는 자료를 바꾸는 요청만 센다(점검 계산·학생 선택 제외). */
  async function persona(label, options = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
    await ctx.addInitScript(() => sessionStorage.setItem("trackfit.demo", "1"));
    await ctx.clock.setFixedTime(new Date(BROWSER_CLOCK));
    const writes = [];
    ctx.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (request.method() !== "GET" && pathname.startsWith("/api/") && !pathname.startsWith("/api/demo/") && !pathname.endsWith("/checks")) {
        writes.push(`${request.method()} ${pathname}`);
      }
    });
    const newPage = async () => {
      const page = await ctx.newPage();
      page.setDefaultTimeout(15000);
      watch(page, label);
      return page;
    };
    const roadmap = async () => (await api(ctx, "GET", "/api/roadmaps"))[0];
    return { ctx, page: await newPage(), newPage, writes, roadmap };
  }

  const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true });
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  async function clickMenu(page, name) {
    const [group, tab] = places[name];
    await page.getByRole("navigation", { name: "주요 메뉴" }).getByRole("link", { name: group, exact: true }).click();
    if (tab) await page.getByRole("navigation", { name: `${group} 안의 화면` }).getByRole("link", { name: tab, exact: true }).click();
  }
  /** 메뉴로 옮겨 가고 그 화면의 제목이 나올 때까지 기다린다. 바로 찾으면 이전 화면의 글자를 잡을 수 있다. */
  async function menu(page, name) {
    await clickMenu(page, name);
    await page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
  }
  const plan = (roadmap) => roadmap.items.map((item) => `${item.courseId}@${item.term}`).sort();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const row = (page, key) => page.getByTestId("approval-items").locator(`[data-key="${key}"]`);
  const approve = (page) => page.getByRole("button", { name: /^승인하고 \d+개 저장$/ });
  /** 화면에서 그 요소의 가운데. 끌어다 놓기에 쓴다. */
  async function middle(locator) {
    const { x, y, width, height } = await locator.boundingBox();
    return [x + width / 2, y + height / 2];
  }

  /** 추천에서 후보를 고르고 넣기를 눌러 승인 화면을 연다. 이미 고른 후보는 넘기지 않는다(누르면 풀린다). */
  async function openApproval(page, ...candidates) {
    await showAll(page);
    for (const name of candidates) await button(page, name).click();
    await page.getByRole("button", { name: /로드맵에 넣기$/ }).click();
    await page.getByTestId("approval-items").waitFor();
  }
  /** 접어 둔 추천 목록을 모두 편다. 처음에는 앞의 몇 개만 보인다. */
  async function showAll(page) {
    await page.getByRole("heading", { name: "비교과 추천", exact: true }).waitFor();
    for (const more of await page.getByRole("button", { name: /개 더 보기$/ }).all()) await more.click();
  }
  /** 추천 화면의 졸업 잔여는 제목 줄에 개수만 보이고, 누르면 영역별로 펴진다. */
  async function openGraduation(page) {
    await page.getByRole("heading", { name: "졸업 잔여 요약", exact: true }).click();
    return page.getByTestId("recommendation-graduation");
  }
  async function chooseCsv(page, buffer, name = "history.csv") {
    await page.getByLabel("이력 파일 (엑셀·PDF·CSV)", { exact: true }).setInputFiles({ name, mimeType: "text/csv", buffer });
  }
  const sampleCsv = () => fs.readFileSync(path.join(repoRoot, CSV));
  /** 표본 파일의 오류 행을 고쳐 4행을 편집본에 넣는다(저장 전). */
  async function importSample(page) {
    await chooseCsv(page, sampleCsv());
    await button(page, "4번째 줄 고치기").click();
    await page.getByTestId("csv-rows").getByLabel("학점", { exact: true }).fill("3");
    await button(page, "고친 값으로 확인").click();
    await button(page, "고른 4행을 편집본에 넣기").click();
    await page.getByTestId("history-courses").locator('tr[data-state="new"]').nth(3).waitFor();
  }
  const historySaved = (page, version) => page.locator(`[data-testid="history"][data-version="${version}"]`).waitFor();
  /** 엔진 안내는 응답을 받자마자 나온다. 후보를 셀 수 있게 후보 목록이 그려질 때까지 기다린다(비교과는 늘 있다). */
  async function engineIs(page, status) {
    await page.locator(`[data-testid="engine-notice"][data-engine="${status}"]`).waitFor();
    await page.getByRole("heading",{name:"비교과 추천",exact:true}).waitFor();
  }
  const noEngine = week2Api ? "not_connected" : "unavailable";
  const samples = (page) => page.getByRole("button", { name: /\(표본\)/ }).count();
  /** 화면 확인용 합성 표본 과목을 켠다. 켜기 전에는 하나도 보이지 않아야 한다. */
  async function showSamples(page) {
    await engineIs(page, noEngine);
    expect((await samples(page)) === 0, "켜지 않았는데 합성 표본이 추천에 섞였습니다.");
    await page.getByRole("checkbox", { name: /합성 표본 과목도 보기/ }).check();
    await button(page, pick.major).waitFor();
  }
  /** 활동 이력 한 건을 편집본에 넣는다. */
  async function addActivity(page, type, title, more = async () => {}) {
    const form = page.getByRole("form", { name: "활동 이력 추가" });
    await form.getByLabel("종류", { exact: true }).selectOption({ label: type });
    await form.getByLabel("이름", { exact: true }).fill(title);
    await more(form);
    await form.getByRole("button", { name: "활동 이력에 추가" }).click();
    await page.getByTestId("history-activities").getByText(title).waitFor();
  }
  /** 승인 저장의 응답을 붙잡는다. 서버는 실제로 저장하고, 화면에 늦게 전달만 한다. */
  async function holdSave(page) {
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    let reached;
    const held = new Promise((resolve) => (reached = resolve));
    await page.route("**/api/roadmaps/*", async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      const response = await route.fetch();
      reached();
      await gate;
      await route.fulfill({ response }).catch(() => {}); // 화면이 이미 요청을 취소했을 수 있다
    });
    const release = async () => {
      open();
      await page.waitForTimeout(500);
      await page.unroute("**/api/roadmaps/*");
    };
    return { held, release };
  }
  /** 학생이 바뀐 추천 화면에 이전 학생의 승인 화면·저장 결과·선택이 남지 않았는지. */
  async function showsOnly(page, studentId, previousId) {
    await page.getByText(new RegExp(`학생 ${studentId} · 현재 목표`)).waitFor();
    const left = {
      approval: await page.getByTestId("approval").count(),
      done: await page.getByTestId("approval-done").count(),
      selected: await page.locator('.recommendation [aria-pressed="true"]').count(),
      previousId: await page.getByText(previousId).count(),
    };
    expect(Object.values(left).every((n) => n === 0), "전환 뒤에도 이전 학생의 선택이나 승인 화면이 남았습니다.", left);
  }

  /** 로드맵 화면의 졸업 점검. 화면 값이 서버 응답과 같은지도 함께 본다. row는 [영역, 판정, 기준, 확정, 확정 잔여, 예상, 예상 잔여]다. */
  async function graduation(ctx, page, roadmapNow) {
    const view = page.getByTestId("graduation");
    await view.waitFor();
    const server = await api(ctx, "GET", `/api/graduation${roadmapNow ? `?roadmapId=${roadmapNow.roadmapId}` : ""}`);
    const rows = await view.locator("tbody tr").evaluateAll((list) => list.map((tr) => ({ area: tr.dataset.area, status: tr.dataset.status, cells: [...tr.cells].map((td) => td.textContent), links: [...tr.querySelectorAll("a")].map((a) => a.href) })));
    expect(same(rows.map((r) => [r.area, r.status]), server.areas.map((a) => [a.areaId, a.status])), "화면의 판정이 서버와 다릅니다.", rows);
    expect(rows.every((r, i) => r.cells[7].startsWith(`${server.areas[i].reason}출처: `)), "판정 이유가 서버와 다르거나 출처가 없습니다.", rows);
    const official = (area) => area.sources.filter((s) => /^https?:/.test(s)).map((s) => new URL(s).href);
    expect(same(rows.map((r) => r.links), server.areas.map(official)), "공식 출처 링크가 서버와 다릅니다.", rows);
    return { server, rows, text: await view.innerText(), row: (area) => rows.find((r) => r.area === area)?.cells.slice(0, 7) };
  }

  // ---------------------------------------------------------------- 1. 목표 없는 학생의 직접 입력
  const directInput = () =>
    group("W2 직접 입력", async () => {
      const { ctx, page, writes, roadmap } = await persona("P1");
      await step(page, "W2-P1-START-EMPTY", "목표·비교과·이력이 모두 비어 있어도 추천까지 바로 간다", async () => {
        await startAs(page, "SYN-STU-01");
        await menu(page, "내 이력");
        await page.getByText("저장할 변경이 없습니다.", { exact: true }).waitFor();
        await page.getByRole("link", { name: week2Api ? "저장한 이력으로 추천 보기" : "이력 없이 추천 보기" }).click();
        await engineIs(page, noEngine);
        expect((await samples(page)) === 0, "기본 화면에 합성 표본 과목이 섞였습니다.");
        expect(writes.length === 0, "보기만 했는데 저장 요청이 나갔습니다.", writes);
        return { studentId: "SYN-STU-01", goal: null, engineStatus: noEngine, writes: 0 };
      });
      await step(page, "W2-P1-DIRECT-INPUT", "과목·동아리·자격증·포트폴리오·관심 분야 입력, 잘못된 칸 안내, 확인 전 저장 0회", async () => {
        await menu(page, "내 이력");
        await page.getByLabel("관심 분야 (쉼표로 구분)").fill("데이터 분석, 발표");
        const course = page.getByRole("form", { name: "과목 이력 추가" });
        await course.getByLabel("학기", { exact: true }).fill("2026-1");
        await course.getByLabel("과목코드", { exact: true }).fill("SYN-HIST-301");
        await course.getByLabel("과목명", { exact: true }).fill("합성 직접 입력 과목");
        await course.getByLabel("학점", { exact: true }).fill("세 학점");
        await course.getByLabel("이수구분", { exact: true }).selectOption({ label: "필수교양" });
        await course.getByRole("button", { name: "과목 이력에 추가" }).click();
        await course.getByText("표시된 칸을 고쳐 주세요.").waitFor();
        await course.getByLabel("학점", { exact: true }).fill("3");
        await course.getByRole("button", { name: "과목 이력에 추가" }).click();
        await page.getByTestId("history-courses").getByText("합성 직접 입력 과목 (SYN-HIST-301)").waitFor();

        await addActivity(page, "동아리", "합성 발표 동아리", async (form) => {
          await form.getByLabel("관련 역량 (선택)").selectOption({ label: "발표" });
          await form.getByLabel("역량 수준").selectOption("needs-practice");
        });
        await addActivity(page, "자격증", "합성 자격증");
        await addActivity(page, "포트폴리오", "합성 포트폴리오", async (form) => {
          const link = form.getByLabel("링크 (선택)");
          await link.fill("http://example.com/portfolio"); // 서버는 https만 받는다
          await form.getByRole("button", { name: "활동 이력에 추가" }).click();
          await form.getByText("링크는 https:// 로 시작하는 주소로 적으세요.").waitFor();
          await link.fill("https://example.com/portfolio");
        });
        expect(writes.length === 0, "확인 전에 저장 요청이 나갔습니다.", writes);
        const drafts = await page.getByText("새 이력 · 저장 전", { exact: true }).count();
        expect(drafts === 4, `편집본의 새 이력이 ${drafts}개입니다(기대 4).`);
        return { courses: 1, activities: 3, writes: 0 };
      });

      if (week2Api) {
        await step(page, "W2-P1-INPUT-SAVE-RESTORE", "확인하고 저장(이중 클릭) 1회 → 새로고침 뒤 복원 → 고른 역량이 추천 근거로 쓰임", async () => {
          await button(page, "저장하기").click();
          await shot(page, "w2-p1-history-confirm");
          await button(page, "확인하고 저장").evaluate((b) => (b.click(), b.click()));
          await historySaved(page, 1);
          await page.reload();
          await historySaved(page, 1);
          await page.getByTestId("history-activities").getByText("합성 자격증").waitFor();
          const history = await api(ctx, "GET", "/api/history");
          expect(history.courses.length === 1 && history.activities.length === 3 && same(history.interests, ["데이터 분석", "발표"]), "저장된 이력이 다릅니다.", history);
          expect(history.goal === null, "적지 않은 목표가 저장됐습니다.", history.goal);
          expect(history.courses[0].recognitionStatus === "needs_review", "학생이 적은 과목이 확인 없이 인정됐습니다.", history.courses);
          expect(same(writes, ["PATCH /api/history"]), "저장 요청이 1회가 아닙니다.", writes);
          await page.getByRole("link", { name: "저장한 이력으로 추천 보기" }).click();
          await page.getByText("더 연습하고 싶은 역량: 발표").waitFor();
          return { historyVersion: 1, patches: 1 };
        });
      } else {
        await step(page, "W2-P1-NOT-SAVED-NOTICE", "이력 저장이 없는 서버: 저장 단추 대신 안내하고, 벗어나기 전에 묻는다", async () => {
          await api(ctx, "GET", "/api/history", undefined, 404);
          await page.getByTestId("history-unsupported").waitFor();
          expect((await button(page, "저장하기").count()) === 0, "저장할 수 없는데 저장 단추가 있습니다.");
          await clickMenu(page, "추천");
          await button(page, "여기 남기").waitFor();
          await shot(page, "w2-p1-leave-dialog");
          await button(page, "여기 남기").click();
          await page.getByTestId("history-courses").getByText("합성 직접 입력 과목 (SYN-HIST-301)").waitFor();
          await clickMenu(page, "추천");
          await button(page, "변경을 버리고 이동").click();
          await engineIs(page, noEngine);
          expect(writes.length === 0, "저장할 수 없는 서버에 저장 요청이 나갔습니다.", writes);
          return { historyApi: 404, writes: 0 };
        });
        skip("W2-P1-INPUT-SAVE-RESTORE", "직접 입력한 이력 저장·복원", NO_API);
      }

      await step(page, "W2-P1-APPROVE-CANCEL", "전공·교양(켠 합성 표본)·비교과를 골라 변경 전후·이유·조건을 보고 취소 → 저장 0회", async () => {
        await menu(page, "로드맵");
        await versionIs(page, 1);
        for (const id of ["SYN-COURSE-01", "SYN-COURSE-02"]) await page.getByRole("button", { name: new RegExp(`${id}.*2027-1 삭제$`) }).click();
        await save(page); // 표본 후보와 같은 기본 계획을 비워 둔다
        await versionIs(page, 2);
        await menu(page, "추천");
        await showSamples(page);
        const before = writes.length;
        await openApproval(page, pick.major, pick.general, pick.program);
        const text = await page.getByTestId("approval-items").innerText();
        for (const part of ["문제 해결 과정을 구조화하는", "2027-1 개설 미확인 (2026-2 개설 참고)", "합성 표본입니다"]) expect(text.includes(part), `승인 화면에 '${part}'이(가) 없습니다.`, text);
        const diff = await page.getByTestId("approval-diff").innerText();
        expect(diff.includes("계획 없음") && diff.includes("자료구조 학습 실습 (SYN-COURSE-01)"), "변경 전후 표가 기대와 다릅니다.", diff);
        await shot(page, "w2-p1-approval");
        await button(page, "승인 취소").click();
        await page.getByText(/승인을 취소했습니다/).waitFor();
        const saved = await roadmap();
        expect(saved.version === 2 && saved.items.length === 0 && writes.length === before, "취소했는데 저장됐습니다.", { version: saved.version, writes });
        return { roadmapId: saved.roadmapId, version: 2, writesDuringPreview: 0 };
      });
      await step(page, "W2-P1-APPROVE-ONCE", "승인을 빠르게 두 번 눌러도 고른 항목만 2027-1에 한 번 저장", async () => {
        const before = writes.length;
        await openApproval(page);
        const label = await approve(page).innerText();
        if (!week2Api) {
          const program = await row(page, "program:SYN-SPEECH-LAB").innerText();
          expect(program.includes("아직 비교과 계획을 저장하지 못합니다"), "비교과를 저장할 수 없다는 안내가 없습니다.", program);
        }
        const sent = page.waitForRequest((request) => request.method() === "PATCH");
        await approve(page).evaluate((b) => (b.click(), b.click()));
        await page.getByTestId("approval-done").waitFor();
        const { expectedHistoryVersion } = (await sent).postDataJSON();
        expect(expectedHistoryVersion === (week2Api ? 1 : undefined), "추천의 근거가 된 이력 version을 잘못 보냈습니다.", { expectedHistoryVersion });
        const saved = await roadmap();
        expect(saved.version === 3 && same(plan(saved), ["SYN-COURSE-01@2027-1", "SYN-COURSE-02@2027-1"]), "저장된 계획이 승인한 항목과 다릅니다.", saved);
        expect(writes.length === before + 1, "승인 저장 요청이 1회가 아닙니다.", writes);
        return { button: label, version: 3, items: plan(saved), patches: 1 };
      });
      if (week2Api) {
        await step(page, "W2-P1-PROGRAM-SAVED", "승인한 비교과와 공고의 포인트도 같은 저장에 들어가 로드맵 화면에 예정으로 보인다", async () => {
          const { activities } = await roadmap();
          expect(activities.length === 1 && activities[0].title === "발표 실습 워크숍" && activities[0].term === "2027-1" && activities[0].points === 20, "비교과 계획이 다릅니다.", activities);
          await menu(page, "로드맵");
          await page.getByTestId("roadmap-activities").getByText("2027년 1학기 · 비교과 · 예정 20pt").waitFor();
          const progress = page.getByTestId("progress");
          await progress.getByText("계획대로 받으면 남는 양").waitFor();
          const shown = (await progress.innerText()).replace(/\s+/g, " ");
          expect(shown.includes("승인된 기록 합계 0pt") && shown.includes("계획한 비교과의 예정 포인트 20pt"), "예정 포인트가 인정된 포인트와 나뉘지 않았습니다.", shown);
          return { activities: activities.map((a) => `${a.kind}:${a.title}@${a.term}:${a.points}pt`), progress: shown };
        });
      } else {
        skip("W2-P1-PROGRAM-SAVED", "승인한 비교과를 2027-1 계획에 저장", NO_API);
      }
      await step(page, "W2-P1-RELOAD-RESTORE", "2027-1 보기로 새로고침해도 저장한 계획이 그대로이고 개설은 미확인", async () => {
        await page.goto(`${base}/roadmap?term=2027-1`);
        await page.reload();
        await versionIs(page, 3);
        const offering = await page.getByTestId("roadmap-items").locator("[data-offering]").evaluateAll((spans) => spans.map((s) => `${s.dataset.offering}|${s.textContent}`));
        expect(offering.length === 2 && offering.every((o) => o === "unverified|2027-1 개설 미확인"), "개설 표시가 기대와 다릅니다.", offering);
        expect((await page.getByLabel("학기별 보기").inputValue()) === "2027-1", "학기 보기가 유지되지 않았습니다.");
        await shot(page, "w2-p1-restored");
        return { version: 3, offering: "2027-1 개설 미확인" };
      });
      await step(page, "W2-P1-PLAN-EDIT-READD", "학기 수정(2027-1→2027-2), 삭제, 재추가를 각각 저장하고 새로고침해도 유지 (W2-GH-02)", async () => {
        await page.goto(`${base}/roadmap`);
        await versionIs(page, 3);
        const itemOf = (roadmapNow, id) => roadmapNow.items.find((item) => item.courseId === id);
        const original = itemOf(await roadmap(), "SYN-COURSE-02").itemId;
        await page.getByRole("button", { name: /SYN-COURSE-02.*2027-1 수정$/ }).click();
        await page.getByLabel("새 학기").fill("2027-2");
        await button(page, "편집본에 반영").click();
        await save(page);
        await versionIs(page, 4);
        const edited = itemOf(await roadmap(), "SYN-COURSE-02");
        expect(edited.term === "2027-2" && edited.itemId === original, "학기 수정이 기존 항목에 저장되지 않았습니다.", edited);
        await page.getByRole("button", { name: /SYN-COURSE-02.*2027-2 삭제$/ }).click();
        await save(page);
        await versionIs(page, 5);
        await addCourse(page, "SYN-COURSE-02", "2027-1");
        await save(page);
        await versionIs(page, 6);
        await page.reload();
        await versionIs(page, 6);
        const saved = await roadmap();
        expect(same(plan(saved), ["SYN-COURSE-01@2027-1", "SYN-COURSE-02@2027-1"]), "재추가한 계획이 다릅니다.", plan(saved));
        if (week2Api) expect(saved.activities.length === 1, "과목만 고쳤는데 비교과 계획이 바뀌었습니다.", saved.activities);
        return { versions: [4, 5, 6], items: plan(saved) };
      });
      if (week2Api) {
        await step(page, "W2-P1-EXTERNAL-ACTIVITY", "교외 활동 추가, 이름·학기 수정, 삭제, 재추가를 각각 저장하고 새로고침해도 유지 (W2-GH-02)", async () => {
          const external = async () => (await roadmap()).activities.filter((a) => a.kind === "external");
          const add = async (version) => {
            const form = page.getByRole("form", { name: "활동 추가" });
            await form.getByRole("combobox", { name: "종류" }).selectOption({ label: "교외 활동" });
            await form.getByLabel("활동 이름").fill("합성 교외 공모전");
            await form.getByLabel("학기").fill("2027-1");
            await button(page, "편집본에 활동 추가").click();
            await save(page);
            await versionIs(page, version);
          };
          await add(7);
          const [added] = await external();
          await button(page, "합성 교외 공모전 2027-1 수정").click();
          const form = page.getByRole("form", { name: "합성 교외 공모전 2027-1 수정" });
          await form.getByLabel("활동 이름").fill("합성 교외 공모전 본선");
          await form.getByLabel("새 학기").fill("2027-2");
          await form.getByRole("button", { name: "편집본에 반영" }).click();
          await save(page);
          await versionIs(page, 8);
          const [edited] = await external();
          expect(edited.activityId === added.activityId && edited.title === "합성 교외 공모전 본선" && edited.term === "2027-2", "수정이 기존 활동에 저장되지 않았습니다.", edited);
          await button(page, "합성 교외 공모전 본선 2027-2 삭제").click();
          await save(page);
          await versionIs(page, 9);
          expect((await external()).length === 0, "삭제한 활동이 남았습니다.");
          await add(10);
          await page.reload();
          await versionIs(page, 10);
          await page.getByTestId("roadmap-activities").getByText("합성 교외 공모전", { exact: true }).waitFor();
          const { items, activities } = await roadmap();
          expect(items.length === 2 && activities.length === 2, "활동만 고쳤는데 다른 계획이 바뀌었습니다.", { items, activities });
          return { versions: [7, 8, 9, 10], activities: activities.map((a) => `${a.kind}:${a.title}@${a.term}`) };
        });
        await step(page, "W2-P1-SELF-REPORTED-PENDING", "직접 적은 과목은 확정 학점에 넣지 않고 인정 확인 필요로 남는다", async () => {
          const { server, row: area, text } = await graduation(ctx, page, await roadmap());
          expect(same(server.pendingRecognitionCourseCodes, ["SYN-HIST-301"]) && text.includes("확정에 넣지 않은 과목: SYN-HIST-301"), "인정 확인이 필요한 과목 표시가 없습니다.", text);
          // 예상 6학점은 계획한 두 과목이다. 직접 적은 3학점은 확정에도 예상에도 없다.
          expect(same(area("total").slice(1), ["확인 필요", "24학점", "0학점", "확인 필요", "6학점", "확인 필요"]), "직접 적은 과목이 확정 학점에 들어갔습니다.", area("total"));
          return { pending: server.pendingRecognitionCourseCodes, total: area("total") };
        });
        await step(page, "W2-P1-INVALID-TERM", "과목·활동 모두 없는 학기(2027-3)와 지난 학기(2026-2)를 화면이 거부하고, 서버에 바로 보내도 400이며 저장된 계획은 그대로다 (W2-GH-02)", async () => {
          const before = await roadmap();
          const activity = page.getByRole("form", { name: "활동 추가" });
          for (const [term, expected] of [["2027-3", "쓸 수 없는 학기"], ["2026-2", "2027-1부터 계획할 수 있습니다"]]) {
            await addCourse(page, "SYN-COURSE-03", term);
            await page.getByRole("form", { name: "과목 추가" }).getByText(expected).waitFor();
            await activity.getByLabel("활동 이름").fill("합성 잘못된 학기 활동");
            await activity.getByLabel("학기").fill(term);
            await button(page, "편집본에 활동 추가").click();
            await activity.getByText(expected).waitFor();
          }
          const drafts = await page.getByText("새 항목 · 저장 전").count();
          expect(drafts === 0, "거부한 학기가 편집본에 들어갔습니다.", { drafts });
          const { roadmapId, version, activities } = before;
          const items = before.items.map(({ recognitionStatus, ...item }) => item);
          const codes = {};
          for (const term of ["2027-3", "2026-2"]) {
            const bad = [
              { items: [...items, { courseId: "SYN-COURSE-03", term }], activities },
              { items, activities: [...activities, { kind: "external", title: "합성 잘못된 학기 활동", term }] },
            ];
            codes[term] = [];
            for (const change of bad) codes[term].push((await api(ctx, "PATCH", `/api/roadmaps/${roadmapId}`, { expectedVersion: version, ...change }, 400)).code);
          }
          expect(same(codes, { "2027-3": ["INVALID_INPUT", "INVALID_INPUT"], "2026-2": ["PLAN_TERM_PAST", "PLAN_TERM_PAST"] }), "서버의 거부 이유가 다릅니다.", codes);
          expect(same(await roadmap(), before), "거부한 학기가 저장됐습니다.");
          return { serverCodes: codes, version };
        });
      } else {
        skip("W2-P1-EXTERNAL-ACTIVITY", "교외 활동 추가·수정·삭제·재추가", NO_API);
        skip("W2-P1-SELF-REPORTED-PENDING", "직접 적은 과목을 확정 학점에 넣지 않음", NO_API);
        skip("W2-P1-INVALID-TERM", "활동의 잘못된 학기와 지난 학기를 서버도 거부", NO_API);
      }
      await step(page, "W2-P1-RECONNECT", "브라우저를 닫고 다시 접속해도 이력과 2027-1 과목·활동 계획이 그대로이고 개설은 미확인 (W2-GH-02)", async () => {
        const stored = async (from) => [await api(from, "GET", "/api/roadmaps"), week2Api && (await api(from, "GET", "/api/history"))];
        const before = await stored(ctx);
        const storageState = await ctx.storageState(); // 브라우저에 남는 쿠키. 값은 기록하지 않는다
        await ctx.close();
        const again = await persona("P1-again", { storageState });
        await again.page.goto(`${base}/roadmap?term=2027-1`);
        await versionIs(again.page, before[0][0].version);
        const offering = await again.page.getByTestId("roadmap-items").locator("[data-offering]").allTextContents();
        expect(offering.length === 2 && offering.every((text) => text === "2027-1 개설 미확인"), "다시 접속한 뒤 과목이나 개설 표시가 다릅니다.", offering);
        if (week2Api) {
          for (const title of ["발표 실습 워크숍", "합성 교외 공모전"]) await again.page.getByTestId("roadmap-activities").getByText(title, { exact: true }).waitFor();
          await menu(again.page, "내 이력");
          await historySaved(again.page, before[1].version);
        }
        expect(same(await stored(again.ctx), before) && again.writes.length === 0, "다시 접속한 뒤 서버 자료가 다릅니다.");
        await again.ctx.close();
        return { roadmapVersion: before[0][0].version, historyVersion: before[1] ? before[1].version : null, items: plan(before[0][0]), offering: offering[0] };
      });
    });

  // ---------------------------------------------------------------- 2. 이력 파일 가져오기
  const historyFile = () =>
    group("W2 이력 파일", async () => {
      const { ctx, page, writes, roadmap } = await persona("P2");
      const stored = async () => ({ roadmap: await roadmap(), history: await api(ctx, "GET", "/api/history", undefined, week2Api ? 200 : 404) });
      let before;
      await step(page, "W2-P2-CSV-PREVIEW-CANCEL", "합성 CSV 미리보기(오류 행 안내) → 취소하면 DB 그대로", async () => {
        await startAs(page, "SYN-STU-02");
        before = await stored();
        await menu(page, "내 이력");
        await chooseCsv(page, sampleCsv());
        const summary = (await page.getByTestId("csv-summary").innerText()).trim();
        expect(summary.startsWith("전체 4행 · 가져올 수 있음 3행 · 고쳐야 함 1행"), "미리보기 요약이 다릅니다.", summary);
        const invalid = await page.getByTestId("csv-rows").locator('[data-kind="invalid"]').innerText();
        expect(/학점/.test(invalid), "오류 행에 고칠 내용이 없습니다.", invalid);
        expect((await page.getByText("합성 오류 행").count()) === 0, "쓰지 않는 열의 내용이 화면에 나왔습니다.");
        await shot(page, "w2-p2-csv-preview");
        await button(page, "가져오기 취소").click();
        await page.getByText("가져오기를 취소했습니다. 편집본과 저장된 이력은 그대로입니다.").waitFor();
        const after = await stored();
        delete before.history.requestId; // 없는 경로(404) 응답은 요청마다 ID가 다르다
        delete after.history.requestId;
        expect(writes.length === 0 && same(before, after), "취소했는데 서버 자료가 바뀌었습니다.", { writes });
        return { file: CSV, summary, writes: 0 };
      });
      await step(page, "W2-P2-CSV-BAD-FILES", "손상 파일과 다른 학생의 파일은 파일째 거부하고 그 학생의 ID를 보여 주지 않는다", async () => {
        await chooseCsv(page, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x00]), "damaged.csv");
        const damaged = await page.getByTestId("csv-error").innerText();
        const lines = sampleCsv().toString("utf8").trim().split("\n");
        await chooseCsv(page, Buffer.from(lines.map((line, i) => `${i === 0 ? "학생ID" : "SYN-STU-01"},${line}`).join("\n")), "other-student.csv");
        await page.getByTestId("csv-error").getByText(/학생ID가 지금 학생과 다르거나/).waitFor();
        const other = await page.getByTestId("csv-error").innerText();
        expect(!other.includes("SYN-STU-01") && (await page.getByTestId("csv-preview").count()) === 0, "다른 학생의 파일이 열렸습니다.", other);
        expect(writes.length === 0, "거부한 파일인데 저장 요청이 나갔습니다.", writes);
        return { damaged, other };
      });
      await step(page, "W2-P2-CSV-FIX-APPLY", "오류 행을 고쳐 4행을 편집본에 넣음 → 승인 전 저장 0회", async () => {
        await importSample(page);
        const drafts = page.getByTestId("history-courses").locator('tr[data-state="new"]');
        expect((await drafts.count()) === 4 && writes.length === 0, "편집본이나 저장 횟수가 다릅니다.", { rows: await drafts.count(), writes });
        return { draftRows: 4, writes: 0 };
      });
      if (week2Api) {
        await step(page, "W2-P2-CSV-SAVE-RESTORE", "목표·비교과를 비운 채 승인하면 한 번에 저장·복원되고, 같은 파일은 화면이, 같은 과목은 서버가 중복으로 막는다 (서버 재조회)", async () => {
          await button(page, "저장하기").click();
          await button(page, "확인하고 저장").click();
          await historySaved(page, 1);
          const saved = await api(ctx, "GET", "/api/history");
          const rows = saved.courses.map((c) => [c.term, c.courseCode, c.title, c.credits, c.category, c.trackSlot, c.status].join("|")).sort();
          expect(same(rows, [
            "2026-1|SYN-COURSE-02|소프트웨어 검증 실습|3|major_elective|1|completed",
            "2026-1|SYN-HIST-101|합성 교양 글쓰기|3|liberal_required||completed",
            "2026-2|SYN-HIST-201|합성 전공 기초|3|major_basic|1|registered", // 화면에서 고친 행
            "2026-2|SYN-HIST-202|합성 전공 실습, 2분반|2|||registered",
          ]), "서버에 저장된 과목이 파일·고친 값과 다릅니다.", rows);
          expect(saved.version === 1 && saved.goal === null && saved.interests.length + saved.activities.length === 0, "비워 둔 목표·비교과에 값이 생겼습니다.", saved);
          await page.reload();
          await page.getByTestId("history-courses").getByText("합성 전공 실습, 2분반 (SYN-HIST-202)").waitFor();
          expect(same(writes, ["PATCH /api/history"]), "저장 요청이 1회가 아닙니다.", writes);
          await chooseCsv(page, sampleCsv());
          const summary = (await page.getByTestId("csv-summary").innerText()).trim();
          expect(summary.startsWith("전체 4행 · 가져올 수 있음 0행 · 고쳐야 함 1행 · 가져올 것 없음 3행"), "중복 확인이 다릅니다.", summary);
          await button(page, "가져오기 취소").click();
          const { version, ...input } = saved;
          const courses = saved.courses.map(({ recognitionStatus, ...course }) => course);
          const { recordId, ...copy } = courses[0];
          const { code } = await api(ctx, "PATCH", "/api/history", { ...input, courses: [...courses, copy], expectedVersion: version }, 400);
          expect(code === "DUPLICATE_RECORD" && same(await api(ctx, "GET", "/api/history"), saved), "중복 과목이 저장됐습니다.", { code });
          return { historyVersion: 1, patches: 1, rows, sameFileAgain: summary, sameCourseToServer: code };
        });
        await step(page, "W2-P2-GRADUATION-REMAINING", "이력 반영 뒤 필수 미이수와 남은 학점이 이유·출처와 함께 나온다", async () => {
          await menu(page, "로드맵");
          const { row: area, text } = await graduation(ctx, page, await roadmap());
          // 표본 파일로 셈한 값: 이수 3+3=6 → 확정 잔여 24-6=18, 수강 중 3+2=5와 계획의 SYN-COURSE-01 3(SYN-COURSE-02는 이미 이수) → 예상 14 → 예상 잔여 10
          expect(same(area("total"), ["시연 총학점", "부족", "24학점", "6학점", "18학점", "14학점", "10학점"]), "총학점 점검이 손으로 셈한 값과 다릅니다.", area("total"));
          expect((await page.getByTestId("missing-required").innerText()).includes("시연 전공기초 입문 (SYN-BASIC-01)"), "필수 미이수 과목이 나오지 않았습니다.", text);
          expect(text.includes("실제 졸업 요건이 아닙니다"), "합성 규칙이라는 안내가 없습니다.", text);
          await shot(page, "w2-p2-graduation");
          return { total: area("total"), major1: area("major1"), basic1: area("basic1"), missing: "SYN-BASIC-01" };
        });
        await step(page, "W2-P2-REQUIRED-APPROVE", "추천 엔진이 없어도 규칙이 고른 필수 과목이 근거와 함께 나오고, 승인하면 2027-1에 저장되어 점검에 반영된다 (W2-INT-04)", async () => {
          await menu(page, "추천");
          await engineIs(page, "not_connected");
          const patches = writes.length;
          await openApproval(page, pick.required);
          const text = await row(page, REQUIRED).innerText();
          for (const part of ["졸업 요건: 시연 전공기초 입문 · 부족 (SYN-BASIC-REGULAR)", "요건을 아직 충족하지 못했습니다", "2027-1 개설 미확인 (2026-2 개설 참고)", "2026-2 과목 목록"]) {
            expect(text.includes(part), `승인 화면에 '${part}'이(가) 없습니다.`, text);
          }
          await shot(page, "w2-p2-required-approval");
          await approve(page).click();
          await button(page, "저장한 계획으로 추천 다시 받기").click();
          await page.getByText("저장한 계획으로 추천을 다시 받았습니다.").waitFor();
          await showAll(page);
          await button(page, pick.program).waitFor();
          expect((await button(page, pick.required).count()) === 0, "계획한 필수 과목이 다시 추천됐습니다.");
          expect(writes.length === patches + 1, "승인 저장 요청이 1회가 아닙니다.", writes);
          await menu(page, "로드맵");
          await versionIs(page, 2);
          const { row: area } = await graduation(ctx, page, await roadmap());
          // 승인한 필수 과목 3학점이 예상에만 더해진다
          expect(same(area("total"), ["시연 총학점", "부족", "24학점", "6학점", "18학점", "17학점", "7학점"]), "계획이 확정 학점에 들어갔거나 예상에 빠졌습니다.", area("total"));
          expect((await page.getByTestId("missing-required").count()) === 0, "계획한 필수 과목이 아직 미이수·미계획으로 나옵니다.");
          const course = await page.locator('[data-course-id="SYN-BASIC-01"]').innerText();
          expect(course.includes("전공기초") && course.includes("2027-1 개설 미확인"), "이수구분이나 개설 표시가 다릅니다.", course);
          return { total: area("total"), basic1: area("basic1"), offering: await page.locator('[data-course-id="SYN-BASIC-01"] [data-offering]').innerText() };
        });
      } else {
        skip("W2-P2-CSV-SAVE-RESTORE", "승인한 CSV 행의 저장·복원·중복 확인", NO_API);
        skip("W2-P2-GRADUATION-REMAINING", "이력 반영 뒤 필수 미이수와 남은 학점 표시", NO_API);
        skip("W2-P2-REQUIRED-APPROVE", "규칙이 고른 필수 과목 추천·승인", NO_API);
      }
      await step(page, "W2-P2-PAST-OFFERING", "2026-2 개설 과목을 골라 2027-1에 저장해도 개설 확정으로 표시하지 않는다", async () => {
        await clickMenu(page, "추천");
        if (!week2Api) await button(page, "변경을 버리고 이동").click(); // 저장할 수 없는 편집본
        await showSamples(page);
        const { version } = await roadmap();
        const patches = writes.length;
        await openApproval(page, pick.general);
        const text = await row(page, "general:demo-general").innerText();
        expect(text.includes("2027-1 개설 미확인 (2026-2 개설 참고)"), "과거 개설 참고 표시가 없습니다.", text);
        if (week2Api) expect(text.includes("내 이력에 있는 과목입니다(2026-1 이수)"), "이미 들은 과목 안내가 없습니다.", text);
        await approve(page).click();
        await page.getByTestId("approval-done").waitFor();
        await page.getByRole("link", { name: "로드맵에서 점검 결과 보기" }).click();
        await versionIs(page, version + 1);
        const offering = await page.locator('[data-course-id="SYN-COURSE-02"] [data-offering]').innerText();
        expect(offering === "2027-1 개설 미확인" && (await page.locator('[data-offering="confirmed"]').count()) === 0, "개설 확정으로 보입니다.", offering);
        expect(writes.length === patches + 1, "승인 저장 요청이 1회가 아닙니다.", writes);
        return { courseId: "SYN-COURSE-02", term: "2027-1", offering, version: version + 1 };
      });
      if (week2Api) {
        await step(page, "W2-P2-STUDENT-CHANGED", "화면이 모르는 사이 학생이 바뀐 뒤 이력을 저장 → 어느 학생에게도 저장하지 않고, 서버도 409로 거부한다", async () => {
          await menu(page, "내 이력");
          await page.getByLabel("목표 직무").fill("합성 이전 학생의 목표");
          const mine = await api(ctx, "GET", "/api/history");
          await api(ctx, "PUT", "/api/demo/sessions/current", { studentId: "SYN-STU-01" }); // 화면에 신호가 가지 않는 전환
          const theirs = await api(ctx, "GET", "/api/history");
          const patches = writes.length;
          await button(page, "저장하기").click();
          await button(page, "확인하고 저장").click();
          await page.getByText(/서버의 세션으로 다시 맞췄습니다/).waitFor();
          await historySaved(page, 0);
          expect((await page.getByLabel("목표 직무").inputValue()) === "", "이전 학생의 입력이 남았습니다.");
          expect(writes.length === patches, "다른 학생 상태에서 저장 요청이 나갔습니다.", writes);
          // 화면 확인을 건너뛴 요청도 서버가 막는지
          const { version, ...input } = theirs;
          const { code } = await api(ctx, "PATCH", "/api/history", { ...input, studentId: "SYN-STU-02", goal: "합성 이전 학생의 목표", expectedVersion: version }, 409);
          expect(code === "STUDENT_CHANGED" && same(await api(ctx, "GET", "/api/history"), theirs), "다른 학생의 이력이 바뀌었습니다.", { code });
          await api(ctx, "PUT", "/api/demo/sessions/current", { studentId: "SYN-STU-02" });
          expect(same(await api(ctx, "GET", "/api/history"), mine), "원래 학생의 이력이 바뀌었습니다.");
          return { patches: 0, serverCode: code };
        });
      } else {
        skip("W2-P2-STUDENT-CHANGED", "학생이 바뀐 뒤의 이력 저장 차단", NO_API);
      }
      await ctx.close();
    });

  // ---------------------------------------------------------------- 3. 확인할 수 없는 예외 학생
  const unknownScope = () =>
    group("W2 학적 미확인", async () => {
      const { ctx, page, roadmap } = await persona("P5");
      await step(page, "W2-P3-NEEDS-REVIEW", "학번·대학·트랙을 모르는 학생: 규칙을 추측하지 않고 이유·출처와 함께 확인 필요로 표시", async () => {
        const studentId = "SYN-STU-E2E-EX";
        await startAs(page, studentId);
        await menu(page, "로드맵");
        await button(page, "빈 로드맵 만들기").click();
        await versionIs(page, 1);
        const issues = page.getByTestId("issues").locator("li");
        const codes = await issues.evaluateAll((list) => list.map((li) => li.dataset.code));
        expect(codes.length > 0 && codes.every((code) => code === "RULE_NEEDS_REVIEW"), "확인 필요가 아닌 판정이 있습니다.", codes);
        const text = await issues.allInnerTexts();
        const reason = "내 학번·대학·트랙이나 규칙 자료가 확인되지 않아 적용 여부를 판단하지 않았습니다.";
        expect(text.every((t) => t.includes("확인 필요") && t.includes(reason) && t.includes("합성")), "이유나 출처 표시가 없습니다.", text);
        const { checks } = await api(ctx, "POST", `/api/roadmaps/${(await roadmap()).roadmapId}/checks`, {});
        expect(checks.assessmentStatus === "needs_review" && checks.graduationDecision === "not_evaluated", "서버 판정이 다릅니다.", checks);
        let areas;
        if (week2Api) {
          const { rows } = await graduation(ctx, page, await roadmap());
          areas = rows.map((r) => r.cells);
          expect(rows.length > 0 && rows.every((r) => r.status === "needs_review"), "적용 기준을 모르는데 졸업 점검이 판정했습니다.", rows);
        }
        await shot(page, "w2-p3-needs-review");
        return { studentId, issues: codes.length, reason, assessmentStatus: checks.assessmentStatus, graduationDecision: checks.graduationDecision, areas };
      });
      await ctx.close();
    });
  const exception = () =>
    group("W2 예외 확인", async () => {
      const { ctx, page, newPage, writes, roadmap } = await persona("P3");
      let other; // 같은 브라우저의 다른 탭
      const switchInOther = async (studentId) => {
        other ??= await newPage();
        await switchTo(other, studentId);
      };
      const asException = async () => {
        await switchInOther(EXCEPTION_STUDENT);
        await page.getByText(new RegExp(`학생 ${EXCEPTION_STUDENT} · 현재 목표`)).waitFor();
        await page.bringToFront();
      };
      const showsOther = () => showsOnly(page, "SYN-STU-02", EXCEPTION_STUDENT);

      const createRoadmap = async () => {
        await button(page, "빈 로드맵 만들기").click();
        await versionIs(page, 1);
      };
      await startAs(page, EXCEPTION_STUDENT);
      await menu(page, "로드맵");
      if (week2Api) {
        await step(page, "W2-P3-EXCEPTION-DETAIL", "학번·편입·대체인정이 불명확한 학생: 졸업 점검이 이유·출처와 함께 확인 필요로 나오고 충족이나 남은 학점으로 세지 않는다", async () => {
          await graduation(ctx, page); // 로드맵이 없어도 이력만으로 점검한다
          await createRoadmap();
          const { rows, text } = await graduation(ctx, page, await roadmap());
          expect(text.includes("입학연도 미확인, 편입, 대체인정 등 예외 여부 미확인"), "확인이 필요한 학적이 나오지 않았습니다.", text);
          expect(rows.length === 7 && rows.every((r) => [1, 4, 6].every((n) => r.cells[n] === "확인 필요")), "확인되지 않은 영역이 판정되거나 잔여가 나왔습니다.", rows);
          expect(rows.every((r) => ["확인 필요", "0학점", "0pt"].includes(r.cells[3])), "확정 값이 있습니다.", rows);
          expect(rows.every((r) => /확인해야 합니다/.test(r.cells[7]) && /합성|미확인/.test(r.cells[7])), "이유나 출처가 없습니다.", rows);
          await shot(page, "w2-p3-graduation");
          return { studentId: EXCEPTION_STUDENT, ...Object.fromEntries(rows.map((r) => [r.area, r.cells.slice(1)])) };
        });
      } else {
        skip("W2-P3-EXCEPTION-DETAIL", "편입·대체인정의 이유와 출처 표시", NO_API);
        await createRoadmap();
      }
      await step(page, "W2-P3-CANCEL-NO-WRITE", "확인되지 않은 규칙으로 과목을 추천하거나 잔여를 숫자로 적지 않고, 고른 후보의 승인을 취소하면 저장 0회", async () => {
        await menu(page, "추천");
        await engineIs(page, noEngine);
        const before = writes.length;
        const shown = await page.locator(".recommendation").innerText();
        expect(shown.split("조건에 맞는 교과 후보가 없습니다.").length === 3 && !/잔여 \d/.test(shown), "확인되지 않은 학생에게 과목이나 잔여 숫자가 나왔습니다.", shown.slice(0, 1500));
        await openApproval(page, pick.program);
        await button(page, "승인 취소").click();
        const saved = await roadmap();
        expect(saved.version === 1 && saved.items.length === 0 && !saved.activities?.length && writes.length === before, "취소했는데 저장됐습니다.", { saved, writes });
        return { version: 1, courseCandidates: 0, writes: 0 };
      });
      await step(page, "W2-P3-SWITCH-CLEARS", "승인 화면을 연 채 다른 탭에서 학생 전환 → 이전 학생의 추천·선택·승인 화면이 사라진다", async () => {
        const before = writes.length;
        await openApproval(page);
        await switchInOther("SYN-STU-02"); // 추천 탭은 뒤에 둔 채로 확인한다
        await showsOther();
        expect(writes.length === before, "전환만 했는데 저장 요청이 나갔습니다.", writes);
        return { shown: "SYN-STU-02", writes: 0 };
      });
      await step(page, "W2-P3-STALE-SCOPE-BLOCKED", "화면이 모르는 사이 서버의 학생이 바뀐 뒤 승인 → 저장하지 않고 새 학생으로 바꾼다", async () => {
        await asException();
        await showSamples(page);
        const before = writes.length;
        await openApproval(page, pick.major, pick.general);
        await api(ctx, "PUT", "/api/demo/sessions/current", { studentId: "SYN-STU-02" }); // 화면에 신호가 가지 않는 전환
        await approve(page).click();
        await showsOther();
        const saved = await roadmap();
        expect(writes.length === before && saved.studentId === "SYN-STU-02" && saved.version === 1, "다른 학생 상태에서 저장됐습니다.", { writes, saved });
        return { patches: 0, otherStudentVersion: 1 };
      });
      await step(page, "W2-P3-LATE-APPROVAL", "승인 저장 응답이 늦는 사이 학생 전환 → 늦은 결과를 새 학생 화면에 반영하지 않는다", async () => {
        await asException();
        await showSamples(page);
        await openApproval(page, pick.major, pick.general);
        const { held, release } = await holdSave(page);
        await approve(page).click();
        await held;
        await switchInOther("SYN-STU-02");
        await showsOther();
        await release();
        await showsOther();
        const theirs = await roadmap();
        expect(theirs.studentId === "SYN-STU-02" && theirs.version === 1, "새 학생의 로드맵이 바뀌었습니다.", theirs);
        await asException();
        const mine = await roadmap();
        expect(mine.version === 2 && mine.items.length === 2, "승인한 학생의 저장 결과가 다릅니다.", mine);
        return { otherStudentVersion: 1, approvedStudentVersion: 2 };
      });
      await step(page, "W2-P3-409-REAPPROVE", "승인 직전 다른 탭이 저장 → 409로 저장하지 않고, 최신본과 다시 비교해 다시 승인", async () => {
        await showSamples(page);
        await openApproval(page, pick.major);
        await row(page, "major:demo-major").getByRole("combobox").selectOption("2027-2");
        const offering = await row(page, "major:demo-major").innerText();
        expect(offering.includes("2027-2 개설 미확인:"), "확인되지 않은 2027-1 개설을 참고로 표시했습니다.", offering);
        await other.bringToFront();
        await other.goto(`${base}/roadmap`);
        await versionIs(other, 2);
        await addCourse(other, "SYN-COURSE-03", "2027-1");
        await save(other);
        await versionIs(other, 3);
        await page.bringToFront();
        await approve(page).click();
        await page.getByTestId("approval-conflict").waitFor();
        expect((await roadmap()).version === 3, "409인데 서버 version이 바뀌었습니다.");
        await shot(page, "w2-p3-conflict");
        await button(page, "최신본과 다시 비교").click();
        await page.getByTestId("approval-diff").getByText("변경 전 (저장본 3)").waitFor();
        expect((await roadmap()).version === 3, "다시 비교만 했는데 저장됐습니다.");
        await approve(page).click();
        await page.getByTestId("approval-done").waitFor();
        const saved = await roadmap();
        expect(saved.version === 4 && same(plan(saved), ["SYN-COURSE-01@2027-1", "SYN-COURSE-01@2027-2", "SYN-COURSE-02@2027-1", "SYN-COURSE-03@2027-1"]), "다시 승인한 계획이 다릅니다.", saved);
        return { conflictVersion: 3, savedVersion: 4, items: plan(saved) };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 서버가 준 후보의 승인
  const realCandidate = () =>
    group("W2 실제 후보", async () => {
      const student = "SYN-STU-E2E-15";
      const { ctx, page, newPage, writes, roadmap } = await persona("P8");
      const check = (id, fn) => step(page, id, REAL[id], fn);
      const back = async () => {
        await switchTo(page, student);
        await menu(page, "추천");
        await button(page, pick.required).waitFor();
      };
      const major = ["부족", "15학점", "9학점", "6학점"]; // 판정, 기준, 확정, 확정 잔여: 계획을 저장해도 그대로여야 한다

      await check("W2-REAL-BASIS", async () => {
        await startAs(page, student);
        await menu(page, "내 이력");
        await chooseCsv(page, Buffer.from(FIFTEEN));
        await button(page, "고른 5행을 편집본에 넣기").click();
        await save(page);
        await historySaved(page, 1);
        await menu(page, "로드맵");
        await button(page, "빈 로드맵 만들기").click();
        await versionIs(page, 1);
        const { row: area, server } = await graduation(ctx, page, await roadmap());
        expect(same(area("major1").slice(1), [...major, "12학점", "3학점"]), "확정·예상 잔여가 기준값과 다릅니다.", area("major1"));
        expect(same(server.missingRequirements.map((m) => m.courseCode), ["SYN-BASIC-01"]), "필수 미이수가 다릅니다.", server.missingRequirements);
        await page.getByTestId("missing-required").getByText("시연 전공기초 입문 (SYN-BASIC-01)").waitFor();
        await shot(page, "w2-real-before");
        await menu(page, "추천");
        await engineIs(page, "not_connected");
        await button(page, pick.required).waitFor();
        const { basis, courses } = await api(ctx, "GET", "/api/recommendations");
        expect(basis.studentId === student && same(courses.map((c) => c.courseId), ["SYN-BASIC-01"]) && (await samples(page)) === 0, "그 학생의 서버 추천이 아닙니다.", { basis, courses });
        return { studentId: student, major1: area("major1"), basic1: area("basic1"), basis, courses: courses.map((c) => c.id) };
      });
      await check("W2-REAL-CANCEL", async () => {
        const [before, sent] = [await roadmap(), writes.length];
        await openApproval(page, pick.required);
        const text = await row(page, REQUIRED).innerText();
        for (const part of ["졸업 요건: 시연 전공기초 입문 · 부족 (SYN-BASIC-REGULAR)", "2027-1 개설 미확인 (2026-2 개설 참고)"]) expect(text.includes(part), `승인 화면에 '${part}'이(가) 없습니다.`, text);
        await button(page, "승인 취소").click();
        await page.getByText(/승인을 취소했습니다/).waitFor();
        expect(same(await roadmap(), before) && writes.length === sent, "취소했는데 저장됐습니다.", writes);
        return { version: before.version, writes: 0 };
      });
      await check("W2-REAL-HISTORY-CHANGED", async () => {
        await openApproval(page);
        const { version, ...history } = await api(ctx, "GET", "/api/history");
        const courses = history.courses.map(({ recognitionStatus, ...course }) => course);
        await api(ctx, "PATCH", "/api/history", { ...history, courses, goal: "합성 바뀐 목표", expectedVersion: version }); // 다른 탭에서 이력을 고친 것과 같다
        const before = await roadmap();
        await approve(page).click();
        await page.getByTestId("approval-history-changed").waitFor();
        expect(same(await roadmap(), before), "낡은 추천이 저장됐습니다.");
        await shot(page, "w2-real-history-changed");
        await button(page, "바뀐 이력으로 추천 다시 받기").click();
        await page.getByText(/현재 목표 합성 바뀐 목표/).waitFor();
        expect((await page.getByTestId("approval").count()) === 0, "낡은 승인 화면이 남았습니다.");
        return { historyVersions: [version, version + 1], rejected: "HISTORY_CHANGED", roadmapVersion: before.version };
      });
      await check("W2-REAL-STALE-SCOPE", async () => {
        const sent = writes.length;
        await openApproval(page, pick.required);
        await api(ctx, "PUT", "/api/demo/sessions/current", { studentId: "SYN-STU-02" }); // 화면에 신호가 가지 않는 전환
        await approve(page).click();
        await showsOnly(page, "SYN-STU-02", student);
        const theirs = await roadmap();
        expect(writes.length === sent && theirs.studentId === "SYN-STU-02" && theirs.version === 1, "다른 학생 상태에서 저장됐습니다.", { writes, theirs });
        await back();
        const mine = await roadmap();
        expect(mine.version === 1 && mine.items.length === 0, "승인하지 않은 과목이 저장됐습니다.", mine);
        return { patches: 0, versions: { "SYN-STU-02": 1, [student]: 1 } };
      });
      let other; // 같은 브라우저의 다른 탭
      await check("W2-REAL-409-REAPPROVE", async () => {
        await openApproval(page, pick.required);
        other = await newPage();
        await other.bringToFront();
        await other.goto(`${base}/roadmap`);
        await versionIs(other, 1);
        await addCourse(other, "SYN-COURSE-03", "2027-1");
        await save(other);
        await versionIs(other, 2);
        await page.bringToFront();
        await approve(page).click();
        await page.getByTestId("approval-conflict").waitFor();
        expect((await roadmap()).version === 2, "409인데 저장됐습니다.");
        await button(page, "최신본과 다시 비교").click();
        await page.getByTestId("approval-diff").getByText("변경 전 (저장본 2)").waitFor();
        expect((await roadmap()).version === 2, "다시 비교만 했는데 저장됐습니다.");
        const sent = writes.length;
        await approve(page).evaluate((b) => (b.click(), b.click()));
        await page.getByTestId("approval-done").waitFor();
        const saved = await roadmap();
        expect(writes.length === sent + 1 && saved.version === 3 && same(plan(saved), ["SYN-BASIC-01@2027-1", "SYN-COURSE-03@2027-1"]), "다시 승인한 과목이 한 번만 저장되지 않았습니다.", { writes, saved });
        return { conflictVersion: 2, savedVersion: 3, reapprovePatches: 1, items: plan(saved) };
      });
      await check("W2-REAL-PLANNED", async () => {
        await menu(page, "로드맵");
        await versionIs(page, 3);
        await page.reload();
        await versionIs(page, 3);
        const { row: area, server } = await graduation(ctx, page, await roadmap());
        expect(same(area("major1").slice(1), [...major, "15학점", "0학점"]), "확정 잔여가 바뀌었거나 예상 잔여가 0이 아닙니다.", area("major1"));
        expect(server.missingRequirements.length === 0 && (await page.getByTestId("missing-required").count()) === 0, "계획한 필수 과목이 아직 미이수·미계획으로 나옵니다.");
        const offering = await page.locator('[data-course-id="SYN-BASIC-01"] [data-offering]').innerText();
        expect(offering === "2027-1 개설 미확인 (2026-2 개설 참고)", "2027-1 개설 표시가 다릅니다.", offering);
        await shot(page, "w2-real-after");
        return { major1: area("major1"), basic1: area("basic1"), offering };
      });
      await check("W2-REAL-LATE-RESPONSE", async () => {
        await page.getByRole("button", { name: /SYN-BASIC-01.*2027-1 삭제$/ }).click(); // 계획에서 빼면 같은 과목이 다시 추천된다
        await save(page);
        await versionIs(page, 4);
        await menu(page, "추천");
        await openApproval(page, pick.required);
        const { held, release } = await holdSave(page);
        await approve(page).click();
        await held;
        await switchTo(other, "SYN-STU-02");
        await showsOnly(page, "SYN-STU-02", student);
        await release();
        await showsOnly(page, "SYN-STU-02", student);
        const theirs = await roadmap();
        expect(theirs.studentId === "SYN-STU-02" && theirs.version === 1, "새 학생의 로드맵이 바뀌었습니다.", theirs);
        await switchTo(page, student);
        const mine = await roadmap();
        expect(mine.version === 5 && plan(mine).includes("SYN-BASIC-01@2027-1"), "승인한 학생의 저장 결과가 다릅니다.", mine);
        return { otherStudentVersion: 1, approvedStudentVersion: 5 };
      });
      await check("W2-P3-UNKNOWN-CODE", async () => {
        const unknown = "SYN-STU-E2E-CODE";
        await menu(page, "로드맵");
        const { row: area } = await graduation(ctx, page, await roadmap());
        expect(area("major1")[4] === "6학점", "전환 전 화면에 확정 잔여가 없습니다.", area("major1"));
        const sent = writes.length;
        let open;
        const gate = new Promise((resolve) => (open = resolve));
        const hold = async (route) => {
          await gate;
          await route.continue();
        };
        await page.route("**/api/graduation*", hold);
        await switchTo(other, unknown); // 이 탭은 로드맵 화면을 연 채로 둔다
        await page.bringToFront();
        await page.getByText("졸업 요건을 점검하는 중…").waitFor();
        const waiting = await page.locator("body").innerText();
        const old = ["6학점", "SYN-BASIC-01", "시연 전공기초", student];
        expect(waiting.includes(unknown) && old.every((part) => !waiting.includes(part)), "새 학생의 응답을 기다리는 동안 이전 학생의 결과가 보입니다.", waiting);
        open();
        const { server, rows, text } = await graduation(ctx, page);
        await page.unroute("**/api/graduation*", hold);
        expect(old.every((part) => !text.includes(part)), "전환 뒤에도 이전 학생의 졸업 결과가 남았습니다.", text);
        expect(rows.every((r) => r.status === "needs_review" && r.cells[4] === "확인 필요" && r.cells[6] === "확인 필요"), "코드를 모르는데 판정하거나 잔여를 냈습니다.", rows);
        const reasons = server.areas.map((a) => a.reason); // 화면에 그대로 나오는지는 graduation()이 비교했다
        expect(reasons.every((r) => /확인|대조/.test(r)), "무엇을 확인할지 적지 않은 영역이 있습니다.", reasons);
        // 트랙 코드를 확인하라는 안내는 선한 PR #9부터 서버가 준다. 그 전에는 기록의 완전성을 확인하라고만 한다.
        expect(!aiAppliedRules || reasons.some((r) => r.includes("제1·제2트랙 코드와 이수 유형을 확인하세요")), "트랙 코드를 확인하라는 안내가 없습니다.", reasons);
        const sources = [...new Set(rows.flatMap((r) => r.links))];
        expect(sources.length > 0 && sources.every((url) => /^https:\/\/(www|rule)\.hansung\.ac\.kr\//.test(url)), "공식 출처 링크가 없습니다.", sources);
        await shot(page, "w2-p3-unknown-code");
        await menu(page, "추천");
        await engineIs(page, "not_connected");
        const { courses, graduation: needs } = await api(ctx, "GET", "/api/recommendations");
        const panel = await page.locator(".recommendation").innerText();
        expect(courses.length === 0 && (await button(page, pick.required).count()) === 0, "기준을 모르는 학생에게 필수 과목을 추천했습니다.", courses);
        expect(needs.length > 0 && needs.every((n) => n.status === "확인 필요" && n.remainingCredits === null) && !/잔여 \d/.test(panel), "추천 화면에 잔여 숫자가 있습니다.", panel);
        expect(writes.length === sent, "전환만 했는데 저장 요청이 나갔습니다.", writes);
        return { from: student, to: unknown, heldResponse: true, areas: rows.map((r) => [r.area, r.cells[1], r.cells[4]]), reasons, sources, courses: 0 };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 공식 규칙의 승인된 면제
  const approvedWaiver = () =>
    group("W2 승인된 면제", async () => {
      const { ctx, page, writes } = await persona("P10");
      await step(page, "W2-P3-AI-WAIVER", AI_WAIVER, async () => {
        const source = "https://www.hansung.ac.kr/CreCon/2781/subview.do";
        const areas = {};
        for (const [open, studentId, capstone] of [[startAs, "SYN-STU-E2E-AIWAIT", ["부족", "1건", "0건", "1건"]], [switchTo, "SYN-STU-E2E-AIOK", ["충족", "0건", "0건", "0건"]]]) {
          await open(page, studentId);
          await menu(page, "로드맵");
          const { server, rows, row: area } = await graduation(ctx, page);
          const four = (id) => area(id).slice(1, 5); // 판정, 기준, 확정, 확정 잔여
          expect(same(four("aiCapstone"), capstone), "캡스톤 판정이 면제 승인 여부와 다릅니다.", rows);
          expect(same(four("aiIndustry"), ["부족", "1건", "0건", "1건"]), "면제가 기업연계까지 채웠거나 판정이 다릅니다.", rows);
          const waived = rows.find((r) => r.area === "aiCapstone").cells[7].includes("6학기 이상 이수 면제가 승인됐습니다");
          expect(waived === (studentId === "SYN-STU-E2E-AIOK"), "면제 사유 표시가 승인 여부와 다릅니다.", rows);
          for (const id of ["aiCapstone", "aiIndustry"]) expect((await page.locator(`[data-area="${id}"] a`).getAttribute("href")) === source, "공식 출처 링크가 다릅니다.", id);
          expect(server.status === "needs_review" && (await page.getByTestId("graduation-modeled").count()) === 0, "면제 하나로 졸업 요건을 모두 채운 것처럼 나옵니다.", server.status);
          const { basis, courses, graduation: needs } = await api(ctx, "GET", "/api/recommendations");
          const need = (id) => needs.find((n) => n.ruleId === server.areas.find((a) => a.areaId === id).ruleId)?.status;
          expect(same(basis, server.basis) && need("aiCapstone") === capstone[0] && need("aiIndustry") === "부족" && courses.length === 0, "추천과 졸업 점검의 기준이나 판정이 다릅니다.", { basis, needs, courses });
          await menu(page, "추천");
          const recommendationPanel = await openGraduation(page);
          const recommendedCapstone = recommendationPanel.locator('[data-area="aiCapstone"]');
          const recommendedIndustry = recommendationPanel.locator('[data-area="aiIndustry"]');
          await recommendedCapstone.getByText(capstone[0], { exact: true }).waitFor();
          await recommendedIndustry.getByText("부족", { exact: true }).waitFor();
          expect((await recommendedCapstone.getByRole("link").getAttribute("href")) === source, "추천 화면에서 면제 근거를 열 수 없습니다.");
          areas[studentId] = { aiCapstone: four("aiCapstone"), aiIndustry: four("aiIndustry"), cseCapstone: four("cseCapstone"), overall: server.status };
        }
        await shot(page, "w2-p3-ai-waiver");
        expect(writes.length === 0, "점검만 했는데 저장 요청이 나갔습니다.", writes);
        return { ...areas, source, note: "지어낸 학적이며 실제 학생 기록이 아님" };
      });
      await step(page, "W2-SEC-SELF-APPROVAL", SELF_APPROVAL, async () => {
        const code = "Y030-2025S1-SIX-SEMESTERS-APPROVED"; // 학교 원장에만 있어야 하는 값
        await switchTo(page, "SYN-STU-E2E-AIWAIT");
        await menu(page, "내 이력");
        await addActivity(page, "자격증", code);
        await save(page);
        await historySaved(page, 1);
        const { version, ...history } = await api(ctx, "GET", "/api/history");
        const evidence = [{ recordId: "SYN-WAIVER", evidenceCode: code, status: "approved" }];
        const { details } = await api(ctx, "PATCH", "/api/history", { ...history, evidence, expectedVersion: version }, 400);
        const refused = details.fields.map(({ field }) => field);
        expect(same(refused, ["body.evidence"]), "서버가 증빙 칸 때문에 거부한 것이 아닙니다.", refused);
        await menu(page, "로드맵");
        const { row: area, server } = await graduation(ctx, page);
        expect(server.basis.historyVersion === 1 && same(area("aiCapstone").slice(1, 5), ["부족", "1건", "0건", "1건"]), "학생이 적은 코드로 면제가 됐습니다.", area("aiCapstone"));
        return { savedActivityTitle: code, refusedField: refused, aiCapstone: area("aiCapstone").slice(1, 5) };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 저장한 이력의 보호
  const protection = () =>
    group("W2 이력 보호", async () => {
      const mine = await persona("P6");
      const theirs = await persona("P7");
      const TAG = '<img src="x" onerror="window.__ran = true">';
      await step(mine.page, "W2-SEC-STORED-TEXT", "이력·계획에 적은 HTML은 저장 뒤에도 글자로만 보이고, https가 아닌 링크는 화면과 서버가 모두 거부한다", async () => {
        const { ctx, page, writes } = mine;
        /** 적은 태그가 요소로 만들어지거나 실행되지 않고 글자로 보이는지. */
        const shownAsText = async (where) => {
          await page.getByText(TAG).first().waitFor();
          const { made, ran } = await page.evaluate(() => ({ made: document.querySelectorAll('img[src="x"]').length, ran: window.__ran === true }));
          expect(made === 0 && !ran, `${where}에서 적은 HTML이 실행됐습니다.`, { made, ran });
        };
        await startAs(page, "SYN-STU-02");
        await menu(page, "내 이력");
        await page.getByLabel("목표 직무").fill(TAG);
        const activity = page.getByRole("form", { name: "활동 이력 추가" });
        await activity.getByLabel("이름", { exact: true }).fill(TAG);
        await activity.getByLabel("링크 (선택)").fill("javascript:window.__ran=true");
        await activity.getByRole("button", { name: "활동 이력에 추가" }).click();
        await activity.getByText("링크는 https:// 로 시작하는 주소로 적으세요.").waitFor();
        await activity.getByLabel("링크 (선택)").fill("");
        await activity.getByRole("button", { name: "활동 이력에 추가" }).click();
        await save(page);
        await historySaved(page, 1);
        await page.reload();
        await shownAsText("내 이력");
        const { version, ...history } = await api(ctx, "GET", "/api/history");
        const unsafe = history.activities.map((a) => ({ ...a, url: "javascript:window.__ran=true" }));
        const { details } = await api(ctx, "PATCH", "/api/history", { ...history, activities: unsafe, expectedVersion: version }, 400);
        const refused = details.fields.map(({ field }) => field);
        expect(same(refused, ["body.activities.0.url"]), "서버가 링크 때문에 거부한 것이 아닙니다.", refused);
        await menu(page, "추천");
        await shownAsText("추천");
        await menu(page, "로드맵");
        const form = page.getByRole("form", { name: "활동 추가" });
        await form.getByLabel("활동 이름").fill(TAG);
        await form.getByLabel("학기").fill("2027-1");
        await button(page, "편집본에 활동 추가").click();
        await save(page);
        await versionIs(page, 2);
        await page.reload();
        await page.getByTestId("roadmap-activities").waitFor();
        await shownAsText("로드맵");
        return { screens: ["내 이력", "추천", "로드맵"], unsafeLink: { screen: "거부", server: refused }, writes };
      });
      await step(theirs.page, "W2-SEC-OWNER-ISOLATION", "다른 브라우저(새 소유자)가 같은 학생을 골라도 이력·목표·계획이 보이지 않고, 남의 로드맵·기록 ID로 읽거나 저장할 수 없다", async () => {
        const { ctx, page } = theirs;
        const stored = async () => ({ history: await api(mine.ctx, "GET", "/api/history"), roadmap: await mine.roadmap() });
        const before = await stored();
        await startAs(page, "SYN-STU-02");
        for (const [name, ready] of [["내 이력", () => historySaved(page, 0)], ["추천", () => engineIs(page, noEngine)], ["로드맵", () => versionIs(page, 1)]]) {
          await menu(page, name);
          await ready();
          expect((await page.getByText(TAG).count()) === 0, `${name}에 다른 소유자의 글이 보입니다.`);
        }
        const { roadmapId, version } = before.roadmap;
        await api(ctx, "GET", `/api/roadmaps/${roadmapId}`, undefined, 404);
        await api(ctx, "GET", `/api/graduation?roadmapId=${roadmapId}`, undefined, 404);
        await api(ctx, "PATCH", `/api/roadmaps/${roadmapId}`, { expectedVersion: version, items: [], activities: [] }, 404);
        const { version: _, ...copied } = before.history; // 남의 recordId가 그대로 들어 있다
        const { code } = await api(ctx, "PATCH", "/api/history", { ...copied, expectedVersion: 0 }, 400);
        expect(code === "UNKNOWN_RECORD", "남의 기록 ID를 받아들였습니다.", { code });
        expect(same(await stored(), before), "다른 소유자의 자료가 바뀌었습니다.");
        // 쿠키 값은 기록하지 않는다. secure는 이 검사가 http라 꺼져 있고, 배포 이미지(Dockerfile)에서 켠다.
        const [{ httpOnly, sameSite, path: cookiePath }] = await ctx.cookies(`${base}/api/`);
        expect(httpOnly && sameSite === "Lax" && (await page.evaluate(() => document.cookie)) === "", "화면 코드가 세션 쿠키를 읽을 수 있습니다.", { httpOnly, sameSite });
        return { roadmap: 404, graduation: 404, otherRecordId: code, cookie: { httpOnly, sameSite, path: cookiePath } };
      });
      await mine.ctx.close();
      await theirs.ctx.close();
    });

  // ---------------------------------------------------------------- 좁은 화면 (실제 기기 아님)
  const narrow = () =>
    group("W2 좁은 화면", async () => {
      const { ctx, page, roadmap } = await persona("P-360", { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
      await step(page, "W2-LAYOUT-360", "360px·터치 에뮬레이션(실제 모바일 기기 아님): CSV 미리보기·승인·학기 수정 화면에 가로 넘침 없음", async () => {
        const widths = {};
        const measure = async (name) => {
          widths[name] = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth }));
          await shot(page, `w2-360-${name}`);
        };
        await startAs(page, "SYN-STU-02");
        await page.goto(`${base}/history`);
        await chooseCsv(page, sampleCsv());
        await button(page, "4번째 줄 고치기").click();
        await measure("history");
        await page.goto(`${base}/recommendations`);
        await showSamples(page);
        await openApproval(page, pick.major, pick.general, pick.program);
        await measure("approval");
        await page.goto(`${base}/roadmap`);
        await page.getByRole("button", { name: /SYN-COURSE-03.*2027-1 수정$/ }).click();
        if (week2Api) await page.getByTestId("graduation").waitFor();
        await measure("roadmap");
        const over = Object.entries(widths).filter(([, v]) => v.scroll > v.width);
        expect(over.length === 0, "360px에서 가로로 넘치는 화면이 있습니다.", widths);
        return widths;
      });
      await step(page, "W2-DRAG-TOUCH", "360px·터치 에뮬레이션: 손가락으로 끌어도 화면이 함께 밀리지 않고, 아래 학기 줄에 놓은 학기로 저장된다", async () => {
        const row = page.getByTestId("roadmap-items").locator("li", { hasText: "진로 프로젝트 실습" });
        const { version } = await roadmap();
        await page.getByTestId("roadmap-items").evaluate((element) => element.scrollIntoView());
        const cdp = await ctx.newCDPSession(page);
        const touch = (type, ...points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
        const top = () => page.evaluate(() => scrollY);
        const start = await top();
        const [x, y] = await middle(row.locator(".grip"));
        await touch("touchStart", [x, y]);
        for (let i = 1; i <= 6; i += 1) await touch("touchMove", [x + i * 5, y + i * 25]);
        const place = await middle(page.getByTestId("drop-terms").locator('[data-drop="2028-2"]'));
        const shifted = (await top()) - start;
        await touch("touchMove", place);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await page.screenshot({ path: path.join(outDir, "w2-360-drag.png") });
        await touch("touchEnd");
        await page.locator('[data-term="2028-2"]', { hasText: "진로 프로젝트 실습" }).waitFor();
        await save(page);
        await versionIs(page, version + 1);
        const saved = plan(await roadmap());
        expect(shifted === 0 && overflow <= 0 && saved.includes("SYN-COURSE-03@2028-2"), "끄는 동안 화면이 밀렸거나 놓은 학기로 저장되지 않았습니다.", { shifted, overflow, saved });
        return { shifted, saved };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 4. 과목 추천 엔진이 답할 때(원광 엔진·대역)와 실패할 때(대역)
  /** 로드맵이 없는 학생으로 시작해 빈 로드맵을 만든다. */
  async function startEmptyRoadmap(page, studentId) {
    await startAs(page, studentId);
    await menu(page, "로드맵");
    await button(page, "빈 로드맵 만들기").click();
    await versionIs(page, 1);
  }
  const engineReady = (id, title, engine, start) =>
    group("W2 추천 엔진 연결", async () => {
      const { ctx, page, writes, roadmap } = await persona("P9");
      await step(page, id, title, async () => {
        await start(page);
        await menu(page, "내 이력");
        await addActivity(page, "동아리", "합성 발표 동아리", async (form) => {
          await form.getByLabel("관련 역량 (선택)").selectOption({ label: "발표" });
          await form.getByLabel("역량 수준").selectOption("needs-practice");
        });
        await save(page);
        await historySaved(page, 1);
        await page.getByRole("link", { name: "저장한 이력으로 추천 보기" }).click();
        await page.getByText("더 연습하고 싶은 역량: 발표").waitFor();
        await button(page, pick.engineMajor).waitFor();
        const { engineStatus, courses } = await api(ctx, "GET", "/api/recommendations");
        expect(engineStatus === "ready" && (await page.getByTestId("engine-notice").count()) === 0 && (await samples(page)) === 0, "엔진이 답했는데 안내나 표본이 남았습니다.", { engineStatus });
        const text = await page.locator(".recommendation").innerText();
        expect(courses.every((c) => text.includes(c.title) && text.includes(c.reason)), "엔진이 준 후보나 이유가 화면에 없습니다.", { courses, text });
        const [before, sent] = [await roadmap(), writes.length];
        await openApproval(page, pick.engineMajor, pick.engineGeneral, pick.program);
        await shot(page, id.toLowerCase());
        await button(page, "승인 취소").click();
        await page.getByText(/승인을 취소했습니다/).waitFor();
        expect(same(await roadmap(), before) && writes.length === sent, "취소했는데 저장됐습니다.", writes);
        await openApproval(page);
        await approve(page).evaluate((b) => (b.click(), b.click()));
        await page.getByTestId("approval-done").waitFor();
        await menu(page, "로드맵");
        await page.reload();
        await versionIs(page, before.version + 1);
        const saved = await roadmap();
        const added = plan(saved).filter((item) => !plan(before).includes(item));
        expect(same(added, ["SYN-LIBERAL-11@2027-1", "SYN-MAJOR-11@2027-1"]) && writes.length === sent + 1, "승인한 과목이 한 번만 저장되지 않았습니다.", { added, writes });
        expect(same(saved.activities.map((a) => `${a.title}@${a.term}`), ["발표 실습 워크숍@2027-1"]), "승인한 비교과가 다릅니다.", saved.activities);
        const offering = await page.getByTestId("roadmap-items").locator("[data-offering]").allTextContents();
        const unknown = "2027-1 개설 미확인"; // 처음부터 있던 계획은 개설 자료가 없고, 엔진이 준 2개는 2026-2에 열렸다
        expect(same(offering.sort(), [...plan(before).map(() => unknown), `${unknown} (2026-2 개설 참고)`, `${unknown} (2026-2 개설 참고)`]), "개설 표시가 다릅니다.", offering);
        return { engine, studentId: saved.studentId, candidates: courses.map((c) => ({ courseId: c.courseId, kind: c.kind, offering: c.offering, reason: c.reason })), added, activities: 1, cancelWrites: 0, approvePatches: 1 };
      });
      await ctx.close();
    });
  const realRequired = () =>
    group("W2 원광 엔진의 필수 후보", async () => {
      const { ctx, page, writes, roadmap } = await persona("P11");
      await step(page, "W2-INT02-REAL-ENGINE", REAL_REQUIRED, async () => {
        await startEmptyRoadmap(page, "SYN-STU-E2E-15");
        await menu(page, "내 이력");
        await chooseCsv(page, Buffer.from(FIFTEEN));
        await button(page, "고른 5행을 편집본에 넣기").click();
        await save(page);
        await historySaved(page, 1);
        await page.getByRole("link", { name: "저장한 이력으로 추천 보기" }).click();
        await button(page, pick.required).waitFor();
        const check = await api(ctx, "GET", "/api/graduation");
        const before = await api(ctx, "GET", "/api/recommendations");
        const [need] = check.missingRequirements;
        const [first] = before.courses;
        expect(before.engineStatus === "ready" && same(before.basis, check.basis), "추천과 졸업 점검의 기준이 다릅니다.", { before: before.basis, check: check.basis });
        expect(same([first.courseId, first.ruleId], [need.courseCode, need.ruleId]) && first.reason.startsWith(need.reason), "맨 앞 후보가 졸업 점검의 필수 과목과 다릅니다.", { first, need });
        expect(before.courses.every((c) => c.offering !== "confirmed"), "2026-2 자료로 2027-1 개설을 확정으로 냈습니다.", before.courses);
        const recMajor = (await openGraduation(page)).locator('[data-area="major1"]');
        await recMajor.getByText("6학점", { exact: true }).waitFor();
        await recMajor.getByText("3학점", { exact: true }).waitFor();
        const required = page.locator(".recommendation article").filter({ has: page.getByRole("heading", { name: first.title, exact: true }) });
        await required.getByText("근거 보기", { exact: true }).click();
        await required.getByText(/^연결된 졸업 요건 · /).waitFor();
        await required.getByRole("button", { name: "강의계획서 수업목표 보기", exact: true }).click();
        const syllabus = required.getByLabel("분반별 수업목표");
        await syllabus.waitFor();
        const sections = await api(ctx, "GET", `/api/offerings?term=${encodeURIComponent(first.term)}&courseId=${encodeURIComponent(first.courseId)}`);
        const objective = sections.find((section) => section.objective)?.objective;
        expect(objective ? (await syllabus.innerText()).includes(objective) : (await syllabus.innerText()).includes("수업목표 근거 부족"), "추천 행의 수업목표가 분반 API 근거와 다릅니다.");
        await openApproval(page, pick.required);
        const sent = writes.length;
        await approve(page).evaluate((b) => (b.click(), b.click()));
        await page.getByTestId("approval-done").waitFor();
        expect(writes.length === sent + 1 && same(plan(await roadmap()), ["SYN-BASIC-01@2027-1"]), "승인한 필수 과목이 한 번만 저장되지 않았습니다.", writes);
        const after = await api(ctx, "GET", "/api/recommendations");
        const done = await api(ctx, "GET", "/api/graduation");
        const major = done.areas.find((a) => a.areaId === "major1");
        expect(done.missingRequirements.length === 0 && after.courses.every((c) => c.ruleId !== need.ruleId), "계획한 필수 과목이 아직 필수 후보입니다.", after.courses);
        expect(same([major.confirmed, major.remaining, major.projectedRemaining], [9, 6, 0]), "확정·예상 잔여가 기준값과 다릅니다.", major);
        await button(page, pick.required).waitFor({ state: "detached" }); // 저장한 계획으로 추천을 다시 받은 뒤 다시 편다
        await openGraduation(page);
        await recMajor.getByText("0학점", { exact: true }).waitFor();
        await recMajor.getByText("6학점", { exact: true }).waitFor();
        await shot(page, "w2-int02-real-engine");
        // 원광 엔진(114b80e)은 계획에 넣은 과목도 탐색 후보로 다시 낸다. 다시 골라도 저장되지 않아야 한다.
        const relisted = after.courses.some((c) => c.courseId === need.courseCode);
        if (relisted) {
          const [planned, count] = [await roadmap(), writes.length];
          await page.reload();
          await button(page, pick.required).waitFor();
          await openApproval(page, pick.required);
          await page.getByTestId("approval-items").getByText("2027-1 계획에 이미 있습니다.").waitFor();
          expect((await approve(page).isDisabled()) && same(await roadmap(), planned) && writes.length === count, "이미 계획한 과목을 다시 저장할 수 있습니다.", writes);
        }
        return { relistedButBlocked: relisted, required: { courseId: first.courseId, ruleId: first.ruleId, reason: first.reason }, before: before.courses.map((c) => c.courseId), after: after.courses.map((c) => c.courseId), major1: [major.confirmed, major.remaining, major.projectedRemaining] };
      });
      await step(page, "W2-REVIEW", REVIEW, async () => {
        const general = async () => (await api(ctx, "GET", "/api/recommendations")).courses.filter((c) => c.kind === "general");
        const [before, count] = [await general(), writes.length];
        await menu(page, "학기 돌아보기");
        await page.getByText("2026학년도 1학기는 어땠나요?").waitFor(); // 2026-2 과목은 아직 수강 중이다
        const course = page.getByTestId("reflections").locator('[data-course="SYN-LIBERAL"]');
        await course.getByRole("button", { name: "잘 맞았어요", exact: true }).click();
        await course.locator("summary").click();
        await course.getByRole("group", { name: "힘들었던 방식" }).getByRole("checkbox", { name: "발표" }).check();
        await course.getByLabel("더 배우고 싶은 주제").fill("이야기");
        await course.getByRole("button", { name: "주제와 메모 저장", exact: true }).click();
        const moved = (list, courseId, place) => page.getByRole("list", { name: list }).locator(`[data-course="${courseId}"]`).getByText(place, { exact: true }).waitFor();
        await moved("앞으로 온 과목", "SYN-LIBERAL-12", "교양 2번째에서 1번째로");
        await moved("뒤로 간 과목", "SYN-LIBERAL-11", "교양 1번째에서 2번째로");
        await page.setViewportSize({ width: 360, height: 780 });
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await shot(page, "w2-review-360");
        await page.setViewportSize({ width: 1280, height: 900 });
        expect(over <= 0, "360px에서 가로로 넘칩니다.", { over });
        await page.reload();
        await course.getByText("힘들었던 방식 발표 · 배우고 싶은 주제 이야기", { exact: false }).waitFor();
        const after = await general();
        expect(same(before.map((c) => c.courseId), ["SYN-LIBERAL-11", "SYN-LIBERAL-12"]) && same(after.map((c) => c.courseId), ["SYN-LIBERAL-12", "SYN-LIBERAL-11"]), "소감이 추천 순서를 바꾸지 않았습니다.", { before, after });
        expect(writes.length > count && writes.slice(count).every((request) => request === "PUT /api/reflections"), "소감 말고 다른 것을 저장했습니다.", writes.slice(count));
        await menu(page, "추천");
        await showAll(page);
        await page.locator(".recommendation article").filter({ has: page.getByRole("heading", { name: after[0].title, exact: true }) }).getByText(`소감과 맞는 점 · ${after[0].notes[0].text}`, { exact: true }).waitFor();
        await switchTo(page, "SYN-STU-02");
        const other = await api(ctx, "GET", "/api/reflections");
        expect(other.version === 0 && other.courses.every((c) => c.reflection === null), "다른 학생에게 소감이 보입니다.", other);
        return { before: before.map((c) => c.courseId), after: after.map((c) => [c.courseId, ...c.notes.map((n) => n.text)]), writes: writes.slice(count).length };
      });
      await ctx.close();
    });
  const engineFailure = () =>
    group("W2 추천 엔진 실패", async () => {
      const { ctx, page, writes, roadmap } = await persona("P4");
      await step(page, "W2-P3-AI-FAILURE", "과목 추천 엔진이 시간 초과로 실패해도 상태를 알리고, 규칙 추천·근거·졸업 잔여는 보이며 승인할 수 있다 (주입한 TimeoutError, 실제 AI 아님)", async () => {
        const logStart = fs.statSync(path.join(outDir, "server.log")).size;
        const asked = [];
        ctx.on("request", (request) => request.url().endsWith("/api/recommendations") && asked.push(request.url()));
        await startAs(page, "SYN-STU-02");
        await menu(page, "내 이력");
        await importSample(page);
        await save(page);
        await historySaved(page, 1);
        asked.length = 0; // 홈의 추천 미리보기와 별도로, 이 화면의 자동 재호출만 센다.
        await page.getByRole("link", { name: "저장한 이력으로 추천 보기" }).click();
        await engineIs(page, "failed");
        const { engineStatus } = await api(ctx, "GET", "/api/recommendations");
        await (await openGraduation(page)).waitFor();
        const text = await page.locator(".recommendation").innerText();
        expect(text.includes("시연 전공기초 입문 요건을 아직 충족하지 못했습니다."), "엔진 실패 후 필수 과목 근거가 없습니다.", text);
        const total = page.getByTestId("recommendation-graduation").locator('[data-area="total"]');
        await total.getByText("시연 총학점", { exact: true }).waitFor();
        await total.getByText("부족", { exact: true }).waitFor();
        await total.getByText("18학점", { exact: true }).waitFor();
        expect((await button(page, pick.required).count()) === 1, "엔진이 실패하자 규칙이 고른 필수 과목이 사라졌습니다.", text);
        const offered = await page.getByRole("checkbox", { name: /합성 표본 과목도 보기/ }).count();
        expect(engineStatus === "failed" && (await samples(page)) === 0 && offered === 0, "실패한 추천을 표본으로 가렸습니다.", { engineStatus, offered });
        const notice = await page.getByTestId("engine-notice").getByRole("status").innerText();
        await shot(page, "w2-p4-engine-failed");
        await openApproval(page, pick.required);
        await approve(page).click();
        await page.getByTestId("approval-done").waitFor();
        const saved = await roadmap();
        expect(saved.items.some((item) => item.courseId === "SYN-BASIC-01" && item.term === "2027-1"), "규칙이 고른 과목이 저장되지 않았습니다.", saved);
        expect(asked.length === 1, "실패한 추천을 자동으로 다시 불렀습니다.", asked);
        const logged = new Set(fs.readFileSync(path.join(outDir, "server.log")).subarray(logStart).toString("utf8").match(/course engine failed: \w+/g));
        expect(same([...logged], ["course engine failed: TimeoutError"]), "서버 로그의 실패 원인이 주입한 TimeoutError가 아닙니다.", [...logged]);
        return { engineStatus, notice, injected: "TimeoutError", automaticRetries: 0, writes: [...writes] };
      });
      await step(page, "W2-INT04-PDF-AGAIN", PDF_AGAIN, async () => {
        const mine = async () => [await api(ctx, "GET", "/api/history"), await api(ctx, "GET", "/api/roadmaps")];
        const before = await mine();
        const result = await pdfRoundTrip(ctx, page, "E2E-AGAIN.pdf");
        await restartWithEngine("fail");
        await page.reload();
        await page.getByText("정답입니다.", { exact: true }).waitFor();
        expect(same(await mine(), before), "PDF 흐름 뒤에 이력이나 계획이 바뀌었습니다.");
        return { ...result, engineStatus: "failed", realOpenAiCalled: false, restarted: true };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 과목 직접 입력과 질문 추천
  const ownCourses = () =>
    group("W2 과목 직접 입력", async () => {
      const { ctx, page, writes, roadmap } = await persona("P7");
      await step(page, "W2-OWN-COURSE", "목록에 없는 과목을 문장으로 적으면 칸이 나뉘고, 비어 있는 학점·이수구분을 설문으로 골라 로드맵에 저장한다 (가짜 모델)", async () => {
        await startEmptyRoadmap(page, "SYN-STU-E2E-15");
        await menu(page, "로드맵");
        await page.getByLabel("듣고 싶은 과목을 편하게 적으세요").fill("2027-1에 합성 머신러닝 실습, 김하나 교수님 02분반");
        await button(page, "AI로 칸 채우기").click();
        const survey = page.getByRole("form", { name: "과목 정보 확인" });
        const filled = await Promise.all(["과목명 (필수)", "교수명", "분반"].map((name) => survey.getByLabel(name).inputValue()));
        expect(same(filled, ["합성 머신러닝 실습", "김하나", "02"]), "적은 값이 칸에 들어가지 않았습니다.", filled);
        await button(page, "이 과목을 로드맵에 넣기").click();
        await survey.getByRole("alert").waitFor(); // 적지 않은 학점은 학생이 고른다
        await survey.getByLabel("3학점", { exact: true }).check();
        await survey.getByLabel("선택필수교양", { exact: true }).check();
        await button(page, "이 과목을 로드맵에 넣기").click();
        await page.getByText(/2027-1에 '합성 머신러닝 실습'을\(를\) 넣었습니다/).waitFor();
        const dock = page.getByTestId("save-dock");
        await page.evaluate(() => scrollTo(0, 0));
        expect(await dock.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1), "맨 위에서 저장 막대가 보이지 않습니다.");
        await button(page, "저장하기").click();
        await button(page, "확인하고 저장").click();
        await dock.getByText(/저장했습니다/).waitFor();
        const [item] = (await roadmap()).items;
        const mine = (await api(ctx, "GET", "/api/catalog")).courses.find((course) => course.courseId === item.courseId);
        expect(item.term === "2027-1" && mine.title === "합성 머신러닝 실습" && mine.category === "liberal_distribution" && mine.credits === 3, "적은 과목이 저장되지 않았습니다.", { item, mine });
        await shot(page, "w2-own-course");
        return { courseId: item.courseId, realOpenAiCalled: false };
      });
      await step(page, "W2-ADVICE", "원하는 것을 적으면 이유와 함께 후보를 받고, 고른 것만 확인을 거쳐 로드맵에 저장한다 (가짜 모델)", async () => {
        await menu(page, "추천");
        await page.getByLabel("원하는 것 적기").fill("발표를 연습할 수 있는 과목이나 활동");
        await button(page, "AI에게 물어보기").click();
        await page.getByTestId("advice-result").waitFor();
        const mode = await page.getByTestId("advice-result").getAttribute("data-mode");
        await button(page, "조건 고르기").click();
        await page.getByLabel("발표를 키우는 과목", { exact: true }).check();
        await button(page, "AI 없이 바로 찾기").click();
        const result = page.locator('[data-testid="advice-result"][data-mode="rules"]');
        await result.waitFor();
        const before = writes.length;
        await result.getByRole("button", { name: / 담기$/ }).first().click();
        expect(writes.length === before, "고르기만 했는데 저장 요청이 나갔습니다.", writes);
        await page.getByRole("button", { name: "1개 로드맵에 넣기", exact: true }).click();
        await page.getByTestId("approval-items").waitFor();
        await approve(page).click();
        await page.getByTestId("approval-done").waitFor();
        const saved = await roadmap();
        expect(mode === "ai" && saved.items.length + saved.activities.length === 2, "고른 추천이 저장되지 않았습니다.", { mode, saved });
        await shot(page, "w2-advice");
        return { mode, saved: saved.version, realOpenAiCalled: false };
      });
      await step(page, "W2-CAREER", "직업 카드의 부족한 경험에서 과목을 담아 로드맵에 저장하면, AI를 다시 부르지 않고 그 역량이 계획한 것으로 바뀐다 (가짜 모델)", async () => {
        const mine = await api(ctx, "GET", "/api/history");
        await api(ctx, "PATCH", "/api/history", { expectedVersion: mine.version, goal: "데이터 분석", interests: ["인공지능"], courses: mine.courses, activities: mine.activities });
        await menu(page, "로드맵");
        await page.reload(); // 다른 곳에서 저장한 목표를 다시 읽는다
        await menu(page, "추천");
        await button(page, "AI 진로 추천받기").click();
        const card = page.locator(".careers article");
        const group = (name) => card.locator("section").filter({ has: page.getByRole("heading", { level: 5, name }) });
        const gaps = group(/^부족한 경험/);
        await gaps.waitFor();
        const before = await card.getByRole("heading", { level: 5 }).allTextContents();
        const pick = gaps.getByRole("button", { name: /담기$/ }).first();
        const title = (await pick.getAttribute("aria-label")).replace(/ 담기$/, "");
        await pick.click();
        await page.setViewportSize({ width: 360, height: 780 });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        await shot(page, "w2-career-360");
        await page.setViewportSize({ width: 1280, height: 900 });
        const source = await roadmap();
        await page.getByRole("button", { name: "1개 로드맵에 넣기", exact: true }).click();
        await page.getByTestId("approval-items").waitFor();
        await approve(page).click();
        await page.getByTestId("approval-done").waitFor();
        await menu(page, "추천");
        const planned = group(/^배우는 중이거나 계획한 역량/);
        await planned.getByText(title, { exact: false }).first().waitFor();
        const after = await card.getByRole("heading", { level: 5 }).allTextContents();
        const saved = await roadmap();
        await shot(page, "w2-career-planned");
        const asked = writes.filter((request) => request === "POST /api/careers").length;
        expect(overflow <= 0, "360px에서 가로로 넘칩니다.", overflow);
        expect(same(before, ["부족한 경험 3개"]) && same(after, ["배우는 중이거나 계획한 역량 1개", "부족한 경험 2개"]) && asked === 1, "저장한 뒤 역량의 상태가 바뀌지 않았거나 AI를 다시 불렀습니다.", { before, after, asked });
        expect(saved.items.length === source.items.length + 1, "담은 과목이 저장되지 않았습니다.", plan(saved));
        return { title, before, after, asked, realOpenAiCalled: false };
      });
      await step(page, "W2-INTEREST", "진로 검사에서 끌리는 일을 고르면 공식 진로와 함께 트랙이 나오고, 새로고침해도 남으며, 관심 분야로 저장해 트랙 조합 찾기까지 이어진다", async () => {
        await page.goto(`${base}/interests`);
        const press = (text, label) => page.getByRole("group", { name: text }).getByRole("button", { name: label }).click();
        for (const text of ["숫자와 자료에서 규칙을 찾아 설명하기", "앱이나 웹 서비스를 코드로 만들기", "인공지능이 배우고 판단하게 만들기"]) await press(text, "끌려요");
        await press("무대에서 춤추거나 연기하고 노래하기", "별로예요");
        await page.setViewportSize({ width: 360, height: 780 });
        await shot(page, "w2-interest-360");
        const overflow = [await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)];
        await page.getByText("쓰기 편하고 보기 좋은 물건 만들기").scrollIntoViewIfNeeded();
        await page.getByRole("button", { name: "이어지는 트랙 보기" }).click();
        const list = page.getByRole("region", { name: "많이 이어지는 트랙" });
        const names = () => list.getByRole("heading", { level: 3 }).allTextContents();
        await list.waitFor();
        overflow.push(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth));
        const { y } = await page.getByText("끌리는 일과 이어지는 트랙이에요").boundingBox();
        await page.setViewportSize({ width: 1280, height: 900 });
        const before = await names();
        await page.reload();
        await list.waitFor();
        const first = await list.getByRole("article").first().innerText();
        const after = await names();
        await shot(page, "w2-interest");
        await page.getByRole("link", { name: "내 관심 분야에 넣기" }).click();
        await page.getByRole("button", { name: "저장하기" }).click();
        await page.getByRole("button", { name: "확인하고 저장" }).click();
        await page.getByText(/이력을 저장했습니다/).waitFor();
        const { interests } = await api(ctx, "GET", "/api/history");
        await page.goBack();
        await page.getByRole("link", { name: "이 분야로 트랙 조합 찾기" }).click();
        await page.getByRole("button", { name: "AI 없이 바로 찾기" }).click();
        await page.getByTestId("combo-result").waitFor();
        const combos = await page.getByTestId("combo-result").getByRole("heading", { level: 3 }).allTextContents();
        expect(overflow.every((width) => width <= 0), "360px에서 가로로 넘칩니다.", overflow);
        expect(y > 0 && y < 300, "긴 문항의 아래에서 누르면 결과가 맨 위부터 보이지 않습니다.", y);
        expect(/^빅데이터트랙/.test(before[0]) && first.includes("데이터 사이언티스트") && same(before, after), "이어지는 트랙이 다르거나 새로고침하면 사라집니다.", { before: before.slice(0, 6), after: after.slice(0, 6), first });
        expect(same([...interests].sort(), ["데이터 분석", "소프트웨어 개발", "인공지능"]) && combos.length > 0, "관심 분야가 저장되지 않았거나 조합을 찾지 못했습니다.", { interests, combos });
        return { tracks: before.length, first: before[0], interests, combos };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 계획 문제의 수정안
  const planFixes = () =>
    group("W2 계획 문제와 수정안", async () => {
      const { ctx, page, writes, roadmap } = await persona("P8");
      /** 계획을 저장한 횟수. 학기당 최대 학점 같은 설정은 계획의 내용이 아니라 바로 저장한다. */
      const saves = () => writes.filter((request) => request.startsWith("PATCH") && !request.endsWith("/settings")).length;
      const box = page.getByRole("region", { name: "계획 문제와 수정안", exact: true });
      await step(page, "W2-PLAN-FIX", "필수과목을 빼면 근거와 두 수정안이 나오고, 차이를 듣고 하나를 적용해 저장하면 경고가 사라지며 학점이 갱신된다 (가짜 모델)", async () => {
        await startAs(page, "SYN-STU-01");
        await menu(page, "로드맵");
        await page.getByTestId("no-issues").waitFor();
        await page.getByLabel("내가 정한 학기당 최대 학점").fill("6");
        await button(page, "이 학점으로 점검").click();
        // 필수과목을 빼고 그 자리를 다른 과목으로 채운다. 저장하지 않아도 바로 점검한다.
        await page.getByRole("button", { name: /SYN-COURSE-01.*2027-1 삭제$/ }).click();
        await addCourse(page, "SYN-COURSE-03", "2027-1");
        await addCourse(page, "SYN-COURSE-04", "2027-1");
        const options = box.locator('[data-code="REQUIRED_COURSE_MISSING"] .fix');
        await options.nth(1).waitFor();
        const titles = await options.getByRole("heading").allInnerTexts();
        expect(titles[0].includes("2027년 1학기에 자료구조 학습 실습 넣고") && titles[1].includes("담은 과목은 그대로 두고"), "자리를 만드는 안과 그대로 두는 안이 아닙니다.", titles);
        await button(page, "두 안의 차이 설명 듣기").click();
        const mode = await page.getByTestId("fix-explanation").getAttribute("data-mode");
        await page.setViewportSize({ width: 360, height: 780 });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        await shot(page, "w2-plan-fix-360");
        await page.setViewportSize({ width: 1280, height: 900 });
        expect(mode === "ai" && overflow <= 0, "설명이 없거나 360px에서 가로로 넘칩니다.", { mode, overflow });
        await options.first().getByRole("button", { name: /적용$/ }).click();
        await page.getByTestId("fix-applied").waitFor();
        await page.getByTestId("no-issues").waitFor();
        expect(saves() === 0, "적용만 했는데 저장 요청이 나갔습니다.", writes);
        await shot(page, "w2-plan-fix-applied");
        await save(page);
        await versionIs(page, 2);
        const saved = await roadmap();
        // SYN-COURSE-02는 1학기에만 열리는 과목이라 2027-2가 아니라 2028-1로 옮긴다.
        expect(same(plan(saved), ["SYN-COURSE-01@2027-1", "SYN-COURSE-02@2028-1", "SYN-COURSE-03@2027-1", "SYN-COURSE-04@2027-1"]), "적용한 안과 저장된 계획이 다릅니다.", plan(saved));
        expect((await page.getByTestId("credits").innerText()).includes("2027-1: 6학점, 2028-1: 3학점"), "학기별 학점이 갱신되지 않았습니다.");
        return { titles, mode, plan: plan(saved), realOpenAiCalled: false };
      });
      await step(page, "W2-PLAN-RESTORE", "저장본 이력에서 바꾼 이유와 내용을 보고, 처음 계획을 편집본에 올려 새 저장본으로 저장한다", async () => {
        await button(page, "이전 계획 보기").click();
        const list = page.getByTestId("versions");
        const latest = await list.locator('[data-version="2"]').innerText();
        expect(latest.includes("2027년 1학기에 자료구조 학습 실습 넣고") && latest.includes("소프트웨어 검증 실습 옮김"), "바꾼 이유나 내용이 이력에 없습니다.", latest);
        await button(page, "저장본 1의 계획으로 되돌리기").click();
        await save(page);
        await versionIs(page, 3);
        const saved = await roadmap();
        expect(same(plan(saved), ["SYN-COURSE-01@2027-1", "SYN-COURSE-02@2027-1"]) && saved.maxCredits === 6, "처음 계획으로 돌아가지 않았습니다.", saved);
        await list.locator('[data-version="3"]').waitFor();
        return { version: saved.version, plan: plan(saved), latest };
      });
      await step(page, "W2-DRAG", "손잡이를 잡아 다른 학기 카드와 아래 학기 줄에 끌어다 놓으면 편집본에서 옮겨지고, 저장하면 같은 항목의 학기만 바뀐다", async () => {
        const before = await roadmap();
        const cards = page.getByTestId("roadmap-items");
        const grip = cards.locator("li", { hasText: "소프트웨어 검증 실습" }).locator(".grip");
        const names = (term) => cards.locator(`[data-term="${term}"] li b`).allInnerTexts();
        await cards.evaluate((element) => element.scrollIntoView());
        const drag = async (place) => {
          const [x, y] = await middle(grip);
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + 20, y + 20, { steps: 3 });
          await page.mouse.move(...(await middle(place)), { steps: 5 });
          await page.screenshot({ path: path.join(outDir, "w2-drag.png") }); // 전체 화면을 찍으면 창 크기가 바뀌어 끌기가 흔들린다
          await page.mouse.up();
        };
        await drag(cards.locator('[data-term="2027-2"]').getByRole("heading"));
        const moved = [await names("2027-1"), await names("2027-2")];
        expect(same(moved[0], ["자료구조 학습 실습"]) && same(moved[1], ["소프트웨어 검증 실습"]), "놓은 카드로 옮겨지지 않았습니다.", moved);
        await drag(page.getByTestId("drop-terms").locator('[data-drop="2028-1"]'));
        expect(same(await names("2028-1"), ["소프트웨어 검증 실습"]) && same((await roadmap()).items, before.items), "학기 줄에 놓은 학기로 옮겨지지 않았거나 저장 전에 바뀌었습니다.");
        await save(page);
        await versionIs(page, before.version + 1);
        const rows = (items) => items.map(({ itemId, courseId, term }) => `${itemId}:${courseId}@${term}`);
        const saved = await roadmap();
        expect(same(rows(saved.items), rows(before.items).map((row) => row.replace("SYN-COURSE-02@2027-1", "SYN-COURSE-02@2028-1"))), "끌어다 놓은 것 말고 다른 것이 바뀌었습니다.", rows(saved.items));
        return { plan: plan(saved) };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 여러 계획과 상담 자료
  const manyPlans = () =>
    group("W2 여러 계획, 상담 자료와 포트폴리오", async () => {
      const { ctx, page, writes, roadmap } = await persona("P9", { permissions: ["clipboard-read", "clipboard-write"] });
      const fits = async (width, height) => {
        const before = page.viewportSize();
        await page.setViewportSize({ width, height });
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        return { over, back: () => page.setViewportSize(before) };
      };
      await step(page, "W2-PLANS", "고친 계획을 새 안으로 저장하면 원래 안은 그대로이고, 나란히 비교해 고른 안이 대표가 되어 졸업 점검에 쓰인다", async () => {
        await startAs(page, "SYN-STU-01");
        await menu(page, "로드맵");
        const first = await roadmap();
        await addCourse(page, "SYN-COURSE-03", "2027-2");
        await button(page, "저장하기").click();
        await button(page, "새 안으로 저장").click();
        await page.getByText("새 안으로 저장했습니다: 2안.").waitFor();
        await button(page, "나란히 비교").click();
        const table = page.getByTestId("plan-table");
        await table.waitFor();
        const names = await table.locator("thead th").allInnerTexts();
        const phone = await fits(360, 780);
        await shot(page, "w2-plans-360");
        await phone.back();
        expect(names.some((name) => name.includes("1안")) && names.some((name) => name.includes("2안")) && phone.over <= 0, "두 안이 비교표에 없거나 360px에서 가로로 넘칩니다.", { names, over: phone.over });
        await button(page, "대표로 정하기").click();
        await page.getByTestId("main-plan").getByText(/^대표 계획입니다/).waitFor();
        const [main, other] = await api(ctx, "GET", "/api/roadmaps");
        expect(main.name === "2안" && main.isMain && plan(main).includes("SYN-COURSE-03@2027-2"), "새 안이 대표가 되지 않았습니다.", main);
        expect(other.roadmapId === first.roadmapId && other.version === first.version && !other.isMain && same(plan(other), plan(first)), "새 안으로 저장했는데 원래 계획이 바뀌었습니다.", other);
        const checked = await api(ctx, "GET", "/api/graduation");
        expect(checked.basis.roadmapId === main.roadmapId, "졸업 점검이 대표 계획을 쓰지 않습니다.", checked.basis);
        return { names, main: plan(main), other: plan(other), writes: [...writes] };
      });
      await step(page, "W2-SYSTEM-AFTER", "학사제도를 학교 안내를 보며 골라 넣고 졸업 후 계획을 글로 적어 함께 저장하면, 새로고침 뒤에도 남고 졸업 점검의 값은 그대로다", async () => {
        const before = await roadmap();
        const projected = async () => (await api(ctx, "GET", "/api/graduation")).areas.map((area) => [area.areaId, area.projected]);
        const counted = await projected();
        const activity = page.getByRole("form", { name: "활동 추가" });
        await activity.getByRole("combobox", { name: "종류" }).selectOption({ label: "학사제도" });
        await activity.getByRole("combobox", { name: "제도", exact: true }).selectOption({ label: "일반휴학" });
        const facts = await activity.getByRole("definition").count();
        const guide = await activity.getByRole("link", { name: "학교 안내" }).getAttribute("href");
        await activity.getByRole("combobox", { name: "학기", exact: true }).fill("2027-2");
        await button(page, "편집본에 활동 추가").click();
        await page.getByTestId("roadmap-activities").getByText("이 학기에 담은 과목이 있음").waitFor();
        const after = page.getByRole("form", { name: "졸업 후 계획 추가" });
        await after.getByRole("button", { name: "추가 자격증" }).click();
        await page.keyboard.type("합성 기사 따기");
        await after.getByRole("button", { name: "편집본에 계획 추가" }).click();
        const phone = await fits(360, 780);
        await shot(page, "w2-system-after-360");
        await phone.back();
        await save(page);
        await versionIs(page, before.version + 1);
        await page.reload();
        await page.getByTestId("roadmap-after").getByText("추가 자격증: 합성 기사 따기").waitFor();
        const saved = (await roadmap()).activities.map(({ kind, title, term }) => `${kind}:${title}@${term}`);
        expect(facts === 3 && new URL(guide).hostname.endsWith("hansung.ac.kr") && phone.over <= 0, "학교 안내가 없거나 360px에서 가로로 넘칩니다.", { facts, guide, over: phone.over });
        expect(same(saved, ["system:일반휴학@2027-2", "after:추가 자격증: 합성 기사 따기@G1"]) && same(await projected(), counted), "저장한 계획이 다르거나 졸업 점검의 값이 바뀌었습니다.", saved);
        return { saved, guide };
      });
      await step(page, "W2-SHARE", "보이는 모습을 확인하고 계획을 익명으로 공개하면 낱말로 찾아 새 계획안으로 가져올 수 있고, 다른 시연에서는 보이지 않으며, 거두면 목록에서 사라진다", async () => {
        const source = await roadmap();
        const before = writes.length;
        await page.getByRole("link", { name: "익명으로 공개", exact: true }).click();
        await page.getByLabel("제목", { exact: true }).fill("합성 데이터 로드맵");
        const preview = await page.getByTestId("shared-terms").innerText();
        const phone = await fits(360, 780);
        await shot(page, "w2-share-360");
        await phone.back();
        expect(preview.includes("2학년 2학기") && preview.includes("일반휴학") && !preview.includes("합성 기사 따기") && phone.over <= 0, "미리 보는 모습이 계획과 다르거나 360px에서 가로로 넘칩니다.", { preview, over: phone.over });
        expect(writes.length === before, "보기만 했는데 저장 요청이 나갔습니다.", writes.slice(before));
        await button(page, "익명으로 공개하기").click();
        await page.getByText(/^익명으로 공개했습니다/).waitFor();
        await page.getByRole("link", { name: "로드맵 찾기로 돌아가기" }).click();
        await page.getByLabel("찾는 말").fill("합성데이터");
        await button(page, "찾기").click();
        await page.getByTestId("shared-list").getByText("내가 공개함").waitFor();
        const shared = (await api(ctx, "GET", "/api/shared-roadmaps")).shared[0];
        const other = await persona("P10");
        await api(other.ctx, "POST", "/api/demo/sessions", { studentId: "SYN-STU-01" }, 201);
        const seen = (await api(other.ctx, "GET", "/api/shared-roadmaps")).total;
        await api(other.ctx, "GET", `/api/shared-roadmaps/${shared.shareId}`, undefined, 404);
        await other.ctx.close();
        expect(seen === 0, "다른 시연에서 이 시연의 공개 로드맵이 보입니다.", seen);
        await page.getByRole("link", { name: "합성 데이터 로드맵 보기" }).click();
        await button(page, "내 계획안으로 가져오기").click();
        await page.getByTestId("brought").getByRole("link", { name: "내 계획안에서 보기" }).click();
        await page.getByRole("navigation", { name: "계획안 고르기" }).getByText("합성 데이터 로드맵").waitFor();
        const copy = (await api(ctx, "GET", "/api/roadmaps")).find(({ name }) => name === "합성 데이터 로드맵");
        expect(!copy.isMain && same(plan(copy), plan(source)) && same(copy.activities.map(({ title, term }) => `${title}@${term}`), ["일반휴학@2027-2"]), "가져온 계획안이 공개한 내용과 다릅니다.", copy);
        expect(same(await roadmap(), source), "가져왔는데 원래 계획이 바뀌었습니다.");
        await page.goto(`${base}/explore?share=${source.roadmapId}`);
        await button(page, "공개 거두기").click();
        await button(page, "거두기").click();
        await page.getByText(/^공개를 거뒀습니다/).waitFor();
        const left = (await api(ctx, "GET", "/api/shared-roadmaps")).total;
        const sent = writes.slice(before).map((request) => request.replace(shared.shareId, "S").replace(source.roadmapId, "P"));
        expect(left === 0 && same(sent, ["PUT /api/roadmaps/P/share", "POST /api/shared-roadmaps/S/imports", "DELETE /api/roadmaps/P/share"]), "거둔 로드맵이 남았거나 다른 것을 저장했습니다.", { left, sent });
        await api(ctx, "DELETE", `/api/roadmaps/${copy.roadmapId}?expectedVersion=1`, undefined, 204);
        return { plan: plan(copy), sent };
      });
      await step(page, "W2-CONSULT", "상담 자료에 대표 계획과 확인할 질문이 모이고, 뺀 질문과 더한 질문이 새로고침 뒤에도 남으며, 복사한 글과 종이에는 고른 것만 나온다", async () => {
        await page.getByRole("navigation", { name: "로드맵 안의 화면" }).getByRole("link", { name: "상담 자료", exact: true }).click();
        const list = page.getByTestId("consult-questions");
        await list.waitFor();
        const before = writes.length;
        const dropped = (await list.locator("li").first().locator("label > span").innerText()).split("\n")[0];
        const mine = "휴학하면 이 계획은 어떻게 되나요?";
        await list.getByRole("checkbox").first().uncheck();
        await page.getByLabel("더 묻고 싶은 것").fill(mine);
        await button(page, "질문 넣기").click();
        await page.waitForTimeout(500); // 저장은 누르는 대로 뒤에서 한다
        await page.reload();
        await list.getByText(mine).waitFor();
        expect((await list.getByRole("checkbox").first().isChecked()) === false, "뺀 질문이 새로고침 뒤 되돌아왔습니다.");
        expect(writes.length > before && writes.slice(before).every((request) => request === "PUT /api/consultation/notes"), "질문 말고 다른 것을 저장했습니다.", writes.slice(before));
        await button(page, "글로 복사").click();
        await page.getByText(/^글로 복사했습니다/).waitFor();
        const text = await page.evaluate(() => navigator.clipboard.readText());
        expect(text.includes("■ 대표 계획 '2안'") && text.includes("학사제도: 일반휴학") && text.includes("- 졸업 1년 차: 추가 자격증: 합성 기사 따기") && text.includes(mine) && !text.includes(dropped) && text.includes("■ 자료 기준일"), "복사한 글이 고른 내용과 다릅니다.", text);
        await page.emulateMedia({ media: "print" });
        const paper = await fits(688, 1000); // A4에서 여백을 뺀 너비
        const visible = {
          blanks: await page.getByText("상담한 날", { exact: true }).isVisible(),
          mine: await list.getByText(mine).isVisible(),
          dropped: await list.getByText(dropped).isVisible(),
          menu: await page.getByRole("navigation").count(),
          buttons: await page.getByRole("button").count(),
        };
        await shot(page, "w2-consult-paper");
        await paper.back();
        await page.emulateMedia({ media: null });
        expect(same(visible, { blanks: true, mine: true, dropped: false, menu: 0, buttons: 0 }) && paper.over <= 0, "종이에 나올 것과 나오지 않을 것이 다르거나 가로로 넘칩니다.", { visible, over: paper.over });
        return { questions: await list.locator("li").count(), dropped, realOpenAiCalled: false };
      });
      await step(page, "W2-PORTFOLIO", "이수한 과목과 활동이 그래프와 목록으로 모이고, 고른 경험과 글이 새로고침 뒤에도 남으며, 이름은 종이와 복사에만 나오고 저장되지 않는다", async () => {
        await menu(page, "포트폴리오");
        await page.getByText("아직 내 이력에 이수한 과목이나 활동이 없습니다.", { exact: false }).waitFor();
        const course = { term: "2026-1", courseCode: "SYN-LIBERAL", title: "합성 교양", credits: 3, category: "liberal_elective", trackSlot: null, status: "completed" };
        const contest = { type: "contest", title: "합성 경진대회", term: "2026-1", url: null, summary: null, skill: "presentation", level: "demonstrated" };
        await api(ctx, "PATCH", "/api/history", { studentId: "SYN-STU-01", expectedVersion: 0, goal: "합성 서비스 기획", interests: [], courses: [course, { ...course, courseCode: "SYN-FAIL", title: "합성 놓친 과목", status: "failed" }], activities: [contest] });
        await page.reload();
        const before = writes.length;
        await button(page, "소개 쓰기").click();
        await page.getByLabel("나를 소개하는 글").fill("기획을 좋아합니다.");
        await button(page, "소개 저장").click();
        await button(page, "경험 더하기").click();
        const pickRecord = page.getByLabel("어떤 경험인가요?");
        await pickRecord.selectOption(await pickRecord.locator("option", { hasText: "합성 경진대회" }).getAttribute("value"));
        await page.getByLabel("한 일과 배운 것").fill("발표를 맡았습니다.");
        await button(page, "경험 넣기").click();
        await page.getByTestId("portfolio-entries").getByText("발표를 맡았습니다.").waitFor();
        await page.reload();
        await page.getByTestId("portfolio-entries").getByText("발표를 맡았습니다.").waitFor();
        expect(same(writes.slice(before), ["PUT /api/portfolio", "PUT /api/portfolio"]), "글 말고 다른 것을 저장했습니다.", writes.slice(before));
        await page.getByLabel("이름", { exact: true }).fill("합성 이름");
        await button(page, "글로 복사").click();
        await page.getByText(/^글로 복사했습니다/).waitFor();
        const text = await page.evaluate(() => navigator.clipboard.readText());
        expect(text.startsWith("합성 이름\n") && ["기획을 좋아합니다.", "발표를 맡았습니다.", "- 1학년 1학기 3학점: 합성 교양", "활동: 합성 경진대회"].every((part) => text.includes(part)) && !text.includes("합성 놓친 과목"), "복사한 글이 화면과 다릅니다.", text);
        const stored = await api(ctx, "GET", "/api/portfolio?grades=true");
        expect(!JSON.stringify(stored).includes("합성 이름") && stored.gpa === null, "이름이 저장됐거나 학교 기록이 없는데 성적이 왔습니다.", stored);
        await page.emulateMedia({ media: "print" });
        const paper = await fits(688, 1000); // A4에서 여백을 뺀 너비
        const visible = {
          name: await page.getByRole("heading", { name: "합성 이름" }).isVisible(),
          bars: await page.getByRole("list", { name: "학기마다 이수한 학점" }).isVisible(),
          form: await page.getByLabel("이름", { exact: true }).isVisible(),
          menu: await page.getByRole("navigation").count(),
          buttons: await page.getByRole("button").count(),
        };
        await shot(page, "w2-portfolio-paper");
        await paper.back();
        await page.emulateMedia({ media: null });
        expect(same(visible, { name: true, bars: true, form: false, menu: 0, buttons: 0 }) && paper.over <= 0, "종이에 나올 것과 나오지 않을 것이 다르거나 가로로 넘칩니다.", { visible, over: paper.over });
        const phone = await fits(360, 780);
        await page.reload();
        await page.getByTestId("portfolio-entries").waitFor();
        const kept = await page.getByLabel("이름", { exact: true }).inputValue();
        const tab = await page.getByRole("link", { name: "포트폴리오", exact: true }).boundingBox();
        await shot(page, "w2-portfolio-360");
        await phone.back();
        expect(kept === "" && phone.over <= 0 && tab.x >= 0 && tab.x + tab.width <= 360, "새로고침 뒤에도 이름이 남았거나, 360px에서 가로로 넘치거나 지금 화면의 탭이 잘립니다.", { kept, over: phone.over, tab });
        return { terms: stored.terms, skills: stored.skills.map(({ skill }) => skill) };
      });
      await step(page, "W2-PROGRESS", "계획한 것에 신청과 이수를 표시하면 새로고침 뒤에도 남고 로드맵의 진행만 올라가며, 학점과 계획은 그대로이고 학년마다 이수와 계획이 따로 모인다", async () => {
        const source = await roadmap();
        const graduation = await api(ctx, "GET", "/api/graduation");
        const before = writes.length;
        await menu(page, "로드맵 현황");
        const first = page.locator(".marks > li").first();
        const title = await first.locator("b").innerText();
        await first.getByRole("button", { name: "신청", exact: true }).click();
        await first.getByRole("button", { name: "이수", exact: true }).click();
        await page.getByText("저장했습니다.", { exact: true }).waitFor();
        await page.reload();
        await first.locator('[aria-pressed="true"]', { hasText: "이수" }).waitFor();
        const board = await api(ctx, "GET", "/api/progress");
        const total = source.items.length + source.activities.filter(({ kind }) => kind !== "after").length;
        expect(board.done === 1 && board.total === total && board.terms.flatMap(({ rows }) => rows).find((one) => one.title === title).state === "done", "표시가 저장되지 않았거나 계획한 수와 다릅니다.", { total, board });
        const cell = (year) => page.getByTestId("years").getByRole("row", { name: /^교과목/ }).locator(`[data-column="${year}"]`).innerText();
        const years = [await cell(1), await cell(2)];
        expect(years[0].trim() === "이수 3학점" && /^계획 \d+학점$/.test(years[1].trim()), "학년마다 이수와 계획이 따로 나오지 않습니다.", years);
        const phone = await fits(360, 780);
        await shot(page, "w2-progress-360");
        await phone.back();
        expect(phone.over <= 0, "360px에서 가로로 넘칩니다.", phone.over);
        expect(writes.length > before && writes.slice(before).every((request) => request === "PUT /api/progress"), "표시 말고 다른 것을 저장했습니다.", writes.slice(before));
        expect(same(await roadmap(), source) && same((await api(ctx, "GET", "/api/graduation")).areas, graduation.areas), "표시했는데 계획이나 졸업 점검의 값이 바뀌었습니다.");
        return { title, years, total };
      });
      await step(page, "W2-MISSED", "수강신청에 실패했다고 표시하면 그 학점이 계획에서 빠지고, 이어진 로드맵에서 대안을 골라 저장하면 문제가 사라지며 원래 계획은 저장본 이력에 남는다", async () => {
        const source = await roadmap();
        const counted = async () => (await api(ctx, "GET", "/api/graduation")).areas.find(({ areaId }) => areaId === "total").projected;
        const before = await counted();
        await menu(page, "로드맵 현황");
        await page.getByRole("combobox", { name: "학기", exact: true }).selectOption("2027-2");
        const row = page.locator(".marks > li").first();
        const title = await row.locator("b").innerText();
        await row.getByRole("button", { name: "실패", exact: true }).click();
        const link = page.getByRole("link", { name: `${title} 대안 보기` });
        await link.waitFor();
        const without = await counted();
        const phone = await fits(360, 780);
        await shot(page, "w2-missed-360");
        await phone.back();
        await link.click();
        const problem = page.getByTestId("issues").locator('[data-code="COURSE_MISSED"]');
        const options = problem.locator(".fix");
        await options.first().waitFor();
        const titles = await options.getByRole("heading").allInnerTexts();
        const seen = await problem.evaluate((element) => element.getBoundingClientRect().top < innerHeight);
        await shot(page, "w2-missed-options");
        expect(same((await roadmap()).items, source.items) && without < before, "표시만 했는데 계획이 바뀌었거나 그 학점이 빠지지 않았습니다.", { before, without });
        expect(phone.over <= 0 && seen && titles.length >= 2, "360px에서 가로로 넘치거나, 대안이 있는 곳으로 가지 않았거나, 견줄 대안이 없습니다.", { over: phone.over, seen, titles });
        await options.first().getByRole("button", { name: /적용$/ }).click();
        await problem.waitFor({ state: "detached" });
        await save(page);
        await versionIs(page, source.version + 1);
        const saved = await roadmap();
        const old = (await api(ctx, "GET", `/api/roadmaps/${source.roadmapId}/versions`)).find(({ version }) => version === source.version);
        expect(same(plan(old), plan(source)) && !same(plan(saved), plan(source)) && (await counted()) === before, "원래 계획이 이력에 없거나, 고른 대안이 저장되지 않았거나, 학점이 돌아오지 않았습니다.", { saved: plan(saved), old: plan(old) });
        return { title, titles, credits: { before, without }, saved: plan(saved) };
      });
      await step(page, "W2-PLANS-DELETE", "대표 계획을 지우겠다고 확인하면 그 안만 지워지고 남은 안이 대표가 된다", async () => {
        await menu(page, "로드맵");
        const doomed = await roadmap();
        await button(page, "지우기").click();
        const ask = page.getByRole("group", { name: "계획 지우기 확인" });
        await ask.getByText("대표 계획이라", { exact: false }).waitFor();
        await ask.getByRole("button", { name: "지우기", exact: true }).click();
        await page.getByText("지금은 계획이 하나입니다.", { exact: false }).waitFor();
        const left = await api(ctx, "GET", "/api/roadmaps");
        expect(left.length === 1 && left[0].name === "1안" && left[0].isMain, "남은 계획이 대표가 되지 않았습니다.", left);
        await api(ctx, "GET", `/api/roadmaps/${doomed.roadmapId}`, undefined, 404);
        return { left: left[0].name };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 운영 현황

  const operations = () =>
    group("W2 운영 현황", async () => {
      const { ctx, page } = await persona("W2 운영 시연");
      const download = async (from, name) => {
        const [file] = await Promise.all([from.waitForEvent("download"), from.getByRole("link", { name, exact: true }).click()]);
        return { name: file.suggestedFilename(), lines: fs.readFileSync(await file.path(), "utf8").trim().split("\r\n") };
      };
      await step(page, "W2-OPERATIONS-DEMO", "시연의 운영 현황은 가상 학생의 예시라고 알리고, 막대를 가리키거나 누르면 그 주의 수를 적으며, 표 두 개를 내려받고, 360px에서도 가로로 넘치지 않는다", async () => {
        await startAs(page, "SYN-STU-02");
        await page.getByRole("navigation", { name: "주요 메뉴" }).getByRole("link", { name: "운영", exact: true }).click();
        await page.getByText("시연용 예시입니다.", { exact: true }).waitFor();
        await page.getByText("가상 학생 1,400명 가운데 1,114명이 로드맵을 만들었어요", { exact: true }).waitFor();
        expect((await page.getByRole("complementary", { name: "내 계획" }).count()) === 0, "운영 현황에 한 학생의 계획이 보입니다.");
        const weeks = page.locator(".columns").first();
        const said = () => weeks.getByTestId("picked").innerText();
        const first = await said();
        const place = () => weeks.locator(".cols").evaluate((plot) => plot.getBoundingClientRect().top + window.scrollY);
        const before = await place();
        await weeks.locator(".cols > li").nth(6).hover();
        const hovered = await said();
        expect(first.startsWith("가장 많았던 때는") && hovered.startsWith("2월 1일부터 한 주") && (await place()) === before, "가리킨 주의 수가 나오지 않거나 그림이 움직입니다.", { first, hovered });
        const plans = await download(page, "로드맵 표 받기");
        const used = await download(page, "사용 기록 표 받기");
        expect(plans.name === "trackfit-roadmaps.csv" && plans.lines[0].endsWith("학생,입학 연도,학년,제1트랙,제2트랙,희망 진로,학기,과목코드,과목,학점,현황") && plans.lines.length > 1000 && used.name === "trackfit-usage.csv" && used.lines.length > 100, "내려받은 표가 다릅니다.", { plans: [plans.name, plans.lines.length], used: [used.name, used.lines.length] });
        await shot(page, "w2-operations");
        await page.setViewportSize({ width: 360, height: 780 });
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        const nav = await page.getByRole("navigation", { name: "주요 메뉴" }).getByRole("link").evaluateAll((links) => links.map((link) => ({ name: link.textContent, fits: link.scrollWidth <= link.clientWidth && link.getBoundingClientRect().right <= innerWidth })));
        await shot(page, "w2-operations-360");
        expect(over <= 0 && nav.length === 6 && nav.every(({ fits }) => fits), "360px에서 가로로 넘치거나 메뉴가 잘립니다.", { over, nav });
        return { plans: plans.lines.length, used: used.lines.length };
      });
      const formOf = (from, name) => from.getByRole("form", { name, exact: true });
      await step(page, "W2-MATERIALS-DEMO", "시연에서는 예시 로드맵을 미리 보고, 동의를 확인한 뒤 공개해 로드맵 찾기에서 가져가며, 그 시연에서만 보이고, 과목 목록은 바뀌는 것만 보여 준다", async () => {
        await page.setViewportSize({ width: 360, height: 780 });
        await page.goto(`${base}/materials`);
        await formOf(page, "로드맵 올리기").getByRole("button", { name: "예시로 해 보기", exact: true }).click();
        await page.getByTestId("roadmap-preview").getByText("학생에게 이렇게 보입니다. 아직 공개하지 않았습니다.", { exact: true }).waitFor();
        await button(page, "학생에게 공개하기").click(); // 확인하지 않으면 보내지 않는다
        expect((await api(ctx, "GET", "/api/operations/materials")).roadmaps.length === 0, "동의를 확인하지 않았는데 공개했습니다.");
        await page.getByRole("checkbox", { name: /본인의 동의를 받았습니다/ }).check();
        await button(page, "학생에게 공개하기").click();
        await page.getByText(/^‘예시: 앱 개발자로 취업한 졸업생’을 공개했습니다\./).waitFor();
        await formOf(page, "과목 목록 올리기").getByRole("button", { name: "예시로 해 보기", exact: true }).click();
        await page.getByText("시연은 여기까지입니다.", { exact: false }).waitFor();
        expect((await page.getByRole("button", { name: "이 목록 넣기" }).count()) === 0, "시연에서 과목 목록을 넣게 합니다.");
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        await shot(page, "w2-materials-360");
        expect(over <= 0, "360px에서 가로로 넘칩니다.", { over });
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(`${base}/explore`);
        const mine = page.getByTestId("center-list").getByRole("listitem");
        await mine.getByText("취업한 졸업생", { exact: true }).waitFor();
        await mine.getByRole("link", { name: "예시: 앱 개발자로 취업한 졸업생 보기", exact: true }).click();
        await button(page, "내 계획안으로 가져오기").click();
        const brought = await page.getByTestId("brought").innerText();
        const other = await persona("W2 다른 시연");
        await startAs(other.page, "SYN-STU-02");
        const elsewhere = await api(other.ctx, "GET", "/api/shared-roadmaps");
        await other.ctx.close();
        expect(brought.includes("계획안을 만들었습니다.") && elsewhere.centerTotal === 0, "가져오지 못했거나 다른 시연에도 보입니다.", { brought, elsewhere: elsewhere.centerTotal });
        return { brought: brought.split("\n")[0] };
      });
      await ctx.close();

      const join = async (username) => {
        const mine = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        await api(mine, "POST", "/api/auth/register", { username, password: "fixture-password-123", cohortYear: 2026, year: 1, collegeId: "IT공과대학", trackNames: [] }, 201);
        const own = await mine.newPage();
        own.setDefaultTimeout(15000);
        watch(own, username);
        return { ctx: mine, page: own };
      };
      const student = await join("e2e-plain-student");
      const center = await join("e2e-operator");
      await step(center.page, "W2-OPERATIONS-REAL", "운영자로 정한 계정에는 가입한 학생들이 실제로 쓴 화면이 모인 수로 나오고, 다른 학생에게는 메뉴도 자료도 나오지 않는다", async () => {
        for (const [address, title] of [["/roadmap", "로드맵"], ["/interests", "진로 검사"]]) {
          await student.page.goto(base + address);
          await student.page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor({ state: "attached" });
          await student.page.waitForLoadState("networkidle");
        }
        const links = await student.page.getByRole("navigation", { name: "주요 메뉴" }).getByRole("link").allTextContents();
        await student.page.goto(`${base}/operations`);
        await student.page.getByText("운영자로 정한 계정만 볼 수 있는 화면입니다.", { exact: true }).waitFor();
        for (const address of ["", "/roadmaps.csv", "/usage.csv"]) await api(student.ctx, "GET", `/api/operations${address}`, undefined, 403);
        expect(!links.includes("운영") && links.length === 5, "다른 학생에게 운영 메뉴가 보입니다.", links);

        await center.page.goto(base);
        await center.page.getByRole("navigation", { name: "주요 메뉴" }).getByRole("link", { name: "운영", exact: true }).click();
        await center.page.getByText(/^2026년 12월 17일 기준입니다\./).waitFor();
        expect((await center.page.getByText("시연용 예시입니다.").count()) === 0, "실제 기록을 예시라고 적었습니다.");
        const found = await api(center.ctx, "GET", "/api/operations");
        const pages = Object.fromEntries(found.pages.map(({ name, people }) => [name, people]));
        expect(!found.sample && found.people >= 2 && pages["로드맵"] >= 1 && pages["진로 검사"] >= 1 && found.days.at(-1).people >= 1, "학생이 쓴 화면이 세어지지 않았습니다.", found);
        const listed = await center.page.getByRole("list", { name: "화면마다 쓴 학생" }).getByRole("listitem").allTextContents();
        const table = await download(center.page, "사용 기록 표 받기");
        expect(listed.some((line) => line.startsWith("진로 검사")) && table.lines.some((line) => line.startsWith("2026-12-17,진로 검사,")), "화면이나 표에 학생이 쓴 화면이 없습니다.", { listed, lines: table.lines });
        return { people: found.people, pages };
      });
      await step(center.page, "W2-MATERIALS-REAL", "운영자가 올린 로드맵은 고칠 곳이 있으면 공개되지 않고, 고쳐 올리면 다른 학생이 찾아 가져가며, 과목 목록은 바뀌는 수를 본 뒤에 넣어 그대로 내려받는다", async () => {
        const table = (...rows) => ({ name: "합성 표.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\r\n"), "utf8") });
        await center.page.getByRole("link", { name: "자료 올리기", exact: true }).click();
        const upload = formOf(center.page, "로드맵 올리기");
        await upload.getByLabel("제목", { exact: true }).fill("합성 선배의 로드맵");
        const send = async (...rows) => {
          await upload.getByLabel("표 파일", { exact: true }).setInputFiles(table("학년,학기,구분,과목·활동,과목코드,이름", ...rows));
          await upload.getByRole("button", { name: "학생에게 보일 모습 보기", exact: true }).click();
        };
        await send("2,1,전공필수,모바일&스마트시스템,V021003,", "2,1,전공선택,합성 없는 과목,,");
        const told = await center.page.getByTestId("file-problems").innerText();
        await send("2,1,전공필수,모바일&스마트시스템,V021003,합성 이름", "2,2,비교과,합성 발표 모임,,합성 이름");
        await center.page.getByText("읽지 않은 열: 이름. 이 열의 내용은 저장하지 않습니다.", { exact: true }).waitFor();
        await center.page.getByRole("checkbox", { name: /본인의 동의를 받았습니다/ }).check();
        await button(center.page, "학생에게 공개하기").click();
        await center.page.getByText(/^‘합성 선배의 로드맵’을 공개했습니다\./).waitFor();

        await student.page.goto(`${base}/explore?q=${encodeURIComponent("합성 선배")}`);
        await student.page.getByRole("link", { name: "합성 선배의 로드맵 보기", exact: true }).click();
        await button(student.page, "내 계획안으로 가져오기").click();
        await student.page.getByTestId("brought").waitFor();
        const taken = await api(student.ctx, "GET", "/api/roadmaps");
        const [row] = (await api(center.ctx, "GET", "/api/operations/materials")).roadmaps;
        expect(told.includes("3번째 줄") && plan(taken[0]).join() === "V021003@2027-1" && row.imports === 1 && !JSON.stringify(row).includes("합성 이름"), "올린 로드맵이 학생에게 이어지지 않았습니다.", { told, taken: taken.map(plan), row });

        const list = formOf(center.page, "과목 목록 올리기");
        await list.getByRole("combobox", { name: "학기", exact: true }).selectOption("2027-2");
        await list.getByLabel("확인한 주소 (선택)", { exact: true }).fill("https://example.invalid/list");
        await list.getByLabel("표 파일", { exact: true }).setInputFiles(table("과목코드,분반,과목명,학점,이수구분,트랙", "E2E9001,A,합성 운영 과목,2,일반교양,", "E2E9001,B,합성 운영 과목,2,일반교양,"));
        await list.getByRole("button", { name: "무엇이 바뀌는지 보기", exact: true }).click();
        await center.page.getByTestId("catalog-changes").getByText("파일에 과목 1개, 분반 2개가 있습니다. 아직 넣지 않았습니다.", { exact: true }).waitFor();
        const before = (await api(student.ctx, "GET", "/api/offerings?term=2027-2")).length;
        await button(center.page, "이 목록 넣기").click();
        await center.page.getByText("2027년 2학기 과목 목록을 넣었습니다. 과목 1개, 분반 2개가 있습니다.", { exact: true }).waitFor();
        const after = await api(student.ctx, "GET", "/api/offerings?term=2027-2");
        const now = await download(center.page, "2027년 2학기 목록 받기");
        await shot(center.page, "w2-materials");
        expect(before === 0 && after.length === 2 && after.every(({ status }) => status === "confirmed") && now.lines.length === 3 && now.lines[1].startsWith("E2E9001,A,합성 운영 과목,2,일반교양"), "넣은 목록이 학생과 내려받은 표에 그대로 나오지 않습니다.", { before, after, lines: now.lines });
        return { told: told.split("\n").filter(Boolean)[1], plan: plan(taken[0]), sections: after.length };
      });
      await student.ctx.close();
      await center.ctx.close();
    });

  const readyStudents = () =>
    group("W2 기록이 든 시연용 학생", async () => {
      const { ctx, page } = await persona("P14");
      await step(page, "W2-DEMO-STUDENTS", "시연 주소에서 학생을 누르면 이력과 로드맵이 채워져 있고, 문제를 고쳐 저장하고 트랙을 바꿔도 다른 시연과 학생 목록은 그대로다", async () => {
        await page.goto(`${base}/?demo=1`);
        await shot(page, "w2-demo-start");
        await page.getByRole("button", { name: /^2학년, 계획을 고쳐야 하는 학생/ }).click();
        await page.getByTestId("student-profile").waitFor();
        await menu(page, "로드맵");
        const issues = page.getByTestId("issues");
        await issues.waitFor();
        const found = await issues.locator("[data-code]").count();
        await shot(page, "w2-demo-roadmap");
        await issues.getByRole("button", { name: "2027년 2학기에 빅데이터기초 넣기 적용", exact: true }).click();
        await issues.getByRole("button", { name: /^2028년 1학기로 미루기 적용$/ }).click();
        await page.getByTestId("no-issues").waitFor();
        await save(page);
        const mine = (await api(ctx, "GET", "/api/students/me")).studentId;
        await page.goto(`${base}/tracks?combo=V024-V021&combo=V024-V022`);
        await button(page, "내 트랙으로 쓰기").first().click();
        await page.getByRole("button", { name: /^이 조합으로 (정하기|바꾸기)$/ }).click();
        await page.getByText(/^앱에서 쓰는 트랙을 .* 조합으로 바꿨습니다/).waitFor();
        const other = await browser.newContext();
        const { student } = await api(other, "POST", "/api/demo/sessions", { studentId: "SYN-HSU-Y2" }, 201);
        const theirs = (await api(other, "GET", "/api/roadmaps"))[0];
        const list = await api(other, "GET", "/api/demo/students");
        const [changed, kept] = [(await api(ctx, "GET", "/api/students/me")).trackIds, (await api(ctx, "GET", "/api/roadmaps"))[0]];
        await other.close();
        expect(found === 2 && plan(kept).includes("V022006@2027-2") && plan(kept).includes("V020012@2028-1"), "두 문제를 고친 계획이 저장되지 않았습니다.", { found, plan: plan(kept) });
        expect(!same(changed, student.trackIds) && !plan(theirs).includes("V022006@2027-2") && student.studentId !== mine, "한 시연에서 바꾼 것이 다른 시연에 보입니다.", { changed, theirs: student.trackIds });
        expect(!list.some(({ studentId }) => studentId === mine), "시연마다 만든 학생이 고르는 목록에 나옵니다.");
        return { found, changed, plan: plan(kept).length };
      });
      await ctx.close();
    });

  await Promise.all([operations(), readyStudents(), directInput(), historyFile(), unknownScope(), exception(), narrow(), ...(week2Api ? [realCandidate(), protection(), ownCourses(), planFixes(), manyPlans()] : []), ...(aiAppliedRules ? [approvedWaiver()] : [])]);
  if (!aiAppliedRules) {
    skip("W2-P3-AI-WAIVER", AI_WAIVER, NO_AI_RULES);
    skip("W2-SEC-SELF-APPROVAL", SELF_APPROVAL, NO_AI_RULES);
  }
  if (wongwangEngine) {
    await restartWithEngine("wongwang");
    // 기본 시연 학생 중 목표가 없는 SYN-STU-01은 트랙을 몰라 전공 후보가 나오지 않는다. 트랙이 확인된 목표 없는 학생으로 본다.
    await engineReady("W2-INT01-REAL-ENGINE", REAL_ENGINE, "원광 엔진(trackfit_courses)", (page) => startEmptyRoadmap(page, "SYN-STU-E2E-15"));
    await realRequired();
  } else {
    skip("W2-INT01-REAL-ENGINE", REAL_ENGINE, NO_ENGINE);
    skip("W2-INT02-REAL-ENGINE", REAL_REQUIRED, NO_ENGINE);
    skip("W2-REVIEW", REVIEW, NO_ENGINE);
  }
  if (week2Api) {
    await restartWithEngine("stand_in");
    await engineReady("W2-INT01-ENGINE-READY", "목표 없는 학생의 직접 입력 → 엔진이 준 전공·교양과 비교과 선택 → 취소 0회 → 승인한 것만 2027-1에 한 번 저장·복원 (대역 엔진, 원광 엔진 아님)", "대역(stand_in)", (page) => startAs(page, "SYN-STU-01"));
    await restartWithEngine("fail");
    await engineFailure();
  } else {
    for (const [id, title] of Object.entries(REAL)) skip(id, title, NO_API);
    skip("W2-INT01-ENGINE-READY", "엔진이 준 전공·교양 후보와 비교과의 승인·복원(대역 엔진)", NO_API);
    skip("W2-SEC-STORED-TEXT", "저장한 이력의 HTML·링크를 글자로만 표시", NO_API);
    skip("W2-SEC-OWNER-ISOLATION", "다른 소유자에게 이력·계획이 보이지 않음", NO_API);
    skip("W2-P3-AI-FAILURE", "과목 추천 엔진이 실패해도 규칙 추천 표시", NO_API);
    skip("W2-INT04-PDF-AGAIN", PDF_AGAIN, NO_API);
  }
}
