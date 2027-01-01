import { skillLabels } from "../features/recommendations/model";
import { activityTypes, labelOf } from "../history/records";
import { semesterName } from "../history/terms";
import { credits, plainDay } from "../roadmap/labels";
import { termName } from "../roadmap/terms";
import type { DoneActivity, Entry, Portfolio, TermCredits } from "./portfolioApi";

/* 포트폴리오의 글. 화면과 인쇄, 글 복사가 같은 말을 쓴다. 기록에 없는 성과나 능력을 적지 않는다. */

/** 종이에만 적는 것. 저장하거나 서버로 보내지 않는다. */
export type Person = { name: string; contact: string };
/** 이수 과목을 어디까지 실을지. */
export type CourseScope = "all" | "major" | "none";
export type Choices = { scope: CourseScope; activities: boolean };

export const groupNames = { major: "전공", general: "교양", other: "그 밖" } as const;
export const yearTerm = ({ term, year }: TermCredits) => `${year}학년 ${semesterName(term)}`;
export const pt = (value: number) => `${value.toLocaleString("ko-KR")}pt`;
export const termCredits = ({ major, general, other }: TermCredits) => major + general + other;

const monthText = (month: number) => `${String(month).slice(0, 4)}년 ${Number(String(month).slice(4))}월`;
/** 이름 아래에 적는 한 줄. */
export function aboutText({ student: { tracks, year, graduationMonth } }: Portfolio): string {
  return [tracks.map(({ name }) => name).join(", "), year && `${year}학년`, graduationMonth && `${monthText(graduationMonth)} 졸업 예정`].filter(Boolean).join(" · ");
}

export function tiles(sheet: Portfolio): { label: string; value: string; unit: string }[] {
  const major = sheet.terms.reduce((sum, term) => sum + term.major, 0);
  return [
    ...(sheet.earnedCredits > 0 ? [{ label: "취득 학점", value: String(sheet.earnedCredits), unit: "학점" }] : []),
    ...(major > 0 ? [{ label: "전공", value: String(major), unit: "학점" }] : []),
    ...(sheet.gpa === null ? [] : [{ label: "평균평점", value: sheet.gpa.toFixed(2), unit: "/ 4.50" }]),
    ...(sheet.points && sheet.points.recognized > 0 ? [{ label: "비교과 졸업 인정", value: sheet.points.recognized.toLocaleString("ko-KR"), unit: "pt" }] : []),
    ...(sheet.activities.length > 0 ? [{ label: "활동과 자격", value: String(sheet.activities.length), unit: "개" }] : []),
  ];
}

export const activityWhen = ({ date, term }: Pick<DoneActivity, "date" | "term">) => (date ? `${date.slice(0, 4)}년 ${Number(date.slice(5, 7))}월` : term ? termName(term) : "");
/** 활동 이름 옆에 작게 적는 것. */
export const activityNote = (activity: DoneActivity) =>
  [labelOf(activityTypes, activity.type), activityWhen(activity), activity.points && pt(activity.points)].filter(Boolean).join(" · ");

/** 학기마다의 과목. 실을 과목이 없는 학기는 뺀다. */
export function courseRows({ terms, courses }: Portfolio, scope: CourseScope): { term: string; credits: string; text: string }[] {
  if (scope === "none") return [];
  return terms.flatMap((term) => {
    const mine = courses.filter((course) => course.term === term.term && (scope === "all" || course.group === "major"));
    if (mine.length === 0) return [];
    const text = mine.map(({ title, grade }) => (grade ? `${title} (${grade})` : title)).join(", ");
    return [{ term: yearTerm(term), credits: credits(mine.reduce((sum, course) => sum + course.credits, 0)), text }];
  });
}

