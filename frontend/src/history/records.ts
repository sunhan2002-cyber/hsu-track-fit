import { skillLabels, type HistorySignal, type Skill } from "../features/recommendations/model";
import { courseCategories, isTrackless, safeSourceUrl } from "../roadmap/labels";
import { FIRST_PLAN_TERM } from "../roadmap/terms";

/**
 * 학생 이력의 값과 입력 규칙 (W2-GH-01).
 * 상태·이수구분·트랙 값은 선한 졸업 도메인(domain/planning/graduation.py)과 같은 이름을 쓴다.
 * 학점 합계·인정 여부는 여기서 판단하지 않는다.
 */
export type CourseValue = {
  term: string;
  courseCode: string;
  title: string;
  credits: number;
  /** 이수구분. 모르면 null(미확인)이며 과목 이름으로 추측하지 않는다. */
  category: string | null;
  /** 전공 과목이 속한 학생의 트랙(1·2). 모르면 null. */
  trackSlot: 1 | 2 | null;
  status: string;
};

export type ActivityValue = {
  type: string;
  title: string;
  term: string | null;
  url: string | null;
  summary: string | null;
  /** 학생이 직접 고른 역량과 수준. 고르지 않으면 추천 근거로 쓰지 않는다(제목으로 추측하지 않는다). */
  skill: Skill | null;
  level: HistorySignal["level"] | null;
};

export const historyStatuses: Record<string, string> = {
  completed: "이수",
  registered: "수강 중",
  failed: "미이수",
  cancelled: "취소",
};

export const activityTypes: Record<string, string> = {
  club: "동아리",
  program: "비교과",
  contest: "공모전·대회",
  certificate: "자격증",
  portfolio: "포트폴리오",
};

export const skillLevels: Record<HistorySignal["level"], string> = {
  demonstrated: "활용 경험",
  "needs-practice": "추가 연습 필요",
};

/**
 * 표에 적힌 값인지, 적혀 있으면 그 문구(없으면 받은 값 그대로).
 * 파일에는 `constructor`처럼 모든 객체가 이미 가진 이름도 올 수 있어 `in`이나 `labels[value]`로 찾지 않는다.
 */
export const isCode = (labels: Record<string, string>, value: string) => Object.hasOwn(labels, value);
export const labelOf = (labels: Record<string, string>, value: string) => (isCode(labels, value) ? labels[value] : value);

/** 입력 양식의 값. 직접 입력과 파일 행이 같은 양식·같은 검사를 쓴다. */
export type CourseForm = Record<keyof CourseValue, string>;
export type ActivityForm = Record<keyof ActivityValue, string>;
export type Problems<Form> = Partial<Record<keyof Form, string>>;
export type Parsed<Value, Form> = { value: Value; problems: null } | { value: null; problems: Problems<Form> };

export const emptyCourse: CourseForm = { term: "", courseCode: "", title: "", credits: "", category: "", trackSlot: "", status: "completed" };
export const emptyActivity: ActivityForm = { type: "club", title: "", term: "", url: "", summary: "", skill: "", level: "demonstrated" };

export const courseForm = (value: CourseValue): CourseForm => ({
  ...value,
  credits: String(value.credits),
  category: value.category ?? "",
  trackSlot: value.trackSlot === null ? "" : String(value.trackSlot),
});

export const activityForm = (value: ActivityValue): ActivityForm => ({
  type: value.type,
  title: value.title,
  term: value.term ?? "",
  url: value.url ?? "",
  summary: value.summary ?? "",
  skill: value.skill ?? "",
  level: value.level ?? "demonstrated",
});

/** 이력은 첫 계획 학기 전까지다. 앞으로 들을 과목은 로드맵에 넣는다. */
function historyTermProblem(term: string): string | null {
  if (!/^\d{4}-[12SW]$/.test(term)) return "학기는 2026-1·2026-2, 하계는 2026-S, 동계는 2026-W처럼 적으세요.";
  if (term >= FIRST_PLAN_TERM) return `${FIRST_PLAN_TERM}부터는 이력이 아니라 로드맵에 계획으로 넣으세요.`;
  return null;
}

const result = <Value, Form>(value: Value, problems: Problems<Form>): Parsed<Value, Form> =>
  Object.keys(problems).length === 0 ? { value, problems: null } : { value: null, problems };

