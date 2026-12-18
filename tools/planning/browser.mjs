// Real application flow. No route interception or fabricated API responses.
import { createRequire } from 'node:module';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const [base, packageDir, executablePath, output, sha] = process.argv.slice(2);
const require = createRequire(path.resolve(packageDir, 'package.json'));
const { chromium } = require('playwright');
await mkdir(path.join(output, 'video'), { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 },
  recordVideo: { dir: path.join(output, 'video'), size: { width: 960, height: 675 } } });
const page = await context.newPage();
page.setDefaultTimeout(12000);
const observations = [];
const responses = [];
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('response', response => {
  const url = new URL(response.url());
  if (url.pathname.startsWith('/api/')) responses.push({ method: response.request().method(), path: url.pathname, status: response.status() });
});
const note = name => observations.push({ name, passed: true });
const check = async (condition, description) => {
  const until = Date.now() + 12000;
  while (Date.now() < until) {
    if (await condition()) return;
    await page.waitForTimeout(50);
  }
  throw new Error(description);
};
const version = async n => check(async () => await page.getByTestId('check-result').getAttribute('data-version') === String(n), `expected check version ${n}`);
const save = async n => {
  await page.getByRole('button', { name: '변경 확인', exact: true }).click();
  await page.getByRole('button', { name: '확인하고 저장', exact: true }).click();
  await version(n);
};
const api = async (pathname, options) => {
  const response = await context.request.fetch(base + pathname, options);
  assert.equal(response.status(), 200, pathname);
  return response.json();
};
const todayHasWarning = async expected => {
  const actions = page.locator('[data-kind="plan_check"]');
  await check(async () => (await actions.count() > 0) === expected, 'today plan warning did not update');
};

