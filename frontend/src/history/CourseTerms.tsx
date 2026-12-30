import { useState } from "react";
import { courseCategories } from "../roadmap/labels";
import { historyStatuses, labelOf } from "./records";
import { calendarName, creditsOf, gradeAverage, groupByTerm, semesterName, type TermCourse } from "./terms";

export type TermSummary = { attemptedCredits?: number; earnedCredits?: number; gpa?: number };

/** 수강 과목을 학년·학기별 묶음으로 보여 준다. 학교 조회 미리보기와 마이페이지가 함께 쓴다. */
export function CourseTerms({ courses, summaries = {}, profileYear = null }: {
  courses: readonly TermCourse[];
  /** 학교 화면에 적힌 학기별 집계. 학기 평점이 없으면 학교 산식으로 계산한다(gradeAverage). */
  summaries?: Record<string, TermSummary>;
  /** 학생이 가입할 때 고른 학년. */
  profileYear?: number | null;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const groups = groupByTerm(courses);
  const years = [...new Set(groups.map((group) => group.year))];
  const year = picked !== null && years.includes(picked) ? picked : null;
  const last = years.at(-1);
  return (
    <div className="course-terms" data-testid="course-terms">
      {years.length > 1 && (
        <div className="year-filter" role="group" aria-label="학년 선택">
          {[null, ...years].map((value) => (
            <button key={value ?? "all"} type="button" aria-pressed={year === value} onClick={() => setPicked(value)}>
              {value === null ? "전체" : `${value}학년`}
            </button>
          ))}
        </div>
      )}
      <p className="hint">
        학년은 수강한 정규학기 수로 계산했습니다.
        {profileYear !== null && last !== undefined && last !== profileYear && ` 가입할 때 고른 ${profileYear}학년과 다릅니다. 편입·휴학 등이 있으면 학년도와 학기를 기준으로 보세요.`}
      </p>
      {groups.filter((group) => year === null || group.year === year).map(({ term, year: level, courses: mine }) => {
        const summary = summaries[term];
        const average = summary?.gpa ?? gradeAverage(mine);
        const registered = creditsOf(mine, "registered");
        return (
          <section key={term} className="term-card" aria-label={`${level}학년 ${calendarName(term)}`} data-term={term}>
            <header>
              <h3><strong>{level}학년 {semesterName(term)}</strong><span>{calendarName(term)}</span></h3>
              <p>
                {mine.length}과목 · 취득 {summary?.earnedCredits ?? creditsOf(mine, "completed")}학점
                {registered > 0 && ` · 수강 중 ${registered}학점`}
                {average !== null && <> · 평점 <b>{average.toFixed(2)}</b></>}
              </p>
            </header>
            <table className="term-table">
              <thead><tr><th scope="col">이수구분</th><th scope="col">과목</th><th scope="col">학점</th><th scope="col">성적</th><th scope="col">상태</th></tr></thead>
              <tbody>
                {mine.map((course) => (
                  <tr key={course.courseCode}>
                    <td>{course.category ? labelOf(courseCategories, course.category) : "미확인"}</td>
                    <td><b>{course.title}</b><small data-category={course.category ? labelOf(courseCategories, course.category) : "이수구분 미확인"}>{course.courseCode}</small></td>
                    <td>{course.credits}</td>
                    <td className="grade">{course.grade ?? "—"}</td>
                    <td><span className="status-chip" data-status={course.status}>{labelOf(historyStatuses, course.status)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
