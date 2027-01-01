import type { CourseCandidate, Program } from "../features/recommendations/model";

/**
 * 추천 질문과 답 (`POST /advice`).
 * 서버가 먼저 규칙으로 후보를 추린 뒤 짧은 목록만 AI에 한 번 보낸다. 'AI 없이 바로 찾기'는 규칙 순서만 쓴다.
 */
export const conditions = {
  easy: "평가 부담이 적은 과목",
  no_exam: "시험 비중이 낮은 과목",
  light_work: "과제·발표가 적은 과목",
  presentation: "발표를 키우는 과목",
  writing: "글쓰기를 키우는 과목",
  research: "자료 조사를 키우는 과목",
  collaboration: "협업을 키우는 과목",
  portfolio: "포트폴리오를 만드는 과목",
};
export type Goal = keyof typeof conditions;
export const areas = { any: "전체", major: "전공", general: "교양·일반선택", program: "비교과" };
export type Area = keyof typeof areas;
export const MAX_GOALS = 5;

export type Question = { text: string; goals: readonly Goal[]; focus: Area };
/** 물어볼 만큼 적었는지. 글이 짧아도 조건을 골랐으면 된다. */
export const isReady = ({ text, goals }: Question) => text.trim().length >= 2 || goals.length > 0;
/** 질문을 한 줄로. 적은 말이 없으면 고른 조건이 질문이 된다. */
export const questionText = ({ text, goals, focus }: Question) =>
  [text.trim(), ...goals.map((goal) => conditions[goal]), ...(focus === "any" ? [] : [areas[focus]])].filter(Boolean).join(" · ");

export type AdviceCourse = CourseCandidate & { credits: number; category: string | null; otherTrack: boolean; evaluation: string | null };
export type AdvicePick =
  | { type: "course"; reason: string; course: AdviceCourse; program: null }
  | { type: "program"; reason: string; program: Program; course: null };
export type Advice = {
  mode: "ai" | "cached" | "rules";
  summary: string;
  notice: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  remainingToday: number;
  candidates: number;
  evaluationNote: string | null;
  picks: AdvicePick[];
};

/** 강의계획서 평가 비율 문장에서 시험 비중만. 자료가 없으면 null이며 0으로 보이지 않게 한다. */
export function examShare(evaluation: string | null): number | null {
  const found = /시험 (\d+)%/.exec(evaluation ?? "");
  return found ? Number(found[1]) : null;
}

/** 같은 질문에 조건 하나만 더해 다시 찾는 단추들. */
export function followUps(question: Question): { label: string; question: Question }[] {
  const add = (goal: Goal, label: string) =>
    question.goals.includes(goal) || question.goals.length >= MAX_GOALS || question.focus === "program" ? [] : [{ label, question: { ...question, goals: [...question.goals, goal] } }];
  const only = (focus: Area, label: string) => (question.focus === focus ? [] : [{ label, question: { ...question, focus } }]);
  return [
    ...add("no_exam", "시험 비중이 낮은 것만"),
    ...add("light_work", "과제·발표가 적은 것만"),
    ...only("major", "전공에서만"),
    ...only("general", "교양에서만"),
    ...only("program", "비교과에서만"),
    // 글에 범위가 적혀 있으면 서버가 그 범위만 찾으므로 '전체에서'를 권하지 않는다.
    ...(/전공|교양|비교과/.test(question.text) ? [] : only("any", "전체에서")),
  ].slice(0, 4);
}
