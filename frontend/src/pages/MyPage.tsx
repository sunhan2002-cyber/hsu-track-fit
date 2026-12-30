import { Link } from "react-router";
import { usePageTitle } from "../app/usePageTitle";
import { paths } from "../app/paths";
import { studentChanged } from "../api/client";
import { ErrorNotice } from "../components/ErrorNotice";
import { CourseTerms } from "../history/CourseTerms";
import { GradeAverages } from "../history/GradeAverages";
import { createHistoryApi } from "../history/historyApi";
import { LatestTerm } from "../history/LatestTerm";
import { PointsPanel } from "../history/PointsPanel";
import type { SchoolRecords } from "../history/SchoolRecordsImport";
import { totalsNote, totalsOf } from "../history/schoolTotals";
import { calendarName, CURRENT_TERM } from "../history/terms";
import { RequireSession } from "../session/RequireSession";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { studentText } from "../session/studentText";

/** 마이페이지: 저장된 학적·수강과목·비교과를 읽기만 한다. 고치거나 다시 불러오는 일은 '내 이력'에서 한다. */
export function MyPage() {
  usePageTitle("마이페이지");
  return (
    <section aria-labelledby="page-title" className="my-page">
      <h1 id="page-title">마이페이지</h1>
      <RequireSession>{(student, epoch) => <MyRecords key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </section>
  );
}

function MyRecords({ student }: { student: Student }) {
  const { api } = useSession();
  const data = useSessionResource(async (signal) => {
    const [history, school] = await Promise.all([
      createHistoryApi(api, student.studentId).get(signal),
      api.request<SchoolRecords>("/school-records", { signal }),
    ]);
    if (school.studentId !== student.studentId) throw studentChanged();
    return { history, school };
  });
  if (data.status === "idle" || data.status === "loading") return <p role="status">저장된 기록을 불러오는 중…</p>;
  if (data.status === "error") return <ErrorNotice title="마이페이지를 불러오지 못했습니다" error={data.error} onRetry={data.reload} />;
  const { history, school } = data.value;
  const current = school.status === "ready";
  const summary = current && school.grades ? totalsOf(school.grades) : undefined;
  // 저장된 이력이 기준이다. 성적은 학교 조회 값과 과목·학점·상태가 그대로인 행에만 붙인다.
  const courses = (history?.courses ?? []).map((course) => ({
    ...course,
    grade: school.grades?.courses.find((c) => c.term === course.term && c.courseCode.toUpperCase() === course.courseCode.toUpperCase()
      && c.credits === course.credits && c.status === course.status)?.grade ?? null,
  }));
  const manual = (history?.activities ?? []).filter((activity) => !school.points?.activities?.some((a) => a.url === activity.url));
  const year = typeof student.year === "number" ? student.year : null;
  const importLink = <Link to={paths.history}>내 이력에서 학교 자료 불러오기</Link>;
  return (
    <>
      <section aria-labelledby="my-profile" className="my-section">
        <h2 id="my-profile">학적 정보</h2>
        <dl className="profile-grid">
          <div><dt>학년</dt><dd>{studentText.year(student)}</dd></div>
          <div><dt>입학</dt><dd>{studentText.cohort(student)}</dd></div>
          <div><dt>단과대학</dt><dd>{studentText.college(student)}</dd></div>
          <div><dt>트랙</dt><dd>{studentText.tracks(student)}</dd></div>
        </dl>
        <p className="hint">가입할 때 직접 입력한 값이며 학교 학적과 다를 수 있습니다.</p>
      </section>

      <section aria-labelledby="my-courses" className="my-section">
        <div className="my-heading"><h2 id="my-courses">수강과목 조회</h2><Link to={paths.history}>편집 · 다시 불러오기</Link></div>
        {summary && (
          <dl className="point-tiles" data-testid="grade-summary">
            <div className="main"><dt>평균평점</dt><dd>{summary.gpa.toFixed(2)}<small>/ 4.50</small></dd></div>
            <div><dt>취득 학점</dt><dd>{summary.earnedCredits}<small>{summary.requiredCredits ? `/ ${summary.requiredCredits}학점` : "학점"}</small></dd></div>
            <div><dt>신청 학점</dt><dd>{summary.attemptedCredits ?? "—"}<small>학점</small></dd></div>
          </dl>
        )}
        {summary && <p className="hint">{(school.grades && totalsNote(school.grades)) || "학교 누적성적 조회 기준입니다."} {school.checkedAt?.slice(0, 10)} 불러옴</p>}
        {current && school.grades && (school.grades.latest
          ? school.grades.latest.status !== "graded" && <LatestTerm latest={school.grades.latest} />
          : !school.grades.courses.some((course) => course.term === CURRENT_TERM && course.grade) && (
            <p className="notice" role="status" data-testid="latest-term" data-status="old-import">
              저장된 학교 자료에 {calendarName(CURRENT_TERM)} 확정 성적이 없습니다. {importLink}를 눌러 다시 가져오면 반영됩니다.
            </p>
          ))}
        {school.status === "stale" && <p className="notice" role="status">학교 자료를 불러온 뒤 이력을 고쳤습니다. 누적 평점과 학점을 보려면 다시 불러오세요.</p>}
        <GradeAverages courses={courses} summaries={current ? school.grades?.termSummaries : undefined} official={current ? school.grades?.summary.gpa : undefined} excluded={current ? school.grades?.summaryExcludes : undefined} />
        {courses.length ? <CourseTerms courses={courses} summaries={current ? school.grades?.termSummaries : undefined} profileYear={year} />
          : <p className="empty-box">저장된 수강과목이 없습니다. {importLink}</p>}
      </section>

      <section aria-labelledby="my-points" className="my-section">
        <h2 id="my-points">비교과</h2>
        {school.points ? <PointsPanel points={school.points} required={school.grades?.summary.requiredPoints} />
          : <p className="empty-box">불러온 비교과 기록이 없습니다. {importLink}</p>}
        {manual.length > 0 && <p>직접 적은 활동 {manual.length}개는 <Link to={paths.history}>내 이력</Link>에서 볼 수 있습니다.</p>}
      </section>
    </>
  );
}
