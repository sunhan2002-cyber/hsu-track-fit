#!/usr/bin/env node
/**
 * 트랙 fit 실제 서버·DB·화면 E2E (GH-R3-03, W2-GH-04. 김선한 감사 러너 tools/audit/gh_browser_runner.py·jg_gh_flow.mjs를 참고해 다시 작성).
 *
 * 하는 일: 새 임시 DB로 재겸 서버(create_app, 가짜 모델·고정 시계)를 띄우고, 이 저장소의 frontend/dist를 같은 서버가 제공하게 한 뒤
 * 시스템 Chrome으로 실제 화면을 조작한다. 응답을 꾸며 내지 않는다(네트워크 실패 1회 주입과 실제 응답 지연만 쓴다).
 * 실제 OpenAI는 부르지 않는다. 실제 모델·HTTPS 확인은 이 러너와 따로 한다(유료 자동 반복 금지).
 * 추천 엔진이 답할 때와 실패할 때는 서버의 엔진 자리에 대역(fixture_app.py)을 넣고 서버를 다시 띄워 확인한다. 원광 엔진이 아니다.
 *
 *   node e2e/run.mjs --server-root <서버 저장소> [--python <python>] [--chrome <chrome 경로>] [--out <폴더>]
 *                    [--skip-build] [--headed] [--keep-data] [--only ID,ID] [--clock 2026-12-17T09:00:00+09:00]
 *                    [--flow week1|week2]         (기본은 둘 다. week1 = 세션·로드맵·PDF·퀴즈·격리, week2 = 세 페르소나 week2.mjs)
 *                    [--prototype-scope-marker]   (GH-R3-01 제안 계약 시연용. 재겸 서버 구현이 아니며 기본 꺼짐)
 *
 * 옵션 대신 환경 변수 TRACKFIT_E2E_SERVER_ROOT / _PYTHON / _CHROME / _OUT 도 받는다.
 * 하나라도 실패하면 종료 코드 1, 준비 단계(빌드·서버 시작) 실패는 2. 결과는 <out>/results.json·server.log·*.png.
 * 서버에 2주차 API(재겸 week2-v1)가 있는지는 /api/health의 migration 목록으로 판단한다.
 * 서버에 없는 기능의 검사는 통과로 세지 않고 skipped와 이유를 남긴다.
 * 쿠키·세션 토큰은 기록하지 않는다. 끝나면 서버 프로세스 트리와 브라우저를 닫고 임시 DB를 지운다(--keep-data 제외).
 */
import { execFileSync, execSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { accountScenarios } from "./accounts.mjs";
import { fileImportScenarios } from "./fileImport.mjs";
import { week2Scenarios } from "./week2.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(here, "..");
const repoRoot = path.resolve(frontendDir, "..");
const isWindows = process.platform === "win32";

const { values: args } = parseArgs({
  options: {
    "server-root": { type: "string" },
    python: { type: "string" },
    chrome: { type: "string" },
    out: { type: "string" },
    clock: { type: "string" },
    only: { type: "string" },
    flow: { type: "string" },
    "skip-build": { type: "boolean", default: false },
    headed: { type: "boolean", default: false },
    "keep-data": { type: "boolean", default: false },
    "prototype-scope-marker": { type: "boolean", default: false },
  },
});
const flows = args.flow ? [args.flow] : ["week1", "week2"];
if (!flows.every((flow) => ["week1", "week2"].includes(flow))) throw new Error("--flow는 week1 또는 week2입니다.");

const env = process.env;
const serverRoot = path.resolve(
  args["server-root"] ?? env.TRACKFIT_E2E_SERVER_ROOT ?? (fs.existsSync(path.join(repoRoot, "server", "app.py")) ? repoRoot : ""),
);
const python = args.python ?? env.TRACKFIT_E2E_PYTHON ?? (isWindows ? "python" : "python3");
const chromePath = args.chrome ?? env.TRACKFIT_E2E_CHROME ?? null;
const clock = args.clock ?? env.TRACKFIT_E2E_CLOCK ?? "2026-12-17T09:00:00+09:00";
const only = args.only ? new Set(args.only.split(",").map((s) => s.trim())) : null;
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
const outDir = path.resolve(args.out ?? env.TRACKFIT_E2E_OUT ?? path.join(here, "out", stamp));
const pdfDir = [path.join(repoRoot, "fixtures/week-01/pdf"), path.join(serverRoot, "fixtures/week-01/pdf")].find((d) =>
  fs.existsSync(path.join(d, "structures.pdf")),
);

/** 공개 저장소에 올릴 수 있게 로컬 절대 경로(사용자 폴더·임시 폴더)를 표시어로 바꾼다. */
function redact(text) {
  const pairs = [
    [serverRoot, "<server-root>"],
    [repoRoot, "<repo>"],
    [os.tmpdir(), "<tmp>"],
    [os.homedir(), "<home>"],
  ].filter(([from]) => from);
  for (const [from, to] of pairs) {
    for (const variant of [from, from.replace(/\\/g, "/"), from.replace(/\\/g, "\\\\")]) text = text.split(variant).join(to);
  }
  return text;
}

const kst = (date = new Date()) => date.toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }) + " KST";
const log = (...parts) => console.log(`[e2e ${new Date().toISOString().slice(11, 19)}]`, ...parts);

