// Additional real UI integration probes. Explicit fake model; no API response stubs.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

export async function learningFlow({ page, context, base, api, record, out }) {
  async function pollDocument(filename, expectedStatus) {
    for (let n = 0; n < 150; n++) {
      const docs = await api('GET', '/api/documents');
      const found = docs.find(d => d.filename === filename);
      if (found?.status === expectedStatus) return found;
      await page.waitForTimeout(150);
    }
    throw new Error(`document ${filename} never reached ${expectedStatus}`);
  }
  async function upload(filename, course, fixture) {
    const form = page.getByRole('form', { name: 'PDF 올리기' });
    await form.getByRole('combobox', { name: '과목', exact: true }).selectOption(course);
    await form.getByLabel('PDF 파일', { exact: true }).setInputFiles({ name: filename, mimeType: 'application/pdf', buffer: fs.readFileSync(path.resolve('fixtures/week-01/pdf', fixture)) });
    await form.getByRole('button', { name: '올리기', exact: true }).click();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('link', { name: '학습 자료', exact: true }).click();
  await upload('AUDIT-BAD.pdf', 'SYN-COURSE-01', 'invalid/damaged.pdf');
  const bad = await pollDocument('AUDIT-BAD.pdf', 'failed');
  await page.getByRole('button', { name: 'AUDIT-BAD.pdf 본문 보기·문항 만들기' }).click();
  await page.getByTestId('document-panel').waitFor();
  assert.equal(await page.getByRole('button', { name: /고른 .*쪽으로 문항 만들기 요청/ }).count(), 0);
  record('GH-UPLOAD-DAMAGED-NO-GENERATION', true, { status: bad.status, failureCode: bad.failureCode, realUploadUI: true });
  await page.getByRole('button', { name: '닫기', exact: true }).click();

  await upload('AUDIT-STRUCTURES.pdf', 'SYN-COURSE-01', 'structures.pdf');
  const document = await pollDocument('AUDIT-STRUCTURES.pdf', 'ready');
  assert.equal(document.courseId, 'SYN-COURSE-01');
  await upload('AUDIT-TESTING.pdf', 'SYN-COURSE-02', 'testing.pdf');
  const second = await pollDocument('AUDIT-TESTING.pdf', 'ready');
  assert.equal(second.courseId, 'SYN-COURSE-02');
  assert.notEqual(second.documentId, document.documentId);
  record('GH-UPLOAD-TWO-COURSES-AFTER-ERROR', true, 'Two actual UI uploads after damaged PDF: distinct document IDs and matching course IDs, both ready.');
  await page.getByRole('button', { name: 'AUDIT-STRUCTURES.pdf 본문 보기·문항 만들기' }).click();
  await page.getByTestId('document-panel').getByRole('checkbox').first().check();
  await page.getByRole('button', { name: /고른 1쪽으로 문항 만들기 요청/ }).click();
  await page.getByTestId('generation-requested').waitFor();
  const reviewLink = page.getByRole('link', { name: '문항 검수 화면', exact: true });
  const href = await reviewLink.getAttribute('href');
  assert.equal(new URL(href, base).searchParams.get('documentId'), document.documentId);
  await reviewLink.click();
  await page.getByRole('button', { name: '생성 문항 목록 갱신' }).click({ timeout: 25000 });
  const quests = await api('GET', `/api/documents/${document.documentId}/quests`);
  assert.equal(quests.length, 3);
  const quest = quests[0];
  await page.getByRole('combobox', { name: '검수 문항', exact: true }).selectOption(quest.questId);
  record('GH-DOCUMENT-TO-QUEST-LINK-GENERATION', true, 'UI document→fake generation job→review link preserves document/course and refreshes 3 drafts.');

  const draft = page.getByRole('textbox', { name: '문제', exact: true });
  const draftValue = '같은 학생 창 복귀에도 보존해야 할 문장';
  await draft.fill(draftValue);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(500);
  await draft.waitFor();
  const afterDraft = await draft.inputValue();
  record('INTEGRATION-SAME-SESSION-FOCUS-DRAFT', afterDraft === draftValue, {
    expected: draftValue, actual: afterDraft, sessionChanged: false, method: 'Explicit browser focus event, same server cookie/profile. No product changes.' });
  await page.screenshot({ path: path.join(out, 'same-session-focus-draft.png'), fullPage: true });
  if (afterDraft !== quest.prompt) {
    await draft.fill(quest.prompt);
  }
  await page.getByRole('button', { name: '문항 승인', exact: true }).click();
  await page.getByText('문항을 승인했습니다. 풀이에서 확인할 수 있습니다.').waitFor();
  await page.getByRole('button', { name: '풀이', exact: true }).click();
  const radio = page.getByRole('radio', { name: '선지 a', exact: true });
  await radio.check();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(500);
  await radio.waitFor();
  const afterSelected = await radio.isChecked();
  record('INTEGRATION-SAME-SESSION-FOCUS-SELECTION', afterSelected, { expected: true, actual: afterSelected, method: 'Same-session focus while selected; selection must remain.' });
  await page.screenshot({ path: path.join(out, 'same-session-focus-selection.png'), fullPage: true });
  await radio.check();
  await page.getByRole('button', { name: '답안 제출', exact: true }).click();
  await page.getByRole('link', { name: '채점 결과 보기' }).click();
  await page.getByText('정답입니다.', { exact: true }).waitFor();
  const attempts = await api('GET', '/api/attempts');
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].courseId, document.courseId);
  assert.equal(attempts[0].documentId, document.documentId);
  record('GH-UPLOAD-TO-RESULT-SAME-APP-FAKE', true, 'Actual UI upload→generation→review→approve→click→server result in one app, fake model explicitly.');

  const savedPlan = (await api('GET', '/api/roadmaps'))[0];
  // File IPC requests the supervising Python runner to stop/relaunch the actual backend.
  fs.writeFileSync(path.join(process.env.AUDIT_DATA_DIR, 'restart.request'), 'restart actual server');
  for (let n = 0; n < 200 && !fs.existsSync(path.join(process.env.AUDIT_DATA_DIR, 'restart.done')); n++) await page.waitForTimeout(100);
  assert.ok(fs.existsSync(path.join(process.env.AUDIT_DATA_DIR, 'restart.done')), 'restart acknowledgement missing');
  assert.deepEqual(await api('GET', '/api/attempts'), attempts);
  assert.deepEqual((await api('GET', '/api/roadmaps'))[0], savedPlan);
  await page.reload();
  await page.getByText('정답입니다.', { exact: true }).waitFor();
  record('JG-GH-ACTUAL-PROCESS-RESTART', true, 'Supervisor stopped/restarted uvicorn against same disk DB; cookie/roadmap/attempt snapshot and result UI persist. Completed jobs only.');
}
