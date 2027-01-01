import type { Advice, Question } from "./advice";

/**
 * 지난 상담. 서버에는 질문을 저장하지 않으므로 이 브라우저에만 학생별로 최근 몇 개를 두고, 로그아웃하면 지운다.
 * 답을 함께 두어 다시 열 때 AI를 새로 부르지 않는다.
 */
export type PastAsk = { question: Question; advice: Advice; at: string };

const PREFIX = "trackfit.asked:";
const LIMIT = 5;
const isPast = (value: unknown): value is PastAsk => {
  const { question, advice, at } = (value ?? {}) as Partial<PastAsk>;
  return typeof at === "string" && typeof question?.text === "string" && Array.isArray(question.goals) && typeof advice?.summary === "string" && Array.isArray(advice.picks);
};

export function readPast(studentId: string): PastAsk[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PREFIX + studentId) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isPast) : [];
  } catch {
    return []; // 저장소를 쓸 수 없거나 값이 깨졌으면 없는 것으로 본다
  }
}

const key = ({ text, goals, focus }: Question) => JSON.stringify([text.trim(), [...goals].sort(), focus]);

/** 새 상담을 맨 앞에 넣는다. 같은 질문은 새 답으로 바꾼다. */
export function addPast(studentId: string, ask: PastAsk): PastAsk[] {
  const next = [ask, ...readPast(studentId).filter((other) => key(other.question) !== key(ask.question))].slice(0, LIMIT);
  try {
    localStorage.setItem(PREFIX + studentId, JSON.stringify(next));
  } catch {
    // 저장하지 못해도 이번 상담은 화면에 그대로 있다
  }
  return next;
}

export function forgetPast() {
  try {
    for (const name of Object.keys(localStorage)) if (name.startsWith(PREFIX)) localStorage.removeItem(name);
  } catch {
    // 저장소를 쓸 수 없으면 지울 것도 없다
  }
}
