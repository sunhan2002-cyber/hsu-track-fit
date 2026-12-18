import { learningFlow } from './jg_gh_flow.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.AUDIT_PLAYWRIGHT);
const out = path.resolve('docs/week-01/jg-gh-recheck-20261218/evidence');
fs.mkdirSync(out, { recursive: true });
const base = process.env.AUDIT_BASE_URL;
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(12000);
const observations = [], errors = [], consoleErrors = [];
page.on('console', message => { if(message.type() === 'error') consoleErrors.push(message.text()); });
page.on('pageerror', error => errors.push(error.message));
function record(id, passed, detail) { observations.push({ id, passed, detail }); console.log(JSON.stringify(observations.at(-1))); }
async function api(method, endpoint, data, expected = 200) {
  const r = await context.request.fetch(base + endpoint, { method, ...(data === undefined ? {} : { data }) });
  assert.equal(r.status(), expected, `${endpoint}: ${await r.text()}`);
  return r.json();
}
async function version(n) { await page.waitForFunction(n => document.querySelector('[data-testid="check-result"]')?.dataset.version === String(n), n); }
async function save() {
  await page.getByRole('button', { name: '변경 확인', exact: true }).click();
  await page.getByRole('button', { name: '확인하고 저장', exact: true }).click();
}
async function add(id, term) {
  const form = page.getByRole('form', { name: '과목 추가' });
  await form.getByRole('combobox', { name: '과목', exact: true }).selectOption(id);
  await form.getByRole('combobox', { name: '학기', exact: true }).fill(term);
  await form.getByRole('button', { name: '편집본에 추가' }).click();
}
async function overflow(id) {
  const sizes = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
    overflowElements: [...document.querySelectorAll('select,input,button,form,label')].map(e => ({
      tag: e.tagName, text: e.tagName === 'SELECT' ? e.selectedOptions?.[0]?.textContent : e.textContent?.trim().slice(0, 50),
      right: Math.round(e.getBoundingClientRect().right), width: Math.round(e.getBoundingClientRect().width),
    })).filter(e => e.right > innerWidth) }));
  record(id, sizes.scroll <= sizes.width, sizes);
}
try {
  await page.goto(base + '/');
  await page.getByRole('radio', { name: /SYN-STU-01/ }).check();
  await page.getByRole('button', { name: '이 학생으로 시작', exact: true }).click();
  await page.getByTestId('student-profile').waitFor();
  assert.equal(await page.getByTestId('student-profile').getAttribute('data-student-id'), 'SYN-STU-01');
  assert.equal((await api('GET', '/api/students/me')).goal, null);
  record('GH-SESSION-START-GOAL-NULL', true, 'Actual UI creates server cookie session for student with goal=null.');
  await page.reload();
  await page.getByTestId('student-profile').waitFor();
  record('GH-SESSION-RESTORE', (await page.getByTestId('student-profile').getAttribute('data-student-id')) === 'SYN-STU-01', 'Full reload keeps same selected student.');
  await page.getByRole('link', { name: '로드맵', exact: true }).click();
  await version(1);
  assert.equal(await page.getByTestId('planned-credits').textContent(), '6학점');
  await page.getByRole('button', { name: /SYN-COURSE-01.*2027-1 삭제$/, exact: false }).click();
  await save();
  await version(2);
  assert.equal(await page.getByTestId('planned-credits').textContent(), '3학점');
  assert.equal(await page.locator('[data-code="REQUIRED_COURSE_MISSING"]').count(), 1);
  record('GH-REMOVE-REQUIRED', true, 'Actual save v2, planned credits6→3 and required warning.');
  await page.getByRole('link', { name: '이번 주 할 일', exact: true }).click();
  await page.getByTestId('top-action-card').waitFor();
  assert.equal(await page.getByTestId('top-action-card').getAttribute('data-action-id'), 'SYN-ACTION-01');
  assert.equal(await page.getByTestId('next-actions').locator('[data-kind="plan_check"]').count(), 1);
  record('GH-TODAY-AFTER-SAVE', true, 'Server-clock synthetic deadline first and missing-course plan-check next.');
  await page.getByRole('link', { name: '로드맵', exact: true }).click();
  await version(2);
  await page.reload();
  await version(2);
  assert.equal(await page.getByTestId('planned-credits').textContent(), '3학점');
  await add('SYN-COURSE-01', '2027-1');
  await save();
  await version(3);
  assert.equal(await page.getByTestId('planned-credits').textContent(), '6학점');
  await page.getByTestId('no-issues').waitFor();
  record('GH-RESTORE-RELOAD', true, 'Deleted plan persisted after reload; explicit restore/save v3 clears warning.');

  const current = (await api('GET', '/api/roadmaps'))[0];
  const otherTab = await context.newPage();
  await otherTab.goto(base + '/roadmap');
  await otherTab.getByRole('button', { name: /SYN-COURSE-02.*2027-1 삭제$/ }).click();
  await otherTab.getByRole('button', { name: '변경 확인', exact: true }).click();
  await otherTab.getByRole('button', { name: '확인하고 저장', exact: true }).click();
  await otherTab.waitForFunction(() => document.querySelector('[data-testid="check-result"]')?.dataset.version === '4');
  await add('SYN-COURSE-03', '2027-1');
  await save();
  await page.getByTestId('version-conflict').waitFor();
  assert.equal((await api('GET', `/api/roadmaps/${current.roadmapId}`)).version, 4);
  await page.getByRole('button', { name: '서버 최신본에 내 변경 다시 적용' }).click();
  await save();
  await version(5);
  record('GH-CONFLICT-EXPLICIT-REBASE', true, 'Two real tabs: stale v3 save409, no overwrite, user reapplies onto v4 and savesv5.');
  await otherTab.close();

  await add('SYN-COURSE-04', '2027-3');
  await save();
  await page.getByText('저장하지 못했습니다. 편집한 내용은 그대로 있습니다', { exact: true }).waitFor();
  assert.match(await page.getByTestId('roadmap-items').textContent(), /2027-3/);
  assert.equal((await api('GET', `/api/roadmaps/${current.roadmapId}`)).version, 5);
  record('GH-INVALID-TERM-PRESERVED', true, 'Invalid term rejected by actual server; draft kept; server version unchanged.');
  await page.getByRole('button', { name: /SYN-COURSE-04.*2027-3 삭제$/ }).click();
  await add('SYN-COURSE-04', '2027-2');
  let failOnce = true;
  await page.route('**/api/roadmaps/*', async route => {
    if (failOnce && route.request().method() === 'PATCH') { failOnce = false; await route.abort('failed'); }
    else await route.continue();
  });
  await save();
  await page.getByText('저장하지 못했습니다. 편집한 내용은 그대로 있습니다', { exact: true }).waitFor();
  assert.match(await page.getByTestId('roadmap-items').textContent(), /2027-2/);
  assert.equal((await api('GET', `/api/roadmaps/${current.roadmapId}`)).version, 5);
  await page.unroute('**/api/roadmaps/*');
  await save();
  await version(6);
  record('GH-NETWORK-FAILURE-RETRY', true, 'One PATCH network failure injected before sending; draft kept; explicit retry actual server savesv6.');
  // No official points-entry API exists. Seed explicit synthetic approved/planned
  // point records into the private audit DB, then inspect the real API/UI result.
  const sqlSetup = "import os,sqlite3; from pathlib import Path; c=sqlite3.connect(Path(os.environ['AUDIT_DATA_DIR'])/'trackfit.sqlite3'); owner,student=c.execute('SELECT owner_id,student_id FROM roadmaps WHERE roadmap_id=?',(" + JSON.stringify(current.roadmapId) + ",)).fetchone(); c.execute(\"INSERT INTO point_records VALUES ('AUDIT-APPROVED',?,?,200,'approved')\",(owner,student)); c.execute(\"INSERT INTO point_records VALUES ('AUDIT-PLANNED',?,?,900,'planned')\",(owner,student)); c.commit(); c.close()";
  execFileSync(process.env.AUDIT_PYTHON, ['-c', sqlSetup], { env: process.env });
  await page.getByRole('spinbutton', { name: '남은 학기 수 (선택)' }).fill('3');
  await page.getByRole('button', { name: '이 조건으로 다시 점검' }).click();
  const points = await api('POST', `/api/roadmaps/${current.roadmapId}/checks`, { remainingTerms: 3 });
  assert.equal(points.progress.approvedPoints, 200);
  assert.equal(points.progress.averagePerTerm, 200);
  await page.getByText('200pt', { exact: true }).first().waitFor();
  record('GH-APPROVED-POINTS-ONLY', true, 'Private audit DB seeded approved200/planned900, real API target800→remaining600/3terms=200; UI displays200pt. Not a points-entry UI test.');
  await page.getByRole('spinbutton', { name: '남은 학기 수 (선택)' }).fill('0');
  await page.getByRole('button', { name: '이 조건으로 다시 점검' }).click();
  await page.getByText('남은 학기 없음 — 목표까지 부족', { exact: true }).waitFor();
  record('GH-ZERO-REMAINING-TERMS', true, 'Actual check response renders no_remaining_terms without division error.');
  await page.setViewportSize({ width: 360, height: 900 });
  await overflow('GH-ROADMAP-360');
  await page.screenshot({ path: path.join(out, 'roadmap-360.png'), fullPage: true });

  // Delay the existing student's real roadmap response; switch via another actual tab.
  let release, intercepted;
  const held = new Promise(resolve => { release = resolve; });
  const sawRequest = new Promise(resolve => { intercepted = resolve; });
  await page.route('**/api/roadmaps', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    intercepted();
    await held;
    await route.fulfill({ response }).catch(() => {});
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sawRequest;
  const switchPage = await context.newPage();
  await switchPage.goto(base + '/');
  await switchPage.getByRole('radio', { name: /SYN-STU-02/ }).check();
  await switchPage.getByRole('button', { name: '이 학생으로 전환', exact: true }).click();
  await switchPage.waitForFunction(() => document.querySelector('[data-testid="student-profile"]')?.dataset.studentId === 'SYN-STU-02');
  await page.bringToFront();
  release();
  await page.unroute('**/api/roadmaps');
  // Headless visibility state is recorded; explicitly dispatch the same browser
  // lifecycle event the app subscribes to if Chromium did not emit it itself.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.querySelector('[data-session-status="active"]')?.textContent?.includes('SYN-STU-02'));
  await page.waitForFunction(() => document.querySelector('[data-testid="planned-credits"]')?.textContent === '3학점');
  const finalPlan = await api('GET', '/api/roadmaps');
  assert.equal(finalPlan[0].studentId, 'SYN-STU-02');
  assert.equal(await page.getByTestId('roadmap-meta').textContent().then(t => t.includes(current.roadmapId)), false);
  record('GH-LATE-AFTER-STUDENT-SWITCH', true, 'Actual second-tab UI switched toB while A roadmap response held; visibilitychange explicitly dispatched; lateA discarded, B3credits/ID shown.');
  await switchPage.close();
  await page.screenshot({ path: path.join(out, 'student-b-after-delay.png'), fullPage: true });
  await page.getByRole('link', { name: /학생 SYN-STU-02/ }).click();
  await page.getByRole('radio', { name: /SYN-STU-01/ }).check();
  await page.getByRole('button', { name: '이 학생으로 전환', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="student-profile"]')?.dataset.studentId === 'SYN-STU-01');
  await page.getByRole('link', { name: '로드맵', exact: true }).click();
  await version(6);
  record('GH-SWITCH-BACK-PRESERVES-A', true, 'Explicit student A switch restores prior saved roadmapv6.');
  await learningFlow({ page, context, base, api, record, out });
  await context.clearCookies();
  await page.getByRole('link', { name: '이번 주 할 일', exact: true }).click();
  await page.getByText('세션이 만료되었거나 끝났습니다.', { exact: false }).first().waitFor();
  record('GH-EXPIRED-SESSION', true, 'Actual cookie removed; API401 resets UI to require session instead of showing success.');
} catch (error) {
  record('HARNESS-UNFINISHED', false, { error: error.message, stack: error.stack?.split('\n').slice(0, 3) });
  await page.screenshot({ path: path.join(out, 'stopped-at.png'), fullPage: true }).catch(() => {});
} finally {
  const result = { clientDate: '2026-12-18', browser: browser.version(), headless: true, realHttp: true,
    realSqlite: true, realOpenAiCalled: false, physicalMobileTested: false, httpsTested: false,
    observations, consoleErrors, pageErrors: errors, failures: observations.filter(o => !o.passed).length };
  fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify(result, null, 2));
  await browser.close();
  process.exitCode = result.failures ? 1 : 0;
}
