import type { TermSummary } from "./CourseTerms";
import { GpaLine, termAverages } from "./GpaLine";
import { creditsOf, gradeAverage, groupByTerm, semesterName, termAverage, type TermCourse } from "./terms";

const text = (value: number | null) => (value === null ? "—" : value.toFixed(2));

/** 학년·학기별 평균 성적. 학교 화면에 적힌 학기 평점이 있으면 그 값을 쓰고, 없으면 학교 산식으로 계산한다. */
export function GradeAverages({ courses, summaries = {}, official, excluded, as: Heading = "h3" }: {
  courses: readonly TermCourse[];
  summaries?: Record<string, TermSummary>;
  /** 학교가 준 누적 평균평점. 계산이 맞는지 대조하는 데만 쓴다. */
  official?: number;
  /** 학교 누적 평점에 아직 들어가지 않은 학기. 대조할 때 이 학기를 뺀다. */
  excluded?: string;
  /** 놓인 곳에 맞는 제목 단계. */
  as?: "h2" | "h3";
}) {
  const groups = groupByTerm(courses);
  if (!groups.some((group) => gradeAverage(group.courses) !== null)) return null;
  const years = [...new Set(groups.map((group) => group.year))];
  const overall = gradeAverage(courses.filter((course) => course.term !== excluded));
  return (
    <section className="grade-averages" aria-labelledby="grade-averages" data-testid="grade-averages">
      <Heading id="grade-averages">학년·학기별 평균 성적</Heading>
      <GpaLine points={termAverages(courses, summaries)} />
      <div className="average-grid">
        {years.map((year) => {
          const mine = groups.filter((group) => group.year === year);
          return (
            <section key={year} aria-label={`${year}학년 평균 성적`}>
              <header><strong>{year}학년</strong><span>평균 <b>{text(gradeAverage(mine.flatMap((group) => group.courses)))}</b></span></header>
              <ul>
                {mine.map(({ term, courses: taken }) => {
                  const average = termAverage(taken, summaries[term]);
                  return (
                    <li key={term}>
                      <span>{semesterName(term)}</span>
                      <b>{text(average)}</b>
                      {creditsOf(taken, "registered") > 0 && <small>{average === null ? "성적 나오기 전" : "성적이 나온 과목만"}</small>}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="hint">
        4.50 만점이며 P 과목과 성적이 없는 과목은 뺐습니다. 불러온 성적으로 계산했고, 학교 화면에 학기 평점이 있으면 그 값을 씁니다.
        {official !== undefined && overall !== null && (Math.abs(official - overall) < 0.005
          ? ` ${excluded ? "학교 누적 평점과 같은 학기까지" : "전체를"} 같은 방식으로 계산하면 학교 누적 평점과 일치합니다.`
          : ` 전체를 같은 방식으로 계산하면 ${text(overall)}로 학교 누적 평점 ${text(official)}와 다르니 참고용으로 보세요. 재수강 과목이 있으면 다를 수 있습니다.`)}
      </p>
    </section>
  );
}