export function parseCourse(form: CourseForm): Parsed<CourseValue, CourseForm> {
  const text = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()])) as CourseForm;
  const problems: Problems<CourseForm> = {};
  const termProblem = text.term ? historyTermProblem(text.term) : "학기를 입력하세요.";
  if (termProblem) problems.term = termProblem;
  if (!text.courseCode) problems.courseCode = "과목코드를 입력하세요.";
  else if (/\s/.test(text.courseCode) || text.courseCode.length > 40) problems.courseCode = "과목코드는 띄어쓰기 없이 40자까지 적으세요.";
  if (!text.title) problems.title = "과목명을 입력하세요.";
  else if (text.title.length > 200) problems.title = "과목명은 200자까지 적을 수 있습니다.";
  if (!/^\d{1,2}(\.[05])?$/.test(text.credits)) problems.credits = "학점은 3, 1.5처럼 0.5 단위 숫자로 적으세요.";
  if (text.category && !isCode(courseCategories, text.category)) {
    problems.category = `이수구분은 ${Object.values(courseCategories).join("·")} 중 하나로 적거나 비워 두세요.`;
  }
  if (text.trackSlot && text.trackSlot !== "1" && text.trackSlot !== "2") problems.trackSlot = "트랙은 1 또는 2로 적거나 비워 두세요.";
  else if (text.trackSlot && isTrackless(text.category)) problems.trackSlot = "교양과 일반선택 과목은 트랙을 비워 두세요.";
  if (!isCode(historyStatuses, text.status)) problems.status = `상태는 ${Object.values(historyStatuses).join("·")} 중 하나로 적으세요.`;
  return result(
    {
      term: text.term,
      courseCode: text.courseCode,
      title: text.title,
      credits: Number(text.credits),
      category: text.category || null,
      trackSlot: text.trackSlot ? (Number(text.trackSlot) as 1 | 2) : null,
      status: text.status,
    },
    problems,
  );
}

export function parseActivity(form: ActivityForm): Parsed<ActivityValue, ActivityForm> {
  const problems: Problems<ActivityForm> = {};
  const [title, term, url, summary] = [form.title.trim(), form.term.trim(), form.url.trim(), form.summary.trim()];
  if (!isCode(activityTypes, form.type)) problems.type = "종류를 고르세요.";
  if (!title) problems.title = "이름을 입력하세요.";
  else if (title.length > 200) problems.title = "이름은 200자까지 적을 수 있습니다.";
  const termProblem = term && historyTermProblem(term);
  if (termProblem) problems.term = termProblem;
  // 서버와 같은 규칙: https만, 2000자까지. 띄어쓰기나 대문자 주소는 브라우저가 쓰는 모양으로 바꿔 저장한다.
  const link = safeSourceUrl(url);
  if (url && !link?.startsWith("https://")) problems.url = "링크는 https:// 로 시작하는 주소로 적으세요.";
  else if (link && link.length > 2000) problems.url = "링크는 2000자까지 적을 수 있습니다.";
  if (summary.length > 500) problems.summary = "요약은 500자까지 적을 수 있습니다.";
  if (form.type === "portfolio" && !url && !summary) problems.url = "포트폴리오는 링크나 요약 중 하나를 적으세요.";
  if (form.skill && !isCode(skillLabels, form.skill)) problems.skill = "목록에 있는 역량을 고르세요.";
  return result(
    {
      type: form.type,
      title,
      term: term || null,
      url: link,
      summary: summary || null,
      skill: (form.skill || null) as Skill | null,
      level: form.skill ? (form.level as HistorySignal["level"]) : null,
    },
    problems,
  );
}

/** 같은 과목코드·학기면 같은 이력으로 본다. 다른 학기면 재수강일 수 있어 따로 둔다. */
export const courseKey = (course: Pick<CourseValue, "courseCode" | "term">) => `${course.courseCode.toUpperCase()}|${course.term}`;
export const activityKey = (activity: ActivityValue) => JSON.stringify([activity.type, activity.title.toLowerCase(), activity.term]);

/** 두 값에서 다른 항목을 "학점 3 → 2"처럼 적는다. 같으면 빈 배열. */
export function courseDiff(before: CourseValue, after: CourseValue): string[] {
  const text: [string, (value: CourseValue) => string][] = [
    ["학기", (v) => v.term],
    ["과목코드", (v) => v.courseCode],
    ["과목명", (v) => v.title],
    ["학점", (v) => String(v.credits)],
    ["이수구분", (v) => (v.category ? (courseCategories[v.category] ?? v.category) : "미확인")],
    ["트랙", (v) => (v.trackSlot ? String(v.trackSlot) : "미확인")],
    ["상태", (v) => historyStatuses[v.status] ?? v.status],
  ];
  return text.flatMap(([name, read]) => (read(before) === read(after) ? [] : [`${name} ${read(before)} → ${read(after)}`]));
}

/** 관심 분야: 쉼표로 나눠 적는다. 빈 값과 중복은 뺀다. */
export const parseInterests = (text: string) => [...new Set(text.split(",").map((part) => part.trim()).filter(Boolean))];
export const interestsProblem = (interests: string[]) =>
  interests.length > 50 || interests.some((interest) => interest.length > 100) ? "관심 분야는 하나에 100자, 모두 50개까지 적을 수 있습니다." : null;
