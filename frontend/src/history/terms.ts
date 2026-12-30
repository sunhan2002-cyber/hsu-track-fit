/** 이수 학기를 학년·학기로 묶는다. 학기 값은 `YYYY-1`·`YYYY-S`(하계)·`YYYY-2`·`YYYY-W`(동계)다. */
export type TermCourse = {
  term: string;
  courseCode: string;
  title: string;
  credits: number;
  category?: string | null;
  status: string;
  grade?: string | null;
};
export type TermGroup<C extends TermCourse = TermCourse> = { term: string; year: number; courses: C[] };

const ORDER = "1S2W";
const NAMES: Record<string, string> = { "1": "1학기", S: "하계 계절학기", "2": "2학기", W: "동계 계절학기" };

const compareTerms = (a: string, b: string) => a.slice(0, 4).localeCompare(b.slice(0, 4)) || ORDER.indexOf(a[5]!) - ORDER.indexOf(b[5]!);
const isRegular = (term: string) => term[5] === "1" || term[5] === "2";

export const semesterName = (term: string) => NAMES[term[5]!] ?? term;
export const calendarName = (term: string) => `${term.slice(0, 4)}학년도 ${semesterName(term)}`;

/**
 * 학년은 학교가 과목마다 주는 값이 아니라, 수강한 정규학기를 두 학기씩 센 값이다. 그래서 휴학한 해는 세지 않는다.
 * 계절학기는 바로 앞 정규학기의 학년에 넣는다. 편입처럼 1학년부터 다니지 않은 경우는 알 수 없다.
 */
export function groupByTerm<C extends TermCourse>(courses: readonly C[]): TermGroup<C>[] {
  const terms = [...new Set(courses.map((course) => course.term))].sort(compareTerms);
  let regular = 0;
  return terms.map((term) => {
    const mine = courses.filter((course) => course.term === term);
    // 모두 취소한 학기는 다닌 학기로 세지 않는다.
    if (isRegular(term) && mine.some((course) => course.status !== "cancelled")) regular += 1;
    return { term, year: Math.max(1, Math.ceil(regular / 2)), courses: mine };
  });
}

export const creditsOf = (courses: readonly TermCourse[], status: string) =>
  courses.filter((course) => course.status === status).reduce((sum, course) => sum + course.credits, 0);
