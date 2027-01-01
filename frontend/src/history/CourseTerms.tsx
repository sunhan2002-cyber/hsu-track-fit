import { useState } from "react";
import { courseCategories } from "../roadmap/labels";
import { historyStatuses, labelOf } from "./records";
import { calendarName, creditsOf, groupByTerm, semesterName, termAverage, type TermCourse } from "./terms";

export type TermSummary = { attemptedCredits?: number; earnedCredits?: number; gpa?: number };

/** 수강 과목을 학년·학기별 묶음으로 보여 준다. 학교 조회 미리보기와 마이페이지가 함께 쓴다. */
export function CourseTerms({ courses, summaries = {}, profileYear = null }: {
  courses: readonly TermCourse[];
  /** 학교 화면에 적힌 학기별 집계. 학기 평점이 없으면 학교 산식으로 계산한다(termAverage). */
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
      <div className="term-grid">
        {groups.filter((group) => year === null || group.year === year).reverse().map(({ term, year: level, courses: mine }) => {
          const summary = summaries[term];
          const average = termAverage(mine, summary);
          const registered = creditsOf(mine, "registered");
          return (
            <section key={term} className="term" aria-label={`${level}학년 ${calendarName(term)}`} data-term={term}>
              <header>
                <h3>{level}학년 {semesterName(term)}</h3>
                {average !== null && <span>평점 <b>{average.toFixed(2)}</b></span>}
              </header>
              <p className="sub">
                {calendarName(term)} · {mine.length}과목 · 취득 {summary?.earnedCredits ?? creditsOf(mine, "completed")}학점
                {registered > 0 && ` · 수강 중 ${registered}학점`}
              </p>
              <ul>
                {mine.map((course) => (
                  <li key={course.courseCode}>
                    <span className="row-text">
                      <b>{course.title}</b>
                      <small>
                        {course.category ? labelOf(courseCategories, course.category) : "이수구분 미확인"} · {course.credits}학점 · {course.courseCode}
                      </small>
                    </span>
                    {/* 성적이 있으면 이수한 것이 드러나므로, 그렇지 않은 과목에만 상태를 적는다. */}
                    {(course.status !== "completed" || !course.grade) && <span className="status-chip" data-status={course.status}>{labelOf(historyStatuses, course.status)}</span>}
                    <strong className="grade">{course.grade ?? "—"}</strong>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