function git(cwd, ...cmd) {
  try {
    return execFileSync("git", ["-C", cwd, ...cmd], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}
function repoState(dir) {
  const sha = git(dir, "rev-parse", "HEAD");
  const dirty = git(dir, "status", "--porcelain");
  return { path: dir, sha, dirtyFiles: dirty === null ? null : dirty.split("\n").filter(Boolean).length };
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// ---------------------------------------------------------------- 결과 기록
const results = [];
let failed = 0;
class StepFailure extends Error {}

/** 검사 하나. soft면 실패해도 같은 묶음의 다음 검사를 계속한다. */
async function step(page, id, title, fn, { soft = false } = {}) {
  if (only && !only.has(id)) return;
  const started = Date.now();
  try {
    const detail = (await fn()) ?? null;
    results.push({ id, title, status: "pass", ms: Date.now() - started, detail });
    log("PASS", id);
  } catch (error) {
    failed += 1;
    const shot = path.join(outDir, `fail-${id}.png`);
    await page?.screenshot({ path: shot, fullPage: true }).catch(() => {});
    results.push({
      id,
      title,
      status: "fail",
      ms: Date.now() - started,
      error: String(error?.message ?? error).slice(0, 1500),
      detail: error?.detail ?? null,
      screenshot: path.basename(shot),
    });
    log("FAIL", id, String(error?.message ?? error).split("\n")[0]);
    if (!soft) throw new StepFailure(id);
  }
}
/** 서버에 기능이 없어 실행할 수 없는 검사. 통과로 세지 않는다. */
function skip(id, title, reason) {
  if (only && !only.has(id)) return;
  results.push({ id, title, status: "skipped", reason });
  log("SKIP", id, reason);
}
/** 검사 묶음. 필수 검사가 실패하면 묶음의 나머지는 건너뛰고(기록) 다음 묶음으로 간다. */
async function group(name, fn) {
  try {
    await fn();
  } catch (error) {
    results.push({ id: `${name}:aborted`, title: `${name} 묶음 중단`, status: "aborted", error: String(error?.message ?? error).slice(0, 500) });
    if (!(error instanceof StepFailure)) failed += 1;
    log("ABORT", name, String(error?.message ?? error).split("\n")[0]);
  }
}
function expect(condition, message, detail) {
  if (!condition) {
    const error = new Error(message);
    error.detail = detail;
    throw error;
  }
}

// ---------------------------------------------------------------- 서버
let server = null;
let serverLog = null;
let base = "";
let port = 0;
let dataDir = "";
let engine = ""; // 과목 추천 엔진 자리에 넣을 것: "wongwang" 또는 대역 "fail"·"stand_in"(fixture_app.py). 비면 서버 그대로(연결 없음)
const serverEnv = () => ({
  ...env,
  PYTHONPATH: [serverRoot, env.PYTHONPATH].filter(Boolean).join(path.delimiter),
  PYTHONUTF8: "1",
  TRACKFIT_DATA_DIR: dataDir,
  TRACKFIT_FRONTEND_DIST: path.join(frontendDir, "dist"),
  TRACKFIT_COOKIE_SECURE: "false",
  TRACKFIT_COMMIT_SHA: git(serverRoot, "rev-parse", "HEAD") ?? "unknown", // 화면과 다른 폴더의 서버일 수 있다
  TRACKFIT_E2E_CLOCK: clock,
  TRACKFIT_OPERATORS: "e2e-operator",
  // 실행한 사람의 진짜 키가 서버로 넘어가지 않게 표시 문자열로 덮는다(fixture_app도 같은 값을 쓴다).
  OPENAI_API_KEY: "e2e-placeholder-not-a-key",
  TRACKFIT_E2E_PROTOTYPE_SCOPE_MARKER: args["prototype-scope-marker"] ? "1" : "",
  TRACKFIT_E2E_ENGINE: engine,
});

async function startServer() {
  server = spawn(python, ["-m", "uvicorn", "fixture_app:app", "--app-dir", here, "--host", "127.0.0.1", "--port", String(port), "--log-level", "info"], {
    cwd: serverRoot,
    env: serverEnv(),
    stdio: ["ignore", "pipe", "pipe"],
    detached: !isWindows,
  });
  server.stdout.pipe(serverLog, { end: false });
  server.stderr.pipe(serverLog, { end: false });
  // 될 때까지 접속해 보지 않고, uvicorn이 준비됐다고 적기를 기다린다. Windows의 Node 24.15.0은 접속할 때마다 드물게 종료하기 때문이다(libuv#5107).
  const problem = await new Promise((resolve) => {
    let said = "";
    server.stderr.on("data", function listen(chunk) {
      said += chunk;
      if (!said.includes("Uvicorn running on")) return;
      this.off("data", listen);
      resolve(null);
    });
    server.once("exit", (code) => resolve(`서버가 시작 중에 끝났습니다(exit ${code}). server.log를 보세요.`));
    setTimeout(resolve, 30000, "서버 시작 대기 시간(30초)을 넘었습니다.").unref();
  });
  if (problem) throw new Error(problem);
  const reply = await fetch(`${base}/api/health`);
  if (!reply.ok) throw new Error(`서버 상태 확인이 실패했습니다(${reply.status}). server.log를 보세요.`);
  return reply.json();
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const exited = new Promise((resolve) => server.once("exit", resolve));
  try {
    // 생성 작업용 자식 프로세스까지 함께 끝낸다.
    if (isWindows) execFileSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-server.pid, "SIGTERM");
  } catch {
    server.kill();
  }
  await Promise.race([exited, new Promise((r) => setTimeout(r, 10000).unref())]); // unref: 다 끝난 뒤 이 타이머 때문에 러너가 10초 더 떠 있지 않게
  server = null;
}

// ---------------------------------------------------------------- 화면 도우미
async function api(context, method, endpoint, data, expected = 200) {
  const reply = await context.request.fetch(base + endpoint, { method, ...(data === undefined ? {} : { data }) });
  const text = await reply.text();
  expect(reply.status() === expected, `${method} ${endpoint}: ${reply.status()} (기대 ${expected})`, text.slice(0, 300));
  return text ? JSON.parse(text) : null;
}
const versionIs = (page, n) =>
  page.waitForFunction((v) => document.querySelector('[data-testid="check-result"]')?.dataset.version === String(v), n);
async function save(page) {
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await page.getByRole("button", { name: "확인하고 저장", exact: true }).click();
}
async function addCourse(page, courseId, term) {
  const form = page.getByRole("form", { name: "과목 추가" });
  await form.getByRole("combobox", { name: "과목", exact: true }).selectOption(courseId);
  await form.getByRole("combobox", { name: "학기", exact: true }).fill(term);
  await form.getByRole("button", { name: "편집본에 추가" }).click();
}
const roadmapId = (page) => page.getByTestId("roadmap-meta").getAttribute("data-roadmap");
/** 같은 탭으로 돌아온 것처럼 focus·visibilitychange를 보내고, 그 때문에 생긴 세션 확인 응답을 기다린다. */
async function returnToTab(page) {
  const checked = page.waitForResponse((r) => r.url().endsWith("/api/demo/sessions/current"), { timeout: 10000 });
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const response = await checked;
  await page.waitForTimeout(400); // 응답 뒤 화면 갱신
  return response.status();
}
// 뒤에 있는 탭은 화면 갱신이 초당 1회로 줄어 누르기가 느리다. 사람이 쓸 때처럼 조작할 탭을 앞으로 가져온다.
// 개발용 학생은 접어 둔 목록에 있다. 주소에 학생을 적으면 펼쳐진다.
async function startAs(page, studentId) {
  await page.bringToFront();
  await page.goto(`${base}/?student=${studentId}`);
  await page.getByRole("radio", { name: new RegExp(studentId) }).check();
  await page.getByRole("button", { name: "이 학생으로 시작", exact: true }).click();
  await page.waitForSelector(`[data-testid="student-profile"][data-student-id="${studentId}"]`);
}
async function switchTo(page, studentId) {
  await page.bringToFront();
  await page.goto(`${base}/?student=${studentId}`);
  await page.getByRole("radio", { name: new RegExp(studentId) }).check();
  await page.getByRole("button", { name: "이 학생으로 전환", exact: true }).click();
  await page.waitForSelector(`[data-testid="student-profile"][data-student-id="${studentId}"]`);
}
async function pollDocument(context, filename, status) {
  for (let n = 0; n < 150; n += 1) {
    const found = (await api(context, "GET", "/api/documents")).find((d) => d.filename === filename);
    if (found?.status === status) return found;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${filename} 자료가 ${status} 상태가 되지 않았습니다.`);
}
async function upload(page, filename, courseId, fixture) {
  const form = page.getByRole("form", { name: "PDF 올리기" });
  await form.getByRole("combobox", { name: "과목", exact: true }).selectOption(courseId);
  await form
    .getByLabel("PDF 파일", { exact: true })
    .setInputFiles({ name: filename, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(pdfDir, fixture)) });
  await form.getByRole("button", { name: "올리기", exact: true }).click();
}
/** 1주차 핵심 흐름 한 바퀴: PDF 업로드 → 문항 생성(가짜 모델) → 검수·승인 → 풀이 → 채점 결과. 단계마다의 검사는 week1Scenarios가 한다. */
async function pdfRoundTrip(context, page, filename) {
  await page.goto(base + "/documents");
  await upload(page, filename, "SYN-COURSE-01", "structures.pdf");
  const { documentId } = await pollDocument(context, filename, "ready");
  await page.reload();
  await page.getByRole("button", { name: `${filename} 본문 보기·문항 만들기` }).click();
  await page.getByTestId("document-panel").getByRole("checkbox").first().check();
  await page.getByRole("button", { name: /고른 1쪽으로 문항 만들기 요청/ }).click();
  await page.getByTestId("generation-requested").waitFor();
  await page.getByRole("link", { name: "문항 검수 화면", exact: true }).click();
  await page.getByRole("button", { name: "생성 문항 목록 갱신" }).click({ timeout: 40000 });
  const quests = await api(context, "GET", `/api/documents/${documentId}/quests`);
  await page.getByRole("combobox", { name: "검수 문항", exact: true }).selectOption(quests[0].questId);
  await page.getByRole("button", { name: "문항 승인", exact: true }).click();
  await page.getByText("문항을 승인했습니다. 풀이에서 확인할 수 있습니다.").waitFor();
  await page.getByRole("button", { name: "풀이", exact: true }).click();
  await page.getByRole("radio", { name: "선지 a", exact: true }).check();
  await page.getByRole("button", { name: "답안 제출", exact: true }).click();
  await page.getByRole("link", { name: "채점 결과 보기" }).click();
  await page.getByText("정답입니다.", { exact: true }).waitFor();
  const attempts = await api(context, "GET", "/api/attempts");
  expect(attempts.length === 1 && attempts[0].documentId === documentId, "풀이 기록이 이 자료의 1건이 아닙니다.", attempts);
  return { documentId, drafts: quests.length, attemptId: attempts[0].attemptId };
}

const consoleErrors = [];
function watch(page, label) {
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(`${label}: ${m.text()}`.slice(0, 300)));
  page.on("pageerror", (e) => consoleErrors.push(`${label} pageerror: ${e.message}`.slice(0, 300)));
}

// ---------------------------------------------------------------- 1주차 통합 흐름
async function week1Scenarios(browser) {
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctxA.addInitScript(() => sessionStorage.setItem("trackfit.demo", "1"));
  const pA = await ctxA.newPage();
  pA.setDefaultTimeout(15000);
  watch(pA, "A");
  const posts = [];
  pA.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/demo/sessions") && posts.push(r.url()));
  const facts = {};

  await group("세션·로드맵", async () => {
    await step(pA, "SESSION-START-GOAL-NULL", "목표 직무 없는 가상 학생으로 실제 세션 시작", async () => {
      await startAs(pA, "SYN-STU-01");
      const me = await api(ctxA, "GET", "/api/students/me");
      expect(me.goal === null, "goal이 null이 아닙니다.", me);
      await pA.getByTestId("student-profile").getByText("미정 (목표 직무 없이 시작)").waitFor();
      return { studentId: me.studentId, goal: me.goal };
    });
    await step(pA, "SESSION-RESTORE-RELOAD", "새로고침하면 새 세션 없이 같은 학생 복원", async () => {
      await pA.reload();
      await pA.waitForSelector('[data-testid="student-profile"][data-student-id="SYN-STU-01"]');
      expect(posts.length === 1, `새 세션 POST가 ${posts.length}번입니다.`);
      return { sessionPosts: posts.length };
    });
    await step(pA, "ROADMAP-DELETE-SAVE", "필수과목 삭제 저장 → 서버 version 2, 6→3학점, 경고", async () => {
      await pA.getByRole("link", { name: "로드맵", exact: true }).click();
      await versionIs(pA, 1);
      expect((await pA.getByTestId("planned-credits").textContent()) === "6학점", "처음 학점이 6학점이 아닙니다.");
      facts.roadmapA = (await roadmapId(pA)).trim();
      await pA.getByRole("button", { name: /SYN-COURSE-01.*2027-1 삭제$/ }).click();
      await save(pA);
      await versionIs(pA, 2);
      expect((await pA.getByTestId("planned-credits").textContent()) === "3학점", "저장 뒤 3학점이 아닙니다.");
      expect((await pA.locator('[data-code="REQUIRED_COURSE_MISSING"]').count()) === 1, "필수과목 경고가 없습니다.");
      return { roadmapId: facts.roadmapA, version: 2 };
    });
    await step(pA, "TODAY-AFTER-SAVE", "저장한 계획으로 이번 주 할 일(서버 고정 시계)", async () => {
      await pA.getByRole("link", { name: "이번 주", exact: true }).click();
      await pA.getByTestId("top-action-card").waitFor();
      const top = await pA.getByTestId("top-action-card").getAttribute("data-action-id");
      const planChecks = await pA.getByTestId("next-actions").locator('[data-kind="plan_check"]').count();
      expect(top === "SYN-ACTION-01" && planChecks === 1, "할 일 순서가 기대와 다릅니다.", { top, planChecks });
      return { top, planChecks, clock };
    });
    await step(pA, "ROADMAP-409-REBASE", "다른 탭 저장 뒤 오래된 저장 409 → 덮어쓰지 않고 다시 적용해 저장", async () => {
      await pA.getByRole("link", { name: "로드맵", exact: true }).click();
      await versionIs(pA, 2);
      const other = await ctxA.newPage();
      watch(other, "A-other");
      await other.goto(base + "/roadmap");
      await other.getByRole("button", { name: /SYN-COURSE-02.*2027-1 삭제$/ }).click();
      await save(other);
      await versionIs(other, 3);
      await other.close();
      await addCourse(pA, "SYN-COURSE-03", "2027-1");
      await save(pA);
      await pA.getByTestId("version-conflict").waitFor();
      expect((await api(ctxA, "GET", `/api/roadmaps/${facts.roadmapA}`)).version === 3, "409 뒤 서버 version이 3이 아닙니다.");
      await pA.getByRole("button", { name: "서버 최신본에 내 변경 다시 적용" }).click();
      await save(pA);
      await versionIs(pA, 4);
      return { conflictAt: 2, serverVersionAfterConflict: 3, savedVersion: 4 };
    });
    await step(pA, "ROADMAP-INVALID-TERM-KEPT", "잘못된 학기는 화면이 먼저 거부하고 서버도 400 → 다른 편집본과 서버 version은 그대로 (W2-GH-02)", async () => {
      await addCourse(pA, "SYN-COURSE-04", "2027-2"); // 거부된 뒤에도 남아야 하는 편집본
      const alert = pA.getByRole("form", { name: "과목 추가" }).getByRole("alert");
      const messages = [];
      for (const [term, expected] of [["2027-3", "쓸 수 없는 학기"], ["2026-2", "2027-1부터 계획할 수 있습니다"]]) {
        await addCourse(pA, "SYN-COURSE-01", term);
        await alert.getByText(expected).waitFor();
        messages.push(await alert.innerText());
      }
      const endpoint = `/api/roadmaps/${facts.roadmapA}`;
      const current = await api(ctxA, "GET", endpoint);
      const items = [...current.items.map(({ recognitionStatus, ...item }) => item), { courseId: "SYN-COURSE-04", term: "2027-3" }];
      const { code } = await api(ctxA, "PATCH", endpoint, { expectedVersion: current.version, items }, 400);
      const drafts = await pA.getByText("새 항목 · 저장 전").count();
      expect(drafts === 1, "거부된 학기가 편집본에 들어갔거나 다른 편집본이 사라졌습니다.", { drafts });
      expect(current.version === 4 && (await api(ctxA, "GET", endpoint)).version === 4, "서버 version이 바뀌었습니다.");
      await pA.getByRole("button", { name: /SYN-COURSE-04.*2027-2 삭제$/ }).click();
      return { messages, serverCode: code, serverVersion: 4 };
    });
    await step(pA, "ROADMAP-NETWORK-RETRY", "PATCH 1회 네트워크 실패 → 편집본 유지 → 다시 저장 성공", async () => {
      await addCourse(pA, "SYN-COURSE-04", "2027-2");
      let failOnce = true;
      await pA.route("**/api/roadmaps/*", async (route) => {
        if (failOnce && route.request().method() === "PATCH") {
          failOnce = false;
          await route.abort("failed");
        } else await route.continue();
      });
      await save(pA);
      await pA.getByText("저장하지 못했습니다. 편집한 내용은 그대로 있습니다", { exact: true }).waitFor();
      expect(/2027-2/.test(await pA.getByTestId("roadmap-items").textContent()), "실패 뒤 편집본이 사라졌습니다.");
      expect((await api(ctxA, "GET", `/api/roadmaps/${facts.roadmapA}`)).version === 4, "실패했는데 서버 version이 바뀌었습니다.");
      await pA.unroute("**/api/roadmaps/*");
      await save(pA);
      await versionIs(pA, 5);
      return { savedVersion: 5 };
    });
    await step(
      pA,
      "ROADMAP-SAME-SCOPE-DRAFT",
      "같은 세션 focus·visibility 복귀 → 로드맵 저장 전 편집본 유지",
      async () => {
        await addCourse(pA, "SYN-COURSE-03", "2027-2");
        const status = await returnToTab(pA);
        const kept = await pA.getByText("새 항목 · 저장 전").count();
        expect(kept === 1, "같은 세션 복귀 뒤 저장 전 편집본이 사라졌습니다.", { sessionCheck: status, kept });
        return { sessionCheck: status, keptDraftItems: kept };
      },
      { soft: true },
    );
  });

  await group("자료·문항·풀이", async () => {
    await step(pA, "UPLOAD-DAMAGED-NO-GENERATE", "손상 PDF 업로드 → 실패 표시, 문항 만들기 없음", async () => {
      await pA.goto(base + "/documents");
      await upload(pA, "E2E-BAD.pdf", "SYN-COURSE-01", "invalid/damaged.pdf");
      const bad = await pollDocument(ctxA, "E2E-BAD.pdf", "failed");
      await pA.getByText("DAMAGED_PDF", { exact: true }).waitFor();
      expect((await pA.getByRole("button", { name: "E2E-BAD.pdf 본문 보기·문항 만들기" }).count()) === 0, "실패 자료에 문항 만들기 버튼이 있습니다.");
      return { status: bad.status, failureCode: bad.failureCode };
    });
    await step(pA, "UPLOAD-GOOD-READY", "정상 PDF 업로드 → ready", async () => {
      await upload(pA, "E2E-STRUCTURES.pdf", "SYN-COURSE-01", "structures.pdf");
      const doc = await pollDocument(ctxA, "E2E-STRUCTURES.pdf", "ready");
      expect(doc.courseId === "SYN-COURSE-01", "과목이 다릅니다.", doc);
      facts.documentId = doc.documentId;
      return { documentId: doc.documentId, courseId: doc.courseId, pageCount: doc.pageCount ?? null };
    });
    await step(pA, "GENERATE-FAKE-REVIEW", "고른 쪽으로 생성(가짜 모델) → 검수 화면 이동 → 초안 3개", async () => {
      await pA.reload();
      await pA.getByRole("button", { name: "E2E-STRUCTURES.pdf 본문 보기·문항 만들기" }).click();
      await pA.getByTestId("document-panel").getByRole("checkbox").first().check();
      await pA.getByRole("button", { name: /고른 1쪽으로 문항 만들기 요청/ }).click();
      await pA.getByTestId("generation-requested").waitFor();
      const link = pA.getByRole("link", { name: "문항 검수 화면", exact: true });
      const href = new URL(await link.getAttribute("href"), base);
      expect(href.searchParams.get("documentId") === facts.documentId, "검수 링크의 documentId가 다릅니다.", href.search);
      await link.click();
      await pA.getByRole("button", { name: "생성 문항 목록 갱신" }).click({ timeout: 40000 });
      const quests = await api(ctxA, "GET", `/api/documents/${facts.documentId}/quests`);
      expect(quests.length === 3, `초안이 ${quests.length}개입니다.`);
      facts.quest = quests[0];
      await pA.getByRole("combobox", { name: "검수 문항", exact: true }).selectOption(facts.quest.questId);
      return { drafts: quests.length, questId: facts.quest.questId, realOpenAiCalled: false };
    });
    await step(
      pA,
      "QUEST-SAME-SCOPE-DRAFT",
      "같은 세션 focus 복귀 → 검수 중 저장 전 문장 유지 (WY-GH04-01)",
      async () => {
        const box = pA.getByRole("textbox", { name: "문제", exact: true });
        const typed = "같은 세션 복귀에도 남아야 하는 편집 문장";
        await box.fill(typed);
        const status = await returnToTab(pA);
        await box.waitFor();
        const actual = await box.inputValue();
        expect(actual === typed, "같은 세션 복귀 뒤 저장 전 문장이 바뀌었습니다.", { expected: typed, actual, sessionCheck: status });
        return { sessionCheck: status };
      },
      { soft: true },
    );
    await step(pA, "QUEST-APPROVE", "문항 승인", async () => {
      const box = pA.getByRole("textbox", { name: "문제", exact: true });
      if ((await box.inputValue()) !== facts.quest.prompt) await box.fill(facts.quest.prompt);
      await pA.getByRole("button", { name: "문항 승인", exact: true }).click();
      await pA.getByText("문항을 승인했습니다. 풀이에서 확인할 수 있습니다.").waitFor();
    });
    await step(
      pA,
      "PLAY-SAME-SCOPE-SELECTION",
      "같은 세션 focus 복귀 → 풀이 선택 유지 (WY-GH04-01)",
      async () => {
        await pA.getByRole("button", { name: "풀이", exact: true }).click();
        const radio = pA.getByRole("radio", { name: "선지 a", exact: true });
        await radio.check();
        const status = await returnToTab(pA);
        await radio.waitFor();
        const checked = await radio.isChecked();
        expect(checked, "같은 세션 복귀 뒤 고른 답이 풀렸습니다.", { expected: true, actual: checked, sessionCheck: status });
        return { sessionCheck: status };
      },
      { soft: true },
    );
    await step(pA, "PLAY-SUBMIT-RESULT", "답안 제출 → 채점 결과 → 서버 기록의 과목·자료 일치", async () => {
      if (!(await pA.getByRole("radio", { name: "선지 a", exact: true }).count())) {
        await pA.getByRole("button", { name: "풀이", exact: true }).click();
      }
      await pA.getByRole("radio", { name: "선지 a", exact: true }).check();
      await pA.getByRole("button", { name: "답안 제출", exact: true }).click();
      await pA.getByRole("link", { name: "채점 결과 보기" }).click();
      await pA.getByText("정답입니다.", { exact: true }).waitFor();
      const attempts = await api(ctxA, "GET", "/api/attempts");
      expect(attempts.length === 1, `풀이 기록이 ${attempts.length}개입니다.`);
      expect(attempts[0].courseId === "SYN-COURSE-01" && attempts[0].documentId === facts.documentId, "기록의 과목·자료가 다릅니다.", attempts[0]);
      facts.attemptId = attempts[0].attemptId;
      return { attemptId: facts.attemptId, questVersion: attempts[0].questVersion };
    });
  });

  await group("서버 재시작", async () => {
    await step(pA, "SERVER-RESTART-RESTORE", "실제 서버 프로세스 재시작 → 같은 DB에서 세션·계획·기록 복원", async () => {
      const before = {
        roadmaps: await api(ctxA, "GET", "/api/roadmaps"),
        attempts: await api(ctxA, "GET", "/api/attempts"),
        documents: (await api(ctxA, "GET", "/api/documents")).map((d) => [d.documentId, d.status]),
      };
      await stopServer();
      await startServer();
      const after = {
        roadmaps: await api(ctxA, "GET", "/api/roadmaps"),
        attempts: await api(ctxA, "GET", "/api/attempts"),
        documents: (await api(ctxA, "GET", "/api/documents")).map((d) => [d.documentId, d.status]),
      };
      expect(JSON.stringify(before) === JSON.stringify(after), "재시작 전후 서버 자료가 다릅니다.");
      await pA.reload();
      await pA.getByText("정답입니다.", { exact: true }).waitFor();
      return { roadmaps: after.roadmaps.length, attempts: after.attempts.length, documents: after.documents.length };
    });
  });

  const pA2 = await ctxA.newPage();
  pA2.setDefaultTimeout(15000);
  watch(pA2, "A2");

  await group("범위 변경·격리", async () => {
    await step(pA, "SWITCH-OTHER-TAB-CLEARS", "다른 탭에서 A→B 전환 → 열린 결과 화면에서 A 기록이 새로고침 없이 사라짐", async () => {
      await pA.goto(`${base}/results?courseId=SYN-COURSE-01&attemptId=${facts.attemptId}`);
      await pA.getByText("정답입니다.", { exact: true }).waitFor();
      await switchTo(pA2, "SYN-STU-02");
      await pA.getByText("정답입니다.", { exact: true }).waitFor({ state: "detached" });
      const leftover = await pA.getByText(facts.quest.prompt, { exact: true }).count();
      expect(leftover === 0, "전환 뒤에도 A의 문항이 보입니다.");
      await pA.getByText("저장된 풀이 기록이 없습니다.").waitFor();
    });
    await step(pA, "LATE-SAVE-RESPONSE-BLOCKED", "B 저장 응답을 붙잡은 사이 다른 탭이 A로 전환 → 늦게 온 B 응답을 화면에 반영하지 않음", async () => {
      await pA.bringToFront();
      await pA.goto(base + "/roadmap");
      await versionIs(pA, 1);
      const roadmapB = (await roadmapId(pA)).trim();
      await addCourse(pA, "SYN-COURSE-01", "2027-2");
      let release;
      const gate = new Promise((resolve) => (release = resolve));
      let held = false;
      await pA.route("**/api/roadmaps/*", async (route) => {
        if (!held && route.request().method() === "PATCH") {
          held = true;
          const response = await route.fetch(); // 서버는 실제로 저장한다. 화면에 늦게 전달만 한다.
          await gate;
          await route.fulfill({ response });
        } else await route.continue();
      });
      await save(pA);
      for (let n = 0; n < 50 && !held; n += 1) await pA.waitForTimeout(100);
      expect(held, "B 저장 요청을 붙잡지 못했습니다.");
      await switchTo(pA2, "SYN-STU-01");
      await pA.waitForFunction((id) => document.querySelector('[data-testid="roadmap-meta"]')?.dataset.roadmap !== id, roadmapB);
      release();
      await pA.waitForTimeout(800);
      await pA.unroute("**/api/roadmaps/*");
      const shown = (await roadmapId(pA)).trim();
      const savedNotice = await pA.getByText(/저장했습니다\(저장본 2\)/).count();
      expect(shown === facts.roadmapA && savedNotice === 0, "늦게 온 B 응답이 A 화면에 반영됐습니다.", { shown, savedNotice });
      return { roadmapShown: shown, lateNoticeShown: savedNotice };
    });
    await step(pA, "NEW-OWNER-OTHER-TAB-START", "쿠키가 사라진 뒤 다른 탭에서 같은 학생으로 새 세션 시작 → 이 탭의 이전 소유자 편집본·자료 제거", async () => {
      await pA.bringToFront();
      await versionIs(pA, 5);
      await addCourse(pA, "SYN-COURSE-01", "2027-2");
      await ctxA.clearCookies();
      await startAs(pA2, "SYN-STU-01");
      await pA.waitForFunction((id) => {
        const text = document.querySelector('[data-testid="roadmap-meta"]')?.dataset.roadmap;
        return Boolean(text) && !text.includes(id);
      }, facts.roadmapA);
      await versionIs(pA, 1);
      const drafts = await pA.getByText("새 항목 · 저장 전").count();
      expect(drafts === 0, "새 소유자 화면에 이전 편집본이 남았습니다.", { drafts });
      await pA.goto(base + "/results");
      await pA.getByText("저장된 풀이 기록이 없습니다.").waitFor();
      return { newRoadmapId: (await api(ctxA, "GET", "/api/roadmaps"))[0]?.roadmapId ?? null };
    });
    await step(
      pA,
      "NEW-OWNER-COOKIE-FOCUS",
      "앱 밖에서 쿠키가 같은 학생의 새 세션으로 바뀐 뒤 focus 복귀 → 이전 소유자 편집본 제거 (서버 범위 표식 필요)",
      async () => {
        await pA.bringToFront();
        await pA.goto(base + "/roadmap");
        await versionIs(pA, 1);
        const before = (await roadmapId(pA)).trim();
        await addCourse(pA, "SYN-COURSE-01", "2027-2");
        await api(ctxA, "POST", "/api/demo/sessions", { studentId: "SYN-STU-01" }, 201);
        const marker = "scopeId" in (await api(ctxA, "GET", "/api/demo/sessions/current"));
        await returnToTab(pA);
        const shown = (await roadmapId(pA).catch(() => "")).trim();
        const drafts = await pA.getByText("새 항목 · 저장 전").count();
        expect(shown !== before && drafts === 0, "같은 학생의 새 소유자로 바뀌었는데 이전 소유자 편집본이 남았습니다.", {
          scopeIdInSessionResponse: marker,
          roadmapBefore: before,
          roadmapShown: shown,
          drafts,
        });
        return { scopeIdInSessionResponse: marker };
      },
      { soft: true },
    );
    await step(pA, "EXPIRED-401-CLEARS", "쿠키 삭제(세션 만료) 뒤 복귀 → 401로 만료 안내, 편집본 제거", async () => {
      await pA.goto(base + "/roadmap");
      await versionIs(pA, 1);
      await addCourse(pA, "SYN-COURSE-01", "2027-2");
      await ctxA.clearCookies();
      const status = await returnToTab(pA);
      await pA.getByText("세션이 만료되었거나 끝났습니다.").waitFor();
      const drafts = await pA.getByText("새 항목 · 저장 전").count();
      expect(status === 401 && drafts === 0, "만료 뒤 편집본이 남았습니다.", { status, drafts });
      return { sessionCheck: status };
    });

    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctxB.addInitScript(() => sessionStorage.setItem("trackfit.demo", "1"));
    const pB = await ctxB.newPage();
    pB.setDefaultTimeout(15000);
    watch(pB, "B");
    await step(pB, "OWNER-ISOLATION", "다른 브라우저(새 소유자)가 같은 학생을 골라도 첫 소유자의 계획·자료·기록에 접근 불가", async () => {
      await startAs(pB, "SYN-STU-01");
      await api(ctxB, "GET", `/api/roadmaps/${facts.roadmapA}`, undefined, 404);
      await api(ctxB, "GET", `/api/attempts/${facts.attemptId}`, undefined, 404);
      const documents = await api(ctxB, "GET", "/api/documents");
      const attempts = await api(ctxB, "GET", "/api/attempts");
      expect(documents.length === 0 && attempts.length === 0, "새 소유자에게 이전 자료가 보입니다.", { documents: documents.length, attempts: attempts.length });
      await pB.goto(base + "/results");
      await pB.getByText("저장된 풀이 기록이 없습니다.").waitFor();
      return { otherRoadmap: 404, otherAttempt: 404, documents: 0, attempts: 0 };
    });
    await step(pB, "LAYOUT-360", "360px 너비(데스크톱 브라우저 흉내, 실제 모바일 아님)에서 가로 넘침 없음", async () => {
      await pB.setViewportSize({ width: 360, height: 800 });
      const pages = {};
      for (const route of ["/", "/history", "/review", "/portfolio", "/recommendations", "/roadmap", "/tracks", "/consultation", "/today", "/documents", "/quests?mode=play", "/results"]) {
        await pB.goto(base + route);
        await pB.locator("main").waitFor();
        await pB.waitForTimeout(500);
        pages[route] = await pB.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth }));
      }
      const over = Object.entries(pages).filter(([, v]) => v.scroll > v.width);
      expect(over.length === 0, "360px에서 가로로 넘치는 화면이 있습니다.", pages);
      await pB.screenshot({ path: path.join(outDir, "layout-360-results.png"), fullPage: true });
      return pages;
    });
    await ctxB.close();
  });

  await ctxA.close();
}

// ---------------------------------------------------------------- 실행
async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const startedAt = new Date();
  const meta = {
    runner: "frontend/e2e/run.mjs (GH-R3-03, W2-GH-04)",
    flows,
    startedAt: kst(startedAt),
    frontend: repoState(repoRoot),
    server: repoState(serverRoot),
    clock,
    realOpenAiCalled: false,
    prototypeScopeMarker: args["prototype-scope-marker"]
      ? "켜짐: 세션 응답의 scopeId는 e2e/fixture_app.py 시제품이 덧붙인 값이다(재겸 서버 구현 아님)"
      : false,
    model: "tests.server.fakes.fake_ok (서버 저장소의 테스트용 가짜)",
    node: process.version,
    playwrightCore: JSON.parse(fs.readFileSync(path.join(frontendDir, "node_modules/playwright-core/package.json"), "utf8")).version,
  };
  // libuv 1.51은 Windows에서 TCP 연결 중 드물게 프로세스를 죽인다(libuv#5107, Node 24.16.0에서 고침). 이때는 결과 파일도 남지 않는다.
  if (isWindows && process.versions.uv.startsWith("1.51.")) log(`주의: Windows의 Node ${process.version}은 드물게 실행 도중 종료합니다. 24.16.0 이상을 권합니다.`);
  let exitCode = 0;
  let browser = null;
  try {
    if (!serverRoot || !fs.existsSync(path.join(serverRoot, "server", "app.py"))) {
      throw new Error("서버 저장소를 찾지 못했습니다. --server-root 또는 TRACKFIT_E2E_SERVER_ROOT로 server/app.py가 있는 폴더를 주세요.");
    }
    if (!pdfDir) throw new Error("fixtures/week-01/pdf/structures.pdf를 찾지 못했습니다.");
    meta.python = execFileSync(python, ["--version"], { encoding: "utf8" }).trim();
    if (!args["skip-build"]) {
      log("frontend 빌드");
      execSync("npm run build", { cwd: frontendDir, stdio: "inherit" });
    }
    expect(fs.existsSync(path.join(frontendDir, "dist", "index.html")), "frontend/dist/index.html이 없습니다.");

    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "trackfit-e2e-"));
    port = await freePort();
    base = `http://127.0.0.1:${port}`;
    serverLog = fs.createWriteStream(path.join(outDir, "server.log"));
    log("시드 적재", dataDir);
    execFileSync(python, ["-m", "server.seed"], { cwd: serverRoot, env: serverEnv(), stdio: ["ignore", "pipe", "pipe"] });
    if (flows.includes("week2")) execFileSync(python, [path.join(here, "seed_students.py")], { cwd: serverRoot, env: serverEnv(), stdio: ["ignore", "pipe", "pipe"] });
    const health = await startServer();
    meta.health = health;
    meta.week2Api = health.migrations?.includes("0003_academic_week2.sql") ?? false;
    const rules = path.join(serverRoot, "data/academic/graduation-w2.json");
    meta.aiAppliedRules = fs.existsSync(rules) && "ai-applied" in JSON.parse(fs.readFileSync(rules, "utf8")); // 선한 PR #9 d540fb6부터
    meta.wongwangEngine = fs.existsSync(path.join(serverRoot, "trackfit_courses/server_adapter.py")); // 원광 114b80e부터
    log("서버", base);

    browser = await chromium.launch({
      headless: !args.headed,
      ...(chromePath ? { executablePath: chromePath } : { channel: "chrome" }),
    });
    meta.chrome = browser.version();
    await accountScenarios({browser,base,step,group,expect,api,shot:(name)=>path.join(outDir,name)});
    await fileImportScenarios({browser,base,step,group,expect,api});
    if (flows.includes("week1")) await week1Scenarios(browser);
    if (flows.includes("week2")) {
      await week2Scenarios({
        browser, base, week2Api: meta.week2Api, aiAppliedRules: meta.aiAppliedRules, wongwangEngine: meta.wongwangEngine, repoRoot, outDir,
        step, skip, group, expect, api, startAs, switchTo, save, addCourse, versionIs, watch, pdfRoundTrip,
        /** 같은 DB로 서버만 다시 띄우되, 과목 추천 엔진 자리에 원광 엔진이나 대역을 넣는다. */
        restartWithEngine: async (name) => {
          await stopServer();
          engine = name;
          await startServer();
        },
      });
    }
  } catch (error) {
    if (!(error instanceof StepFailure)) {
      results.push({ id: "SETUP", title: "준비·실행", status: "error", error: String(error?.stack ?? error).slice(0, 2000) });
      log("ERROR", String(error?.message ?? error));
      exitCode = 2;
    }
  } finally {
    await browser?.close().catch(() => {});
    await stopServer().catch(() => {});
    serverLog?.end();
  }
  if (exitCode === 0 && failed > 0) exitCode = 1;
  const summary = {
    pass: results.filter((r) => r.status === "pass").length,
    fail: results.filter((r) => r.status === "fail").length,
    skipped: results.filter((r) => r.status === "skipped").length,
    aborted: results.filter((r) => r.status === "aborted").length,
    error: results.filter((r) => r.status === "error").length,
  };
  const report = { ...meta, finishedAt: kst(), exitCode, summary, results, consoleErrors, keptDataDir: args["keep-data"] ? dataDir : null };
  fs.writeFileSync(path.join(outDir, "results.json"), redact(JSON.stringify(report, null, 2)) + "\n");
  if (serverLog && !serverLog.closed) await new Promise((resolve) => serverLog.once("close", resolve));
  const logFile = path.join(outDir, "server.log");
  if (fs.existsSync(logFile)) fs.writeFileSync(logFile, redact(fs.readFileSync(logFile, "utf8")));
  log(`결과 pass ${summary.pass} / fail ${summary.fail} / skipped ${summary.skipped} / aborted ${summary.aborted} / error ${summary.error} → ${outDir}`);
  for (const r of results.filter((x) => x.status !== "pass")) log(" -", r.status, r.id, (r.error ?? r.reason ?? "").split("\n")[0]);
  process.exitCode = exitCode;
  if (dataDir && !args["keep-data"]) {
    try {
      // Windows에서는 막 끝낸 서버가 DB 파일을 잠깐 더 잡고 있다. rmSync는 이때(EPERM) 다시 시도하지 않는다(Node 24).
      await fs.promises.rm(dataDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
    } catch (error) {
      log("임시 DB를 지우지 못했습니다. 검사 결과에는 영향이 없습니다. 직접 지워 주세요:", dataDir, error.code);
    }
  }
}

await main();