const SHOWN = 4;
const basisText = (basis: string) => (basis.endsWith("%") ? `평가의 ${basis}` : basis);
/** 역량마다 그것을 다룬 과목과 활동. 트랙의 역량은 학교가 안내하는 말 그대로다. */
export function skillRows({ student, skills }: Portfolio): { name: string; lines: string[] }[] {
  return [
    ...student.tracks.filter((track) => track.skills.length > 0).map(({ name, skills: taught }) => ({ name, lines: [taught.join(", ")] })),
    ...skills.map(({ skill, courses, activities }) => {
      const shown = courses.slice(0, SHOWN).map(({ title, basis }) => `${title}(${basisText(basis)})`).join(", ");
      const more = courses.length > SHOWN ? ` 외 ${courses.length - SHOWN}과목` : "";
      return { name: skillLabels[skill], lines: [...(shown ? [`수업: ${shown}${more}`] : []), ...(activities.length > 0 ? [`활동: ${activities.join(", ")}`] : [])] };
    }),
  ];
}

/** 경험의 출처. 이력에서 없어졌으면 null이고, 그 경험은 종이와 복사에 싣지 않는다. */
export function entryNote(entry: Entry, { courses, activities }: Portfolio): string | null {
  const course = courses.find(({ key }) => key === entry.key);
  if (course) return [termName(course.term), "수업", course.fromSchool ? "학교 성적 기록" : "직접 적은 기록"].join(" · ");
  const activity = activities.find(({ key }) => key === entry.key);
  return activity ? [activityNote(activity), activity.fromSchool ? "학교 비교과 기록" : "직접 적은 기록"].join(" · ") : null;
}

/** 어디에서 온 기록인지 한 줄. */
export function sourceText({ courses, activities, checkedAt }: Portfolio): string {
  const all = [...courses, ...activities];
  const school = all.filter(({ fromSchool }) => fromSchool).length;
  if (school === 0) return "이수 과목과 활동은 직접 적은 기록입니다.";
  const from = `${checkedAt ? `${plainDay(checkedAt)}에 학교 화면에서 불러온` : "학교"} 기록`;
  return school === all.length ? `이수 과목과 활동은 모두 ${from}입니다.` : `이수 과목과 활동 ${all.length}개 가운데 ${school}개는 ${from}이고, 나머지는 직접 적었습니다.`;
}

/** 자기소개서나 메일에 붙여 넣을 글. */
export function portfolioText(sheet: Portfolio, { name, contact }: Person, { scope, activities }: Choices): string {
  const part = (title: string, lines: readonly string[]) => (lines.length > 0 ? [`■ ${title}`, ...lines, ""] : []);
  const rows = courseRows(sheet, scope);
  return [
    ...[name.trim(), contact.trim(), aboutText(sheet), sheet.goal && `목표: ${sheet.goal}`, sheet.interests.length > 0 && `관심 분야: ${sheet.interests.join(", ")}`].filter((line): line is string => Boolean(line)),
    "",
    ...part("소개", sheet.intro ? [sheet.intro] : []),
    ...part("대표 경험", sheet.entries.flatMap((entry) => {
      const note = entryNote(entry, sheet);
      return note === null ? [] : [`- ${entry.title} (${note})`, ...(entry.text ? [entry.text] : [])];
    })),
    ...part("이수 결과", [
      tiles(sheet).map(({ label, value, unit }) => `${label} ${value}${unit.startsWith("/") ? " " : ""}${unit}`).join(", "),
      ...sheet.terms.map((term) => `- ${yearTerm(term)} ${credits(termCredits(term))}${term.gpa === null ? "" : `, 평점 ${term.gpa.toFixed(2)}`}`),
    ]),
    ...part("역량과 근거", skillRows(sheet).map(({ name: skill, lines }) => [`- ${skill}`, ...lines].join("\n  "))),
    ...part("활동과 자격", activities ? sheet.activities.map((activity) => `- ${activity.title} (${activityNote(activity)})${activity.summary ? `: ${activity.summary}` : ""}`) : []),
    ...part(scope === "major" ? "전공 과목" : "이수 과목", rows.map(({ term, credits: amount, text }) => `- ${term} ${amount}: ${text}`)),
    sourceText(sheet),
  ].join("\n");
}
