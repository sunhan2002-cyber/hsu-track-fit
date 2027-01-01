import { semesterName } from "../history/terms";

/**
 * 학기 값 규칙 (W2-GH-02).
 * 서버 도메인은 YYYY-1·YYYY-2만 받는다(계절학기 미지원). "2027-1부터 계획"은 서버에 없는 규칙이라 화면이 먼저 막는다.
 */

/** 새 계획을 시작할 수 있는 첫 학기. 이보다 앞선 학기의 과목·활동은 '내 이력'에 적는다. */
export const FIRST_PLAN_TERM = "2027-1";

const TERM = /^\d{4}-[12]$/;
export const isTerm = (value: string) => TERM.test(value);

/** 화면에 크게 적는 학기 이름. 예: 2027-1 → 2027년 1학기, 2026-S → 2026년 하계 계절학기 */
export const termName = (term: string) => (/^\d{4}-[12SW]$/.test(term) ? `${term.slice(0, 4)}년 ${semesterName(term)}` : term);

/** 계획에 쓸 수 없는 학기면 이유를, 쓸 수 있으면 null을 돌려준다. */
export function planTermError(value: string): string | null {
  const term = value.trim();
  if (!term) return "학기를 입력하세요.";
  if (!isTerm(term)) return `'${term}'은(는) 쓸 수 없는 학기입니다. 2027-1, 2027-2처럼 입력하세요.`;
  if (term < FIRST_PLAN_TERM) return `${FIRST_PLAN_TERM}부터 계획할 수 있습니다. 지난 학기 과목은 '내 이력'에 적으세요.`;
  return null;
}

const nextTerm = (term: string) =>
  term.endsWith("1") ? `${term.slice(0, 4)}-2` : `${Number(term.slice(0, 4)) + 1}-1`;

/** 입력 편의를 위한 학기 후보. 학생 현재 학기의 다음 학기부터, 단 첫 계획 학기보다 앞서지 않게 한다. */
export function termSuggestions(currentTerm: string | null | undefined, count = 8): string[] {
  const next = currentTerm && isTerm(currentTerm) ? nextTerm(currentTerm) : FIRST_PLAN_TERM;
  const result = [next < FIRST_PLAN_TERM ? FIRST_PLAN_TERM : next];
  while (result.length < count) result.push(nextTerm(result[result.length - 1]));
  return result;
}
