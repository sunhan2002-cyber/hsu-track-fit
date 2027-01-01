import { creditsOf, groupByTerm, semesterName, termAverage, type TermCourse } from "../history/terms";
import { usePlan } from "../plan/PlanProvider";

const NAMES = 6;
const shortTerm = (term: string) => (/[12]$/.test(term) ? term : `${term.slice(0, 4)} ${semesterName(term).slice(0, 2)}`);

/** 지금까지 들은 과목. 학교에서 불러온 성적이 있으면 그 학기의 평점도 적는다. */
export function PastTerms() {
  const records = usePlan()?.records;
  const grades = records?.school?.status === "ready" ? records.school.grades : null;
  const courses: readonly TermCourse[] = grades?.courses ?? records?.history?.courses ?? [];
  const groups = groupByTerm(courses.filter((course) => course.status !== "cancelled")).reverse();
  if (groups.length === 0) return null;
  return (
    <section aria-labelledby="past-terms">
      <h2 id="past-terms">지금까지 들은 과목</h2>
      <ul className="ledger" data-testid="past-terms">
        {groups.map(({ term, courses: taken }) => {
          const studying = creditsOf(taken, "registered") > 0;
          const average = termAverage(taken, grades?.termSummaries?.[term]);
          const names = taken.slice(0, NAMES).map((course) => course.title).join(", ");
          return (
            <li key={term} data-now={studying || undefined}>
              <b>{shortTerm(term)}</b>
              <span>{taken.length > NAMES ? `${names} 외 ${taken.length - NAMES}과목` : names}</span>
              <span className="sub">{studying ? "수강 중" : average === null ? `${creditsOf(taken, "completed")}학점` : `평점 ${average.toFixed(2)}`}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
