import type { TermSummary } from "./CourseTerms";
import { creditsOf, gradeAverage, groupByTerm, isRegular, semesterName, type TermCourse } from "./terms";

export type TermAverage = { term: string; year: number; average: number };

/** 정규학기마다의 평균평점. 학교 화면에 적힌 학기 평점이 있으면 그 값을 쓰고, 성적이 덜 나온 학기와 계절학기는 뺀다. */
export function termAverages(courses: readonly TermCourse[], summaries: Record<string, TermSummary> = {}): TermAverage[] {
  return groupByTerm(courses).flatMap(({ term, year, courses: mine }) => {
    const average = summaries[term]?.gpa || (creditsOf(mine, "registered") > 0 ? null : gradeAverage(mine));
    return isRegular(term) && average !== null ? [{ term, year, average }] : [];
  });
}

const LEFT = 6;
const RIGHT = 94;
/** 이보다 학기가 많으면 첫 학기와 마지막 학기에만 값을 적고, 나머지는 가리키거나 초점이 갔을 때 보인다. */
const LABELED = 8;

/** 학기별 평균평점 꺾은선. 같은 값이 바로 아래 학년별 목록에도 있다. 학기가 둘 이상일 때만 그린다. */
export function GpaLine({ points }: { points: readonly TermAverage[] }) {
  if (points.length < 2) return null;
  const values = points.map(({ average }) => average);
  const min = Math.min(...values);
  const max = Math.max(...values);
  // 차이가 아주 작은 학기들이 크게 오르내린 것처럼 보이지 않게 위아래로 여유를 둔다.
  const room = Math.max(0.15, (max - min) * 0.15);
  const x = (index: number) => LEFT + (index * (RIGHT - LEFT)) / (points.length - 1);
  const y = (value: number) => ((max + room - value) / (max - min + room * 2)) * 100;
  return (
    <div className="gpa" data-dense={points.length > LABELED || undefined}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={points.map(({ average }, index) => `${x(index)},${y(average)}`).join(" ")} fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      <ol aria-label="학기별 평균평점">
        {points.map(({ term, year, average }, index) => (
          <li key={term} style={{ left: `${x(index)}%` }} tabIndex={points.length > LABELED ? 0 : undefined}>
            <span className="sr-only">
              {year}학년 {semesterName(term)}
            </span>
            <b style={{ top: `${y(average)}%` }}>{average.toFixed(2)}</b>
            <i style={{ top: `${y(average)}%` }} aria-hidden="true" />
            <span aria-hidden="true">
              {year}-{term[5]}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
