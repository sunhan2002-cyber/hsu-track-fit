import { compareTerms } from "../history/terms";
import { activityKindLabel, activityName, areaAmount, courseCategories, credits, issueStatusLabel, issueText, itemStatusLabel, oneLine, plainDay } from "../roadmap/labels";
import { isAfter, termName } from "../roadmap/terms";
import type { Sheet, SheetArea, SheetCourse, TakenCourse } from "./consultationApi";

/* 상담 자료의 글. 화면과 인쇄, 글 복사가 같은 말을 쓴다. 모르는 값은 0이나 빈칸이 아니라 모른다고 적는다. */

/** 한 장에 늘어놓는 문제의 수. 나머지는 몇 개인지만 적는다. */
export const SHOWN_ISSUES = 8;

const monthText = (month: number) => `${String(month).slice(0, 4)}년 ${Number(String(month).slice(4))}월`;

export function aboutRows({ student, goal, interests }: Sheet): [label: string, value: string][] {
  const { tracks, year, term, cohortYear, graduationMonth, isSynthetic } = student;
  const now = [year && `${year}학년`, term && termName(term)].filter(Boolean).join(" · ");
  return [
    ["트랙", tracks.map((name, index) => `제${index + 1}트랙 ${name}`).join(", ") || (isSynthetic ? "시연용 가상 학생이라 없음" : "아직 고르지 않음")],
    ["학년과 학기", now || "확인 필요"],
    ["적용 학번", cohortYear === null ? "확인 필요" : `${cohortYear}학번`],
    ["졸업 예정", graduationMonth === null ? "확인 필요" : monthText(graduationMonth)],
    ["목표", goal ?? "아직 적지 않음"],
    ...(interests.length > 0 ? [["관심 분야", interests.join(", ")] as [string, string]] : []),
  ];
}

/** 기준이 숫자로 정해진 영역. 나머지는 앱이 판정하지 못하므로 이름만 따로 적는다. */
export const counted = ({ areas }: Sheet) => areas.filter(({ minimum }) => minimum !== null);
export const unjudged = ({ areas }: Sheet) => areas.filter(({ minimum }) => minimum === null).map(({ label }) => label);
export const lacking = ({ projectedRemaining, metric }: SheetArea) => (projectedRemaining === 0 ? "없음" : areaAmount(projectedRemaining, metric));

export function courseText({ title, credits: amount, category, trackSlot }: SheetCourse, ...more: (string | null)[]): string {
  const kind = [trackSlot && `${trackSlot}트랙`, category && (courseCategories[category] ?? category)].filter(Boolean).join(" ");
  return `${title} (${[kind, credits(amount), ...more].filter(Boolean).join(", ")})`;
}

export const planTitle = ({ plan }: Sheet) => plan && `${plan.isMain ? "대표 계획" : "계획"} '${plan.name}'`;

export function planRows({ plan }: Sheet): { term: string; credits: string; text: string }[] {
  return (plan?.terms ?? []).map(({ term, credits: amount, courses, activities }) => ({
    term: termName(term),
    credits: isAfter(term) ? "" : credits(amount),
    text: [...courses.map((course) => courseText(course)), ...activities.map(({ kind, title, points }) => (kind === "after" ? oneLine(title) : `${activityKindLabel(kind)}: ${activityName(title, points)}`))].join(", "),
  }));
}

const takenText = (course: TakenCourse) => courseText(course, course.status === "completed" ? null : itemStatusLabel(course.status), course.grade);
/** 들은 과목을 학기별로. 학점은 이수한 과목만 더한다. */
export function recordRows({ record }: Sheet): { term: string; credits: string; text: string }[] {
  return [...new Set(record.courses.map(({ term }) => term))].sort(compareTerms).map((term) => {
    const mine = record.courses.filter((course) => course.term === term);
    return {
      term: termName(term),
      credits: credits(mine.filter(({ status }) => status === "completed").reduce((sum, course) => sum + course.credits, 0)),
      text: mine.map(takenText).join(", "),
    };
  });
}

export function earnedText({ record: { courses, earnedCredits, fromSchool, gpa } }: Sheet): string {
  if (!fromSchool && courses.length === 0) return "앱에 적은 이수 내역이 없습니다.";
  return `취득 ${credits(earnedCredits)}(${fromSchool ? "학교 성적 화면의 값" : "적은 이력을 더한 값"})${gpa === null ? "" : `, 평균평점 ${gpa.toFixed(2)}`}`;
}

/** 직접 적은 과목처럼 취득 학점에는 있는데 졸업 영역에는 없는 학점. 표의 숫자가 작은 까닭을 알린다. */
export const unconfirmedText = ({ record: { unconfirmedCredits } }: Sheet) =>
  unconfirmedCredits > 0 ? `이 가운데 ${credits(unconfirmedCredits)}은 학교 기록으로 확인하지 못해 아래 학점에 넣지 않았습니다.` : null;

export const sourceDate = (date: string | null) => (date === null ? "날짜 없음" : plainDay(date));

/** 메일이나 메신저에 붙여 넣을 글. */
export function sheetText(sheet: Sheet, questions: readonly string[], withCourses: boolean): string {
  const { plan, issues, record, sources } = sheet;
  const part = (title: string, lines: readonly string[]) => (lines.length > 0 ? [`■ ${title}`, ...lines, ""] : []);
  const rows = (list: readonly { term: string; credits: string; text: string }[]) => list.map(({ term, credits: amount, text }) => `- ${[term, amount].filter(Boolean).join(" ")}: ${text}`);
  const open = unjudged(sheet);
  const unconfirmed = unconfirmedText(sheet);
  return [
    `상담 자료 (${plainDay(sheet.asOf)})`,
    ...aboutRows(sheet).map(([label, value]) => `${label}: ${value}`),
    "",
    ...part("확인할 질문", questions.map((question, index) => `${index + 1}. ${question}`)),
    ...part("현재 이수와 모자란 요건", [
      earnedText(sheet) + (unconfirmed ? `. ${unconfirmed}` : ""),
      ...counted(sheet).map((area) => `- ${area.label}: 기준 ${areaAmount(area.minimum, area.metric)}, 확인된 이수 ${areaAmount(area.confirmed, area.metric)}, 계획까지 ${areaAmount(area.projected, area.metric)}, 모자람 ${lacking(area)}`),
      ...(open.length > 0 ? [`- 학과에서 확인할 항목: ${open.join(", ")}`] : []),
    ]),
    ...(plan ? part(`${planTitle(sheet)} ${credits(plan.plannedCredits)}`, rows(planRows(sheet))) : []),
    ...part("계획에서 확인할 문제", [
      ...issues.slice(0, SHOWN_ISSUES).map(({ message, status }) => `- [${issueStatusLabel(status)}] ${issueText(message)}`),
      ...(issues.length > SHOWN_ISSUES ? [`- 이 밖에 ${issues.length - SHOWN_ISSUES}개`] : []),
    ]),
    ...(withCourses ? part("이수 과목", [...rows(recordRows(sheet)), ...(record.activities.length > 0 ? [`- 활동: ${record.activities.map(({ title }) => title).join(", ")}`] : [])]) : []),
    ...part("자료 기준일", sources.map(({ label, date }) => `- ${label} (${sourceDate(date)})`)),
    "졸업 판정이 아닌 상담 참고 자료입니다. 최종 확인은 학과와 학사 공지에서 합니다.",
  ].join("\n");
}
