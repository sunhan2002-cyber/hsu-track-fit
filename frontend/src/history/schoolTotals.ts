import { calendarName } from "./terms";

/** 학교 누적 화면에 적힌 값. */
export type SchoolTotals = { earnedCredits: number; gpa: number; attemptedCredits?: number; requiredCredits?: number; requiredPoints?: number };
/** 누적 화면에 아직 없는 최근 학기를 더해 서버가 계산한 값. 재수강이 있거나 산식이 학교 값과 맞지 않으면 gpa가 null이다. */
export type LatestTotals = { term: string; earnedCredits: number; attemptedCredits?: number; gpa: number | null };
type Grades = { summary: SchoolTotals; combined?: LatestTotals };

/** 화면에 쓸 합계. 최근 학기를 더한 계산값이 있으면 그 값을 쓴다. */
export const totalsOf = ({ summary, combined }: Grades): SchoolTotals =>
  combined ? { ...summary, ...combined, gpa: combined.gpa ?? summary.gpa } : summary;

/** 합계에 최근 학기를 어떻게 더했는지 알리는 문장. 더한 것이 없으면 빈 글자다. */
export function totalsNote({ summary, combined }: Grades): string {
  if (!combined) return "";
  const name = calendarName(combined.term);
  return combined.gpa === null
    ? `취득 학점은 학교 누적 화면 값 ${summary.earnedCredits}학점에 ${name}를 더해 계산했습니다. 평균평점은 재수강 등으로 정확히 계산할 수 없어 ${name}를 뺀 학교 값입니다.`
    : `학교 누적 화면 값(취득 ${summary.earnedCredits}학점 · 평균평점 ${summary.gpa.toFixed(2)})에 ${name} 성적을 더해 계산했습니다. 학교가 최종 확정하면 다시 불러오세요.`;
}
