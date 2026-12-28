/**
 * 2주차 세 페르소나 E2E (W2-GH-04): 직접 입력(W2-INT-01) · 이력 파일(W2-INT-02) · 예외 확인(W2-INT-03).
 *
 * 화면은 실제 서버·DB에 붙어 있고 응답을 꾸며 내지 않는다(저장 응답을 늦추기만 한다). 추천 후보는 우영 합성 표본이다.
 * 지금 서버에 없는 기능은 통과로 적지 않고 skipped와 이유를 남긴다. 이력·비교과 저장은 --prototype-week2일 때만 끝까지 확인하며,
 * 그 결과는 제안 계약의 시연이지 재겸 서버의 완료 근거가 아니다.
 * 페르소나마다 브라우저 컨텍스트(소유자)가 달라 서로 영향을 주지 않으므로 동시에 실행한다.
 */
import fs from "node:fs";
import path from "node:path";

/** 비교과 표본의 모집 기간(2026-12-24~2027-01-04) 안으로 화면 시계를 고정한다. */
const BROWSER_CLOCK = "2026-12-26T12:00:00+09:00";
const EXCEPTION_STUDENT = "SYN-STU-E2E-EX";
const CSV = "fixtures/week-02/gihoon-history.csv";
const pick = {
  major: "자료구조 기초 (표본) 선택",
  general: "발표와 글쓰기 (표본) 선택",
  program: "발표 실습 워크숍 탐색 후보 선택",
};

