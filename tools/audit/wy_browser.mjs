// Independent Chromium/UI checks. Actual HTTP/DB/PDF; explicit fake model only.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.AUDIT_PLAYWRIGHT);
const root = process.cwd();
const out = path.join(root, 'docs/week-01/wooyoung-recheck-20261218/evidence');
fs.mkdirSync(out, { recursive: true });
const base = process.env.AUDIT_BASE_URL;
const observations = [];
const errors = [];
const record = (id, passed, detail) => {
  observations.push({ id, passed, detail });
  console.log(JSON.stringify(observations.at(-1)));
};
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-background-networking'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['camera'] });
const page = await context.newPage();
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(15000);

async function api(method, endpoint, options = {}, expected = 200) {
  const response = await context.request.fetch(base + endpoint, { method, ...options });
  assert.equal(response.status(), expected, `${method} ${endpoint}: ${await response.text()}`);
  return response.json();
}
async function waitJob(id) {
  for (let i = 0; i < 150; i++) {
    const job = await api('GET', `/api/jobs/${id}`);
    if (job.status === 'succeeded') return job;
    if (job.status === 'failed') throw new Error(JSON.stringify(job));
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('Job timeout');
}
async function overflow(label) {
  const sizes = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  record(label, sizes.scroll <= sizes.width, sizes);
}

try {
  await page.goto(base + '/');
  await page.getByRole('radio', { name: /SYN-STU-01/ }).check();
  await page.getByRole('button', { name: '이 학생으로 시작', exact: true }).click();
  await page.getByTestId('student-profile').waitFor();
  await page.goto(base + '/quests');
  await page.getByRole('combobox', { name: '과목', exact: true }).waitFor();
  record('UI-SESSION-START', true, 'Goal-free synthetic student started through UI; actual server cookie.');
  const queued = await api('POST', '/api/documents', { multipart: {
    courseId: 'SYN-COURSE-01', file: { name: 'structures.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(path.join(root, 'fixtures/week-01/pdf/structures.pdf')) }
  } }, 202);
  await waitJob(queued.jobId);
  const generated = await api('POST', `/api/documents/${queued.documentId}/quests`, { data: { pageNumbers: [1] } }, 202);
  const reviewUrl = `${base}/quests?courseId=SYN-COURSE-01&documentId=${queued.documentId}&jobId=${generated.jobId}`;
  await page.goto(reviewUrl);
  await page.getByText(/문항을 생성하고 있습니다|문항 생성 순서를 기다리고 있습니다/).waitFor();
  record('UI-GENERATION-WAIT', true, 'Actual queued/running job shown; six-second fake provider, real job queue.');
  await page.getByRole('button', { name: '생성 문항 목록 갱신' }).click({ timeout: 25000 });
  const drafts = await api('GET', `/api/documents/${queued.documentId}/quests`);
  assert.equal(drafts.length, 3);
  const quest = drafts[0];
  await page.getByRole('combobox', { name: '검수 문항' }).selectOption(quest.questId);
  await page.getByRole('textbox', { name: '문제', exact: true }).fill('독립 검수에서 수정한 문항');
  await page.getByRole('button', { name: '수정 저장', exact: true }).click();
  await page.getByText('변경을 저장했습니다.').waitFor();
  await page.reload();
  assert.equal(await page.getByRole('textbox', { name: '문제', exact: true }).inputValue(), '독립 검수에서 수정한 문항');
  record('UI-GENERATION-REFRESH-EDIT-RELOAD', true, 'Generated list refreshed; saved edit restored after full reload.');

  const concurrent = await api('GET', `/api/quests/${quest.questId}`);
  await api('PATCH', `/api/quests/${quest.questId}`, { data: { expectedVersion: concurrent.version, prompt: '다른 창의 저장' } });
  await page.getByRole('textbox', { name: '문제', exact: true }).fill('409에도 보존할 편집 입력');
  await page.getByRole('button', { name: '수정 저장', exact: true }).click();
  await page.getByText('VERSION_CONFLICT', { exact: true }).waitFor();
  assert.equal(await page.getByRole('textbox', { name: '문제', exact: true }).inputValue(), '409에도 보존할 편집 입력');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '서버 문항 다시 불러오기' }).click();
  await page.waitForFunction(() => document.querySelector('textarea')?.value === '다른 창의 저장');
  await page.getByRole('textbox', { name: '문제', exact: true }).fill('독립 검수에서 수정한 문항');
  await page.getByRole('button', { name: '수정 저장', exact: true }).click();
  await page.getByText('변경을 저장했습니다.').waitFor();
  record('UI-REAL-409-INPUT-PRESERVED', true, 'Concurrent actual API edit causes 409; input retained; explicit refresh and resave recover.');

  const quote = page.getByRole('textbox', { name: '원문 인용', exact: true });
  await quote.fill('원문에 없는 독립 검수 인용');
  await page.getByRole('button', { name: '수정 저장', exact: true }).click();
  await page.getByText('변경을 저장했습니다.').waitFor();
  assert.equal(await page.getByRole('button', { name: '문항 승인', exact: true }).isDisabled(), true);
  const invalid = await api('GET', `/api/quests/${quest.questId}`);
  await api('POST', `/api/quests/${quest.questId}/approve`, { data: { expectedVersion: invalid.version } }, 422);
  record('UI-INVALID-SOURCE', true, 'UI approval disabled; actual server also returns 422.');
  await quote.fill(quest.sources[0].quote);
  await page.getByRole('button', { name: '수정 저장', exact: true }).click();
  await page.getByText('변경을 저장했습니다.').waitFor();
  await page.getByRole('button', { name: '문항 승인', exact: true }).click();
  await page.getByText('문항을 승인했습니다. 풀이에서 확인할 수 있습니다.').waitFor();
  record('UI-APPROVE', true, 'Source corrected, saved new version and approved through actual UI/API.');
  await overflow('VIEWPORT-REVIEW-1440');
  await page.setViewportSize({ width: 360, height: 900 });
  await overflow('VIEWPORT-REVIEW-360');
  await page.screenshot({ path: path.join(out, 'review-360.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });

  const prompt = page.getByRole('textbox', { name: '문제', exact: true });
  await prompt.fill('아직 저장하지 않은 변경');
  await page.getByRole('button', { name: '풀이', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await page.getByRole('button', { name: '계속 편집' }).click();
  assert.equal(await prompt.inputValue(), '아직 저장하지 않은 변경');
  await prompt.fill('독립 검수에서 수정한 문항');
  await page.getByRole('button', { name: '풀이', exact: true }).click();
  await page.getByRole('radio', { name: '선지 a', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '답안 제출', exact: true }).isDisabled(), true);
  assert.equal(await page.getByText('정답입니다.', { exact: true }).count(), 0);
  record('UI-UNSAVED-AND-NO-ANSWER-LEAK', true, 'Unsaved route change blocked; selection required; answer not exposed in play UI.');
  await page.getByRole('radio', { name: '선지 a', exact: true }).check();
  await page.getByRole('button', { name: '답안 제출', exact: true }).dblclick();
  await page.getByRole('link', { name: '채점 결과 보기' }).click();
  await page.getByText('정답입니다.', { exact: true }).waitFor();
  let history = await api('GET', '/api/attempts');
  assert.equal(history.length, 1);
  await page.reload();
  await page.getByText('정답입니다.', { exact: true }).waitFor();
  await page.getByRole('button', { name: '1쪽 본문 보기' }).click();
  await page.getByRole('region', { name: '1쪽 근거 본문' }).waitFor();
  record('UI-CORRECT-DOUBLECLICK-HISTORY-SOURCE', true, 'Correct answer stored once; reload restored verdict; source page opened.');
  await page.setViewportSize({ width: 360, height: 900 });
  await overflow('VIEWPORT-RESULTS-360');
  await page.screenshot({ path: path.join(out, 'results-360.png'), fullPage: true });
  await page.goto(`${base}/quests?mode=play&courseId=SYN-COURSE-01`);
  const second = page.getByRole('radio', { name: '선지 b', exact: true });
  await second.focus();
  await page.keyboard.press('Space');
  assert.equal(await second.isChecked(), true);
  const submit = page.getByRole('button', { name: '답안 제출', exact: true });
  await submit.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('link', { name: '채점 결과 보기' }).click();
  await page.getByText('오답입니다.', { exact: true }).waitFor();
  assert.equal((await api('GET', '/api/attempts')).length, 2);
  record('UI-KEYBOARD-WRONG-SECOND-ATTEMPT', true, 'Keyboard selection/submission produced new wrong attempt; server isCorrect used.');
  const course = page.getByRole('combobox', { name: '과목', exact: true });
  await course.selectOption('SYN-COURSE-02');
  await page.getByText('저장된 풀이 기록이 없습니다.').waitFor();
  await course.selectOption('SYN-COURSE-01');
  await page.getByText('독립 검수에서 수정한 문항', { exact: true }).first().waitFor();
  record('UI-COURSE-FILTER', true, 'Other course empty; original course restores both attempts.');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await overflow('VIEWPORT-RESULTS-1440');
  await page.screenshot({ path: path.join(out, 'before-student-switch.png'), fullPage: true });
  await page.evaluate(() => {
    window.__returnEvents = [];
    window.addEventListener('focus', () => window.__returnEvents.push('focus'));
    document.addEventListener('visibilitychange', () => window.__returnEvents.push(document.visibilityState));
  });
  // Change the real cookie-scoped profile in a second browser tab, then return.
  const switchTab = await context.newPage();
  await switchTab.goto(base + '/');
  const switchStatus = await switchTab.evaluate(async () => (await fetch('/api/demo/sessions/current', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ studentId: 'SYN-STU-02' }),
  })).status);
  assert.equal(switchStatus, 200);
  assert.equal((await api('GET', '/api/attempts')).length, 0);
  await page.bringToFront();
  await page.waitForTimeout(1600);
  const earlyCount = await page.getByText('독립 검수에서 수정한 문항', { exact: true }).count();
  // Headless bringToFront need not emit OS focus; separately check the submitted 3s backup monitor.
  await page.waitForFunction(() => !document.body.textContent.includes('독립 검수에서 수정한 문항'), null, { timeout: 6500 });
  const stale = await page.getByText('독립 검수에서 수정한 문항', { exact: true }).count();
  record('UI-STUDENT-SWITCH-WITHOUT-RELOAD', stale === 0,
    { studentBServerAttempts: 0, early1600msTitleCount: earlyCount, staleStudentATitleCount: stale,
      events: await page.evaluate(() => window.__returnEvents),
      method: 'Actual second-tab session PUT then bringToFront; allow submitted 3s backup. No forced event or reload.' });
  await page.screenshot({ path: path.join(out, 'after-student-switch-stale.png'), fullPage: true });
  await switchTab.close();
  await page.reload();
  await page.getByText('저장된 풀이 기록이 없습니다.').waitFor();
  await api('PUT', '/api/demo/sessions/current', { data: { studentId: 'SYN-STU-01' } });
  await page.reload();
  await page.getByText('독립 검수에서 수정한 문항', { exact: true }).first().waitFor();
  record('UI-STUDENT-RELOAD-ISOLATION', true, 'Full reload clears B results; full reload on A restores two attempts.');

  // EXTRA-SESSION-PROBES
  // Delay a real A response. Fault injection changes delivery time, never its body.
  let held;
  let release;
  const acquired = new Promise(resolve => { held = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/attempts*', async route => {
    const response = await route.fetch();
    held();
    await gate;
    await route.fulfill({ response }).catch(() => {}); // old request may have been aborted
  }, { times: 1 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await Promise.race([acquired, new Promise((_, reject) => setTimeout(() => reject(new Error('A history request not intercepted')), 12000))]);
  await api('PUT', '/api/demo/sessions/current', { data: { studentId: 'SYN-STU-02' } });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByText('저장된 풀이 기록이 없습니다.').waitFor();
  release();
  await page.waitForTimeout(500);
  assert.equal(await page.getByText('독립 검수에서 수정한 문항', { exact: true }).count(), 0);
  assert.equal((await api('GET', '/api/attempts')).length, 0);
  record('UI-DELAYED-A-RESPONSE-AFTER-B', true, 'Actual A HTTP body held; forced focus revalidation on B; released old response cannot restore A. Explicit timing injection.');

  await api('PUT', '/api/demo/sessions/current', { data: { studentId: 'SYN-STU-01' } });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByText('독립 검수에서 수정한 문항', { exact: true }).first().waitFor();
  assert.equal((await api('GET', '/api/attempts')).length, 2);
  record('UI-A-RETURN-WITHOUT-RELOAD', true, 'A returns via server revalidation and restores only its two persisted attempts.');
  const pickerTab = await context.newPage();
  await pickerTab.goto(base);
  await pickerTab.getByRole('radio', { name: /SYN-STU-02/ }).check();
  await pickerTab.getByRole('button', { name: '이 학생으로 전환', exact: true }).click();
  await pickerTab.getByTestId('student-profile').waitFor();
  await page.bringToFront();
  await page.getByText('저장된 풀이 기록이 없습니다.').waitFor();
  assert.equal((await api('GET', '/api/attempts')).length, 0);
  assert.equal(await page.getByText('독립 검수에서 수정한 문항', { exact: true }).count(), 0);
  record('UI-COMMON-PICKER-BROADCAST', true, 'Actual second-tab common student picker switches A to B; mounted results clear without reload.');
  await pickerTab.bringToFront();
  await pickerTab.getByRole('radio', { name: /SYN-STU-01/ }).check();
  await pickerTab.getByRole('button', { name: '이 학생으로 전환', exact: true }).click();
  await page.bringToFront();
  await page.getByText('독립 검수에서 수정한 문항', { exact: true }).first().waitFor();
  await pickerTab.close();
  await api('POST', '/api/demo/sessions', { data: { studentId: 'SYN-STU-01' } }, 201);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByText('저장된 풀이 기록이 없습니다.').waitFor();
  assert.equal((await api('GET', '/api/attempts')).length, 0);
  assert.equal(await page.getByText('독립 검수에서 수정한 문항', { exact: true }).count(), 0);
  record('UI-SAME-STUDENT-NEW-OWNER', true, 'Same student selected in new server session: old owner results removed on focus; server history empty.');
  await context.clearCookies();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('link', { name: '시작 화면에서 가상 학생 고르기', exact: true }).waitFor();
  assert.equal(await page.getByText('독립 검수에서 수정한 문항', { exact: true }).count(), 0);
  record('UI-COOKIE-REMOVAL-401', true, 'Real cookie removed; actual server 401 clears prior content and shows session start. Not a 30-day time-expiry test.');
  await api('POST', '/api/demo/sessions', { data: { studentId: 'SYN-STU-01' } }, 201);
  await page.setViewportSize({ width: 360, height: 900 });
  await page.goto(base + '/lab/3d-mirror');
  await page.getByRole('button', { name: '카메라 켜기' }).click();
  await page.waitForFunction(() => document.querySelector('.mirror-stage')?.dataset.camera === 'on');
  await page.evaluate(() => { window.__auditTrack = document.querySelector('video').srcObject.getVideoTracks()[0]; });
  await page.getByRole('button', { name: '카메라 끄기' }).click();
  assert.equal(await page.evaluate(() => window.__auditTrack.readyState), 'ended');
  assert.equal(await page.evaluate(() => document.querySelector('video').srcObject), null);
  record('CAMERA-VIRTUAL-START-STOP', true, 'Chromium fake video device only; track ended and srcObject cleared. Physical webcam not tested.');
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('audit denial', 'NotAllowedError'); }; });
  await page.getByRole('button', { name: '카메라 켜기' }).click();
  await page.getByText('카메라를 사용할 수 없습니다. 2D 카드로 계속 선택할 수 있습니다.').waitFor();
  await page.getByRole('radio', { name: '왼쪽 카드' }).focus();
  await page.keyboard.press('Space');
  await page.getByText('왼쪽 카드 선택됨').waitFor();
  record('CAMERA-MOCK-DENIAL-2D', true, 'Mocked getUserMedia permission denial retained keyboard selection. OS permission denial not tested.');
  await overflow('VIEWPORT-MIRROR-360');
  await page.screenshot({ path: path.join(out, 'mirror-fallback-360.png'), fullPage: true });
} catch (error) {
  record('HARNESS-UNFINISHED', false, { error: error.message, stack: error.stack?.split('\n').slice(0, 3) });
  await page.screenshot({ path: path.join(out, 'stopped-at.png'), fullPage: true }).catch(() => {});
} finally {
  const result = { browserVersion: browser.version(), headless: true, clientDate: '2026-12-18',
    realHttp: true, realSqlite: true, realPdfExtraction: true, realOpenAi: false,
    physicalWebcamTested: false, physicalMobileTested: false, httpsTested: false,
    observations, pageErrors: errors, failures: observations.filter(o => !o.passed).length };
  fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify(result, null, 2));
  await browser.close();
  process.exitCode = result.failures ? 1 : 0;
}
