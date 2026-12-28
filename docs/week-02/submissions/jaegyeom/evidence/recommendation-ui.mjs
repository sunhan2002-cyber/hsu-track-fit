// 추천 API 연결 확인용(제안 패치). 합성 학생만 쓴다.
import { chromium } from "playwright-core";
import fs from "node:fs";
const [base, brokenBase, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const check = (id, ok, detail) => { results.push({ id, status: ok ? "passed" : "failed", detail }); console.log(ok ? "PASS" : "FAIL", id, JSON.stringify(detail)); };
const COURSES = [
  ["2026-1", "SYN-HIST-101", "합성 교양 글쓰기", 3, "liberal_required", null, "completed"],
  ["2026-1", "SYN-COURSE-02", "소프트웨어 검증 실습", 3, "major_elective", 1, "completed"],
  ["2026-2", "SYN-HIST-201", "합성 전공 기초", 3, "major_basic", 1, "registered"],
  ["2026-2", "SYN-HIST-202", "합성 전공 실습, 2분반", 2, null, null, "registered"],
].map(([term, courseCode, title, credits, category, trackSlot, status]) => ({ term, courseCode, title, credits, category, trackSlot, status }));
async function open(url, student) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 1000 } }); ctx.setDefaultTimeout(5000);
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  const call = async (method, path, data) => (await ctx.request.fetch(url + path, { method, data })).json();
  await call("POST", "/api/demo/sessions", { studentId: student });
  if (student === "SYN-STU-02") await call("PATCH", "/api/history", { expectedVersion: 0, goal: null, interests: [], courses: COURSES, activities: [] });
  const writes = []; page.on("request", (r) => { if (r.method() !== "GET" && r.url().includes("/api/")) writes.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await page.goto(url + "/recommendations"); await page.getByRole("heading", { name: "전공 추천" }).waitFor();
  return { ctx, page, call, writes, errors };
}
{
  const { page, call, writes, errors } = await open(base, "SYN-STU-02");
  const before = await call("GET", "/api/roadmaps");
  const text = await page.locator("main").innerText();
  await page.screenshot({ path: `${out}/recommend-api.png`, fullPage: true });
  check("REC-API-SHOWN", /SYN-BASIC-01|시연 전공기초/.test(text) && !/SYN-COURSE-01/.test(text), { hasRequired: /SYN-BASIC-01|시연 전공기초/.test(text) });
  check("REC-GRADUATION-SHOWN", /부족/.test(text) && /18/.test(text), text.split("\n").filter((l) => /전체|총|부족|잔여|남은/.test(l)).slice(0, 8));
  check("REC-READ-NO-WRITE", writes.length === 0 && JSON.stringify(before) === JSON.stringify(await call("GET", "/api/roadmaps")), { writes });
  const card = page.locator("article").filter({ hasText: /SYN-BASIC-01|시연 전공기초/ }).first();
  console.log("CARD", JSON.stringify(await card.innerText())); console.log("BUTTONS", JSON.stringify(await page.getByRole("button").allInnerTexts()));
  await card.getByRole("button").first().click();
  await page.getByRole("button", { name: "선택 항목 미리보기" }).click();
  console.log("BUTTONS2", JSON.stringify(await page.getByRole("button").allInnerTexts()));
  await page.screenshot({ path: `${out}/preview.png`, fullPage: true });
  check("REC-PREVIEW-NO-WRITE", writes.length === 0, { writes });
  await page.getByRole("button", { name: "미리보기 확인" }).click();
  await page.getByRole("button", { name: /승인/ }).first().waitFor();
  const panel = await page.locator("main").innerText();
  await page.screenshot({ path: `${out}/approval.png`, fullPage: true });
  check("APPROVAL-SHOWS-UNCONFIRMED", /2027-1 개설 미확인/.test(panel) && writes.length === 0, { line: panel.split("\n").filter((l) => /개설/.test(l)).slice(-2) });
  console.log("BUTTONS3", JSON.stringify((await page.getByRole("button").allInnerTexts()).slice(-5)));
  await page.getByRole("button", { name: /승인하고|승인 후|저장/ }).last().dblclick();
  await page.waitForResponse((r) => r.request().method() === "PATCH");
  await page.waitForTimeout(500);
  const after = (await call("GET", "/api/roadmaps"))[0];
  const added = after.items.filter((i) => !before[0].items.some((b) => b.itemId === i.itemId));
  check("APPROVE-SAVES-ONCE", writes.length === 1 && after.version === before[0].version + 1 && added.length === 1 && added[0].courseId === "SYN-BASIC-01" && added[0].term === "2027-1", { writes, version: after.version, added });
  const rec = await call("GET", "/api/recommendations");
  check("REC-AFTER-APPROVAL", rec.courses.length === 0 && rec.basis.roadmapVersion === after.version, { courses: rec.courses.length, basis: rec.basis });
  check("NO-PAGE-ERROR", errors.length === 0, errors);
}
{
  const { page, writes } = await open(brokenBase, "SYN-STU-02");
  const text = await page.locator("main").innerText();
  await page.screenshot({ path: `${out}/engine-failed.png`, fullPage: true });
  check("ENGINE-FAIL-KEEPS-RULES", /SYN-BASIC-01|시연 전공기초/.test(text) && /부족/.test(text), { writes });
}
{
  const { page } = await open(base, "SYN-STU-03");
  const text = await page.locator("main").innerText();
  check("EXCEPTION-NEEDS-REVIEW", /확인 필요/.test(text) && !/충족(?!하)/.test(text.replace(/미충족/g, "")), text.split("\n").filter((l) => /확인 필요/.test(l)).slice(0, 4));
}
await browser.close();
fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 1));
process.exit(results.some((r) => r.status === "failed") ? 1 : 0);