export async function week2Scenarios({ browser, base, prototype, repoRoot, outDir, step, skip, group, expect, api, startAs, switchTo, save, addCourse, versionIs, watch }) {
  /** 새 브라우저 컨텍스트 하나 = 새 소유자. writes는 자료를 바꾸는 요청만 센다(점검 계산·학생 선택 제외). */
  async function persona(label, options = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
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
  const menu = (page, name) => page.getByRole("navigation", { name: "주요 메뉴" }).getByRole("link", { name, exact: true }).click();
  const plan = (roadmap) => roadmap.items.map((item) => `${item.courseId}@${item.term}`).sort();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const row = (page, key) => page.getByTestId("approval-items").locator(`[data-key="${key}"]`);
  const approve = (page) => page.getByRole("button", { name: /^승인하고 \d+개 저장$/ });

  /** 추천에서 후보를 고르고 미리보기를 확인해 승인 화면을 연다. 이미 고른 후보는 넘기지 않는다(누르면 풀린다). */
  async function openApproval(page, ...candidates) {
    for (const name of candidates) await button(page, name).click();
    await button(page, "선택 항목 미리보기").click();
    await button(page, "미리보기 확인").click();
    await page.getByTestId("approval-items").waitFor();
  }
  async function chooseCsv(page, buffer, name = "history.csv") {
    await page.getByLabel("이력 CSV 파일", { exact: true }).setInputFiles({ name, mimeType: "text/csv", buffer });
  }
  const sampleCsv = () => fs.readFileSync(path.join(repoRoot, CSV));

  // ---------------------------------------------------------------- 1. 목표 없는 학생의 직접 입력
  const directInput = () =>
    group("W2 직접 입력", async () => {
      const { ctx, page, writes, roadmap } = await persona("P1");
      await step(page, "W2-P1-START-EMPTY", "목표·비교과·이력이 모두 비어 있어도 추천까지 바로 간다", async () => {
        await startAs(page, "SYN-STU-01");
        await menu(page, "내 이력");
        await page.getByText("저장할 변경이 없습니다.", { exact: true }).waitFor();
        await page.getByRole("link", { name: prototype ? "저장한 이력으로 추천 보기" : "이력 없이 추천 보기" }).click();
        await button(page, pick.major).waitFor();
        expect(writes.length === 0, "보기만 했는데 저장 요청이 나갔습니다.", writes);
        return { studentId: "SYN-STU-01", goal: null, writes: 0 };
      });
      await step(page, "W2-P1-DIRECT-INPUT", "과목·동아리·자격증·포트폴리오·관심 분야 입력, 잘못된 칸 안내, 확인 전 저장 0회", async () => {
        await menu(page, "내 이력");
        await page.getByLabel("관심 분야 (쉼표로 구분)").fill("데이터 분석, 발표");
        const course = page.getByRole("form", { name: "과목 이력 추가" });
        await course.getByLabel("학기", { exact: true }).fill("2026-1");
        await course.getByLabel("과목코드", { exact: true }).fill("SYN-HIST-301");
        await course.getByLabel("과목명", { exact: true }).fill("합성 직접 입력 과목");
        await course.getByLabel("학점", { exact: true }).fill("세 학점");
        await course.getByLabel("이수구분", { exact: true }).selectOption({ label: "교양필수" });
        await course.getByRole("button", { name: "과목 이력에 추가" }).click();
        await course.getByText("표시된 칸을 고쳐 주세요.").waitFor();
        await course.getByLabel("학점", { exact: true }).fill("3");
        await course.getByRole("button", { name: "과목 이력에 추가" }).click();
        await page.getByTestId("history-courses").getByText("합성 직접 입력 과목 (SYN-HIST-301)").waitFor();

        const activity = page.getByRole("form", { name: "활동 이력 추가" });
        const add = async (type, title, more = async () => {}) => {
          await activity.getByLabel("종류", { exact: true }).selectOption({ label: type });
          await activity.getByLabel("이름", { exact: true }).fill(title);
          await more();
          await activity.getByRole("button", { name: "활동 이력에 추가" }).click();
          await page.getByTestId("history-activities").getByText(title).waitFor();
        };
        await add("동아리", "합성 발표 동아리", async () => {
          await activity.getByLabel("관련 역량 (선택)").selectOption({ label: "발표" });
          await activity.getByLabel("역량 수준").selectOption("needs-practice");
        });
        await add("자격증", "합성 자격증");
        await add("포트폴리오", "합성 포트폴리오", () => activity.getByLabel("링크 (선택)").fill("https://example.com/portfolio"));
        expect(writes.length === 0, "확인 전에 저장 요청이 나갔습니다.", writes);
        const drafts = await page.getByText("새 이력 · 저장 전", { exact: true }).count();
        expect(drafts === 4, `편집본의 새 이력이 ${drafts}개입니다(기대 4).`);
        return { courses: 1, activities: 3, writes: 0 };
      });

      if (prototype) {
        await step(page, "W2-P1-INPUT-SAVE-RESTORE", "[시제품] 확인하고 저장(이중 클릭) 1회 → 새로고침 뒤 복원 → 고른 역량이 추천 근거로 쓰임", async () => {
          await button(page, "변경 확인").click();
          await shot(page, "w2-p1-history-confirm");
          await button(page, "확인하고 저장").evaluate((b) => (b.click(), b.click()));
          await page.locator('[data-testid="history"][data-version="1"]').waitFor();
          await page.reload();
          await page.locator('[data-testid="history"][data-version="1"]').waitFor();
          await page.getByTestId("history-activities").getByText("합성 자격증").waitFor();
          const history = await api(ctx, "GET", "/api/history");
          expect(history.courses.length === 1 && history.activities.length === 3 && same(history.interests, ["데이터 분석", "발표"]), "저장된 이력이 다릅니다.", history);
          expect(same(writes, ["PATCH /api/history"]), "저장 요청이 1회가 아닙니다.", writes);
          await page.getByRole("link", { name: "저장한 이력으로 추천 보기" }).click();
          await page.getByText("이력 기반 추정 · 발표").waitFor();
          return { historyVersion: 1, patches: 1 };
        });
      } else {
        await step(page, "W2-P1-NOT-SAVED-NOTICE", "이력 저장이 없는 서버: 저장 단추 대신 안내하고, 벗어나기 전에 묻는다", async () => {
          await api(ctx, "GET", "/api/history", undefined, 404);
          await page.getByTestId("history-unsupported").waitFor();
          expect((await button(page, "변경 확인").count()) === 0, "저장할 수 없는데 저장 단추가 있습니다.");
          await menu(page, "추천");
          await button(page, "여기 남기").waitFor();
          await shot(page, "w2-p1-leave-dialog");
          await button(page, "여기 남기").click();
          await page.getByTestId("history-courses").getByText("합성 직접 입력 과목 (SYN-HIST-301)").waitFor();
          await menu(page, "추천");
          await button(page, "변경을 버리고 이동").click();
          await button(page, pick.major).waitFor();
          expect(writes.length === 0, "저장할 수 없는 서버에 저장 요청이 나갔습니다.", writes);
          return { historyApi: 404, writes: 0 };
        });
        skip("W2-P1-INPUT-SAVE-RESTORE", "직접 입력한 이력 저장·복원", "서버에 이력 저장 API가 없음(W2-JG-02)");
      }

      await step(page, "W2-P1-APPROVE-CANCEL", "전공·교양·비교과를 골라 변경 전후·이유·조건을 보고 취소 → 저장 0회", async () => {
        await menu(page, "로드맵");
        await versionIs(page, 1);
        for (const id of ["SYN-COURSE-01", "SYN-COURSE-02"]) await page.getByRole("button", { name: new RegExp(`${id}.*2027-1 삭제$`) }).click();
        await save(page); // 표본 후보와 같은 기본 계획을 비워 둔다
        await versionIs(page, 2);
        await menu(page, "추천");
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
        if (!prototype) {
          const program = await row(page, "program:SYN-SPEECH-LAB").innerText();
          expect(program.includes("아직 비교과 계획을 저장하지 못합니다"), "비교과를 저장할 수 없다는 안내가 없습니다.", program);
        }
        await approve(page).evaluate((b) => (b.click(), b.click()));
        await page.getByTestId("approval-done").waitFor();
        const saved = await roadmap();
        expect(saved.version === 3 && same(plan(saved), ["SYN-COURSE-01@2027-1", "SYN-COURSE-02@2027-1"]), "저장된 계획이 승인한 항목과 다릅니다.", saved);
        expect(writes.length === before + 1, "승인 저장 요청이 1회가 아닙니다.", writes);
        return { button: label, version: 3, items: plan(saved), patches: 1 };
      });
      if (prototype) {
        await step(page, "W2-P1-PROGRAM-SAVED", "[시제품] 승인한 비교과도 같은 저장에 들어가 로드맵 화면에 보인다", async () => {
          const { activities } = await roadmap();
          expect(activities.length === 1 && activities[0].title === "발표 실습 워크숍" && activities[0].term === "2027-1", "비교과 계획이 다릅니다.", activities);
          await menu(page, "로드맵");
          await page.getByTestId("roadmap-activities").getByText("발표 실습 워크숍").waitFor();
          return { activities: activities.map((a) => `${a.kind}:${a.title}@${a.term}`) };
        });
      } else {
        skip("W2-P1-PROGRAM-SAVED", "승인한 비교과를 2027-1 계획에 저장", "서버 로드맵이 과목만 저장함(W2-JG-01·03)");
      }
      await step(page, "W2-P1-RELOAD-RESTORE", "2027-1 보기로 새로고침해도 저장한 계획이 그대로이고 개설은 미확인", async () => {
        await page.goto(`${base}/roadmap?term=2027-1`);
        await page.reload();
        await versionIs(page, 3);
        const rows = page.getByTestId("roadmap-items").locator("tbody tr");
        const offering = await rows.locator("[data-offering]").evaluateAll((spans) => spans.map((s) => `${s.dataset.offering}|${s.textContent}`));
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
        return { versions: [4, 5, 6], items: plan(saved) };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 2. 이력 파일 가져오기
  const historyFile = () =>
    group("W2 이력 파일", async () => {
      const { ctx, page, writes, roadmap } = await persona("P2");
      const stored = async () => ({ roadmap: await roadmap(), history: prototype ? await api(ctx, "GET", "/api/history") : await api(ctx, "GET", "/api/history", undefined, 404) });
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
        await chooseCsv(page, sampleCsv());
        await button(page, "4번째 줄 고치기").click();
        const rows = page.getByTestId("csv-rows");
        await rows.getByLabel("학점", { exact: true }).fill("3");
        await button(page, "고친 값으로 확인").click();
        await button(page, "고른 4행을 편집본에 넣기").click();
        const drafts = page.getByTestId("history-courses").locator('tr[data-state="new"]');
        await drafts.nth(3).waitFor();
        expect((await drafts.count()) === 4 && writes.length === 0, "편집본이나 저장 횟수가 다릅니다.", { rows: await drafts.count(), writes });
        return { draftRows: 4, writes: 0 };
      });
      if (prototype) {
        await step(page, "W2-P2-CSV-SAVE-RESTORE", "[시제품] 승인하면 한 번에 저장·복원되고, 같은 파일은 중복으로 알아본다", async () => {
          await button(page, "변경 확인").click();
          await button(page, "확인하고 저장").click();
          await page.locator('[data-testid="history"][data-version="1"]').waitFor();
          await page.reload();
          await page.getByTestId("history-courses").getByText("합성 전공 실습, 2분반 (SYN-HIST-202)").waitFor();
          expect(same(writes, ["PATCH /api/history"]), "저장 요청이 1회가 아닙니다.", writes);
          await chooseCsv(page, sampleCsv());
          const summary = (await page.getByTestId("csv-summary").innerText()).trim();
          expect(summary.startsWith("전체 4행 · 가져올 수 있음 0행 · 고쳐야 함 1행 · 가져올 것 없음 3행"), "중복 확인이 다릅니다.", summary);
          await button(page, "가져오기 취소").click();
          return { historyVersion: 1, patches: 1, sameFileAgain: summary };
        });
      } else {
        skip("W2-P2-CSV-SAVE-RESTORE", "승인한 CSV 행의 저장·복원·중복 확인", "서버에 이력 저장 API가 없음(W2-JG-02)");
      }
      skip("W2-P2-GRADUATION-REMAINING", "이력 반영 뒤 필수 미이수와 남은 학점 표시", "졸업 요건 API가 없음(W2-SH-02·W2-JG-01 연결 전)");
      await step(page, "W2-P2-PAST-OFFERING", "2026-2 개설 과목을 골라 2027-1에 저장해도 개설 확정으로 표시하지 않는다", async () => {
        await menu(page, "추천");
        if (!prototype) await button(page, "변경을 버리고 이동").click(); // 저장할 수 없는 편집본
        const patches = writes.length;
        await openApproval(page, pick.general);
        const text = await row(page, "general:demo-general").innerText();
        expect(text.includes("2027-1 개설 미확인 (2026-2 개설 참고)"), "과거 개설 참고 표시가 없습니다.", text);
        if (prototype) expect(text.includes("내 이력에 있는 과목입니다(2026-1 이수)"), "이미 들은 과목 안내가 없습니다.", text);
        await approve(page).click();
        await page.getByTestId("approval-done").waitFor();
        await page.getByRole("link", { name: "로드맵에서 점검 결과 보기" }).click();
        await versionIs(page, 2);
        const offering = await page.locator('[data-course-id="SYN-COURSE-02"] [data-offering]').innerText();
        expect(offering === "2027-1 개설 미확인" && (await page.locator('[data-offering="confirmed"]').count()) === 0, "개설 확정으로 보입니다.", offering);
        expect(writes.length === patches + 1, "승인 저장 요청이 1회가 아닙니다.", writes);
        return { courseId: "SYN-COURSE-02", term: "2027-1", offering, version: 2 };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 3. 확인할 수 없는 예외 학생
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
      const showsOther = async () => {
        await page.getByText(/학생 SYN-STU-02 · 현재 목표/).waitFor();
        const left = {
          approval: await page.getByTestId("approval").count(),
          done: await page.getByTestId("approval-done").count(),
          selected: await page.locator('.recommendation [aria-pressed="true"]').count(),
          previousId: await page.getByText(EXCEPTION_STUDENT).count(),
        };
        expect(Object.values(left).every((n) => n === 0), "전환 뒤에도 이전 학생의 선택이나 승인 화면이 남았습니다.", left);
      };

      await step(page, "W2-P3-NEEDS-REVIEW", "학번·대학·트랙을 모르는 학생: 규칙을 추측하지 않고 이유·출처와 함께 확인 필요로 표시", async () => {
        await startAs(page, EXCEPTION_STUDENT);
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
        await shot(page, "w2-p3-needs-review");
        return { studentId: EXCEPTION_STUDENT, issues: codes.length, reason, assessmentStatus: checks.assessmentStatus, graduationDecision: checks.graduationDecision };
      });
      skip("W2-P3-EXCEPTION-DETAIL", "편입·대체인정의 이유와 출처 표시", "서버 학생 자료에 편입·대체인정 칸이 없음(W2-SH-02·W2-JG-01 연결 전)");
      skip("W2-P3-AI-FAILURE", "AI가 실패해도 규칙 추천 표시", "AI 추천 API가 없음(W2-WG-04). 추천 불러오기 실패 화면은 단위 테스트로만 확인");
      await step(page, "W2-P3-CANCEL-NO-WRITE", "승인 화면을 취소하면 저장 0회", async () => {
        await menu(page, "추천");
        const before = writes.length;
        await openApproval(page, pick.major, pick.general);
        await button(page, "승인 취소").click();
        const saved = await roadmap();
        expect(saved.version === 1 && saved.items.length === 0 && writes.length === before, "취소했는데 저장됐습니다.", { saved, writes });
        return { version: 1, writes: 0 };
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
        await openApproval(page, pick.major, pick.general);
        let release;
        const gate = new Promise((resolve) => (release = resolve));
        let reached;
        const held = new Promise((resolve) => (reached = resolve));
        await page.route("**/api/roadmaps/*", async (route) => {
          if (route.request().method() !== "PATCH") return route.continue();
          const response = await route.fetch(); // 서버는 실제로 저장한다. 화면에 늦게 전달만 한다.
          reached();
          await gate;
          await route.fulfill({ response }).catch(() => {}); // 화면이 이미 요청을 취소했을 수 있다
        });
        await approve(page).click();
        await held;
        await switchInOther("SYN-STU-02");
        await showsOther();
        release();
        await page.waitForTimeout(500);
        await showsOther();
        await page.unroute("**/api/roadmaps/*");
        const theirs = await roadmap();
        expect(theirs.studentId === "SYN-STU-02" && theirs.version === 1, "새 학생의 로드맵이 바뀌었습니다.", theirs);
        await asException();
        const mine = await roadmap();
        expect(mine.version === 2 && mine.items.length === 2, "승인한 학생의 저장 결과가 다릅니다.", mine);
        return { otherStudentVersion: 1, approvedStudentVersion: 2 };
      });
      await step(page, "W2-P3-409-REAPPROVE", "승인 직전 다른 탭이 저장 → 409로 저장하지 않고, 최신본과 다시 비교해 다시 승인", async () => {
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
        await page.getByTestId("approval-diff").getByText("변경 전 (version 3)").waitFor();
        expect((await roadmap()).version === 3, "다시 비교만 했는데 저장됐습니다.");
        await approve(page).click();
        await page.getByTestId("approval-done").waitFor();
        const saved = await roadmap();
        expect(saved.version === 4 && same(plan(saved), ["SYN-COURSE-01@2027-1", "SYN-COURSE-01@2027-2", "SYN-COURSE-02@2027-1", "SYN-COURSE-03@2027-1"]), "다시 승인한 계획이 다릅니다.", saved);
        return { conflictVersion: 3, savedVersion: 4, items: plan(saved) };
      });
      await ctx.close();
    });

  // ---------------------------------------------------------------- 좁은 화면 (실제 기기 아님)
  const narrow = () =>
    group("W2 좁은 화면", async () => {
      const { ctx, page } = await persona("P-360", { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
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
        await openApproval(page, pick.major, pick.general, pick.program);
        await measure("approval");
        await page.goto(`${base}/roadmap`);
        await page.getByRole("button", { name: /SYN-COURSE-03.*2027-1 수정$/ }).click();
        await measure("roadmap");
        const over = Object.entries(widths).filter(([, v]) => v.scroll > v.width);
        expect(over.length === 0, "360px에서 가로로 넘치는 화면이 있습니다.", widths);
        return widths;
      });
      await ctx.close();
    });

  await Promise.all([directInput(), historyFile(), exception(), narrow()]);
}