try {
  const health = await api('/api/health');
  assert.ok(JSON.stringify(health).includes(sha), 'API must report this checkout SHA');
  await page.goto(base);
  await page.getByRole('radio', { name: /SYN-STU-01/ }).check();
  await page.getByRole('button', { name: '이 학생으로 시작', exact: true }).click();
  await check(async () => (await page.getByTestId('student-profile').getAttribute('data-student-id')) === 'SYN-STU-01', 'student not ready');
  const session = await api('/api/demo/sessions/current');
  assert.equal(session.student.goal, null);
  note('목표 직무 null 가상 학생 실제 세션 시작');
  await page.getByRole('link', { name: '로드맵', exact: true }).first().click();
  await version(1);
  assert.match(await page.getByTestId('planned-credits').innerText(), /6학점/);
  await page.getByTestId('no-issues').waitFor();
  await page.screenshot({ path: path.join(output, '01-baseline.png'), fullPage: true });
  note('실제 DB 초기 계획 6학점·문제 없음');

  await page.getByRole('button', { name: /SYN-COURSE-01.*2027-1 삭제$/ }).click();
  assert.equal((await api('/api/roadmaps'))[0].version, 1, 'editing must not save before approval');
  await save(2);
  assert.match(await page.getByTestId('planned-credits').innerText(), /3학점/);
  await page.locator('[data-code="REQUIRED_COURSE_MISSING"]').waitFor();
  await page.screenshot({ path: path.join(output, '02-missing-required.png'), fullPage: true });
  note('학생 확인 후 저장 version2·3학점·필수 누락 발생');

  await page.getByRole('link', { name: '이번 주 할 일', exact: true }).first().click();
  await todayHasWarning(true);
  assert.equal(await page.getByTestId('top-action-card').getAttribute('data-action-id'), 'SYN-ACTION-01');
  await page.screenshot({ path: path.join(output, '03-today-warning.png'), fullPage: true });
  note('today 실제 API: 고정시계 마감 우선·누락 행동 반영');

  await page.getByRole('link', { name: '로드맵', exact: true }).first().click();
  await version(2);
  const form = page.getByRole('form', { name: '과목 추가' });
  await form.getByRole('combobox', { name: '과목', exact: true }).selectOption('SYN-COURSE-01');
  await form.getByRole('combobox', { name: '학기', exact: true }).fill('2027-1');
  await form.getByRole('button', { name: '편집본에 추가' }).click();
  await save(3);
  await page.getByTestId('no-issues').waitFor();
  assert.match(await page.getByTestId('planned-credits').innerText(), /6학점/);
  await page.getByRole('spinbutton', { name: '남은 학기 수 (선택)' }).fill('0');
  await page.getByRole('button', { name: '이 조건으로 다시 점검' }).click();
  const plans = await api('/api/roadmaps');
  const roadmapId = plans[0].roadmapId;
  const zero = await api(`/api/roadmaps/${roadmapId}/checks`, { method: 'POST', data: { remainingTerms: 0 } });
  assert.equal(zero.progress.averagePerTerm, null);
  await page.screenshot({ path: path.join(output, '04-restored.png'), fullPage: true });
  note('동명 과목을 ID로 복원·version3·6학점·0학기 나눗셈 오류 없음');
  await page.getByRole('link', { name: '이번 주 할 일', exact: true }).first().click();
  await page.getByTestId('top-action-card').waitFor();
  await todayHasWarning(false);
  note('복원 후 today 누락 행동 해소');
  await page.reload();
  await page.getByTestId('top-action-card').waitFor();
  assert.equal((await api(`/api/roadmaps/${roadmapId}`)).version, 3);
  note('새로고침 후 세션·저장 version3 유지');

  // A separate browser context selects the same academic profile but is a new owner.
  const other = await browser.newContext();
  try {
    const started = await other.request.post(base + '/api/demo/sessions', { data: { studentId: 'SYN-STU-01' } });
    assert.equal(started.status(), 201);
    const denied = await other.request.get(base + `/api/roadmaps/${roadmapId}`);
    assert.equal(denied.status(), 404);
    const otherPlans = await (await other.request.get(base + '/api/roadmaps')).json();
    assert.equal(otherPlans[0].version, 1);
    assert.notEqual(otherPlans[0].roadmapId, roadmapId);
  } finally { await other.close(); }
  note('같은 학생을 고른 새 owner는 기존 로드맵 접근 불가');
  await page.goto(base);
  await page.getByRole('radio', { name: /SYN-STU-02/ }).check();
  await page.getByRole('button', { name: '이 학생으로 전환', exact: true }).click();
  await check(async () => (await page.getByTestId('student-profile').getAttribute('data-student-id')) === 'SYN-STU-02', 'student switch failed');
  assert.notEqual((await api('/api/roadmaps'))[0].roadmapId, roadmapId);
  await page.getByRole('radio', { name: /SYN-STU-01/ }).check();
  await page.getByRole('button', { name: '이 학생으로 전환', exact: true }).click();
  await check(async () => (await page.getByTestId('student-profile').getAttribute('data-student-id')) === 'SYN-STU-01', 'student restoration failed');
  const restored = (await api('/api/roadmaps'))[0];
  assert.equal(restored.roadmapId, roadmapId);
  assert.equal(restored.version, 3);
  note('실제 학생 01→02→01 전환 후 로드맵·저장 버전 격리와 복원');
  assert.deepEqual(errors, [], 'uncaught browser errors');
  assert.equal(responses.filter(r => r.status >= 500).length, 0);
  note('실행 중 미처리 JS 오류·API 5xx 없음');
} finally {
  await page.screenshot({ path: path.join(output, 'last-screen.png'), fullPage: true }).catch(() => {});
  const recording = path.relative(output, await page.video().path());
  await context.close();
  await browser.close();
  await writeFile(path.join(output, 'browser-results.json'), JSON.stringify({ commit: sha, recording, observations, responses, errors }, null, 2));
}
console.log(JSON.stringify({ passed: observations.length, commit: sha }));
