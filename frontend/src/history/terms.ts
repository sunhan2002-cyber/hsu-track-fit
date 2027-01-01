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

/** 성적이 확정된 가장 최근 정규학기. 서버 config.CURRENT_TERM과 같다. */
export const CURRENT_TERM = "2026-2";

const ORDER = "1S2W";
const NAMES: Record<string, string> = { "1": "1학기", S: "하계 계절학기", "2": "2학기", W: "동계 계절학기" };

/** 학기 순서: 1학기, 하계, 2학기, 동계. */
export const compareTerms = (a: string, b: string) => a.slice(0, 4).localeCompare(b.slice(0, 4)) || ORDER.indexOf(a[5]!) - ORDER.indexOf(b[5]!);
export const isRegular = (term: string) => term[5] === "1" || term[5] === "2";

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

/** 한성대 「시험 및 성적평가」의 등급별 평점(2026-12-30 확인, https://www.hansung.ac.kr/hansung/6231/subview.do). */
const GRADE_POINTS: Record<string, number> = { "A+": 4.5, A0: 4, "B+": 3.5, B0: 3, "C+": 2.5, C0: 2, "D+": 1.5, D0: 1, F: 0 };
/** 평점이 없는 등급. 학교 안내에 P 처리 기준은 없어, 계산한 누적 평점을 학교 값과 대조해 화면에 알린다. */
const NO_POINT = new Set(["P", "PASS", "S", "NP", "N", "U"]);

/**
 * 평점평균 = (평점 × 학점)의 합 ÷ 신청 학점. F는 0점으로 넣고, 소수 둘째 자리 아래는 반올림하지 않고 버린다.
 * 성적이 없는 과목은 빼고 셈하며, 모르는 등급이 하나라도 있으면 계산하지 않는다(null).
 */
export function gradeAverage(courses: readonly TermCourse[]): number | null {
  let credits = 0;
  let total = 0;
  for (const course of courses) {
    const grade = course.grade?.toUpperCase();
    if (course.status === "cancelled" || course.status === "registered" || (grade && NO_POINT.has(grade))) continue;
    const point = grade === undefined ? undefined : GRADE_POINTS[grade];
    if (point === undefined) return null;
    credits += course.credits;
    total += point * course.credits;
  }
  return credits > 0 ? Math.floor((total / credits) * 100 + 1e-6) / 100 : null;
}

/** 학기 평점. 학교 화면에 적힌 값을 먼저 쓴다. P 과목뿐이거나 성적이 나오기 전인 학기에 학교가 적는 0.00은 평점으로 보지 않는다. */
export const termAverage = (courses: readonly TermCourse[], summary?: { gpa?: number }) => summary?.gpa || gradeAverage(courses);
