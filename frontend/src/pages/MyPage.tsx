import { Link } from "react-router";
import { paths } from "../app/paths";
import { studentChanged } from "../api/client";
import { ErrorNotice } from "../components/ErrorNotice";
import { Icon } from "../components/Icon";
import { Page, useHeadline } from "../components/Page";
import { CourseTerms } from "../history/CourseTerms";
import { termAverages } from "../history/GpaLine";
import { GradeAverages } from "../history/GradeAverages";
import { createHistoryApi, type History } from "../history/historyApi";
import { LatestTerm } from "../history/LatestTerm";
import { PointsPanel } from "../history/PointsPanel";
import type { SchoolRecords } from "../history/SchoolRecordsImport";
import { totalsNote, totalsOf } from "../history/schoolTotals";
import { calendarName, CURRENT_TERM } from "../history/terms";
import { ACADEMICS_ID } from "../roadmap/AcademicsForm";
import { termName } from "../roadmap/terms";
import { canEditAcademics, ownsProfile } from "../session/academics";
import { RequireSession } from "../session/RequireSession";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { studentText } from "../session/studentText";

/** 마이페이지: 저장된 학적·수강과목·비교과를 읽기만 한다. 고치거나 다시 불러오는 일은 '내 이력'에서 한다. */
export function MyPage() {
  return (
    <Page title="마이페이지">
      <RequireSession>{(student, epoch) => <MyRecords key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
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
  return <Records student={student} {...data.value} />;
}

function Records({ student, history, school }: { student: Student; history: History | null; school: SchoolRecords }) {
  const current = school.status === "ready";
  const grades = current ? school.grades : null;
  const summary = grades ? totalsOf(grades) : undefined;
  // 저장된 이력이 기준이다. 성적은 학교 조회 값과 과목·학점·상태가 그대로인 행에만 붙인다.
  const courses = (history?.courses ?? []).map((course) => ({
    ...course,
    grade: school.grades?.courses.find((c) => c.term === course.term && c.courseCode.toUpperCase() === course.courseCode.toUpperCase()
      && c.credits === course.credits && c.status === course.status)?.grade ?? null,
  }));
  const manual = (history?.activities ?? []).filter((activity) => !school.points?.activities?.some((a) => a.url === activity.url));
  const year = typeof student.year === "number" ? student.year : null;
  useHeadline(headline(termAverages(courses, grades?.termSummaries).map(({ average }) => average), summary?.gpa));
  const importLink = <Link to={paths.history}>내 이력에서 학교 자료 불러오기</Link>;
  return (
    <>
      <div className="section-head">
        {summary ? (
          <p className="sub" data-testid="grade-summary">
            평균평점 <b>{summary.gpa.toFixed(2)}</b> / 4.50 · 취득 <b>{summary.earnedCredits}</b>
            {summary.requiredCredits ? ` / ${summary.requiredCredits}학점` : "학점"}
            {summary.attemptedCredits !== undefined && ` · 신청 ${summary.attemptedCredits}학점`}
            {school.checkedAt && ` · ${school.checkedAt.slice(0, 10)} 불러옴`}
          </p>
        ) : (
          <p className="sub">{school.checkedAt ? `학교 자료를 ${school.checkedAt.slice(0, 10)}에 불러왔습니다.` : "학교 자료를 불러오면 성적과 비교과가 여기에 보입니다."}</p>
        )}
        <Link className="button" to={paths.history}>
          <Icon name="refresh" size={18} /> {school.checkedAt ? "학교 자료 다시 불러오기" : "학교 자료 불러오기"}
        </Link>
      </div>

      {grades && (grades.latest
        ? grades.latest.status !== "graded" && <LatestTerm latest={grades.latest} />
        : !grades.courses.some((course) => course.term === CURRENT_TERM && course.grade) && (
          <p className="notice" role="status" data-testid="latest-term" data-status="old-import">
            저장된 학교 자료에 {calendarName(CURRENT_TERM)} 확정 성적이 없습니다. {importLink}를 눌러 다시 가져오면 반영됩니다.
          </p>
        ))}
      {school.status === "stale" && <p className="notice" role="status">학교 자료를 불러온 뒤 이력을 고쳤습니다. 누적 평점과 학점을 보려면 다시 불러오세요.</p>}
      <GradeAverages as="h2" courses={courses} summaries={grades?.termSummaries} official={grades?.summary.gpa} excluded={grades?.summaryExcludes} />
      {grades && <p className="hint">{totalsNote(grades) || "평균평점과 취득 학점은 학교 누적성적 조회 기준입니다."}</p>}

      <section aria-labelledby="my-courses">
        <header className="section-head">
          <h2 id="my-courses">학기별 과목</h2>
          <p>
            <Link to={paths.review}>과목 소감 남기기</Link> · <Link to={paths.history}>과목 고치기</Link>
          </p>
        </header>
        {courses.length ? <CourseTerms courses={courses} summaries={grades?.termSummaries} profileYear={year} />
          : <p className="empty-box">저장된 수강과목이 없습니다. {importLink}</p>}
      </section>

      <section aria-labelledby="my-points">
        <h2 id="my-points">비교과</h2>
        {school.points ? <PointsPanel points={school.points} required={school.grades?.summary.requiredPoints} />
          : <p className="empty-box">불러온 비교과 기록이 없습니다. {importLink}</p>}
        {manual.length > 0 && <p>직접 적은 활동 {manual.length}개는 <Link to={paths.history}>내 이력</Link>에서 볼 수 있습니다.</p>}
      </section>

      <section aria-labelledby="my-profile">
        <h2 id="my-profile">학적 정보</h2>
        <dl className="profile-grid">
          <div><dt>학년</dt><dd>{studentText.year(student)}</dd></div>
          <div><dt>입학</dt><dd>{studentText.cohort(student)}</dd></div>
          <div><dt>현재 학기</dt><dd>{termName(studentText.term(student))}</dd></div>
          <div><dt>단과대학</dt><dd>{studentText.college(student)}</dd></div>
          <div><dt>트랙</dt><dd>{studentText.tracks(student)}</dd></div>
          <div><dt>목표 직무</dt><dd>{history?.goal ?? studentText.goal(student)}</dd></div>
          {canEditAcademics(student) && (
            <>
              <div><dt>신입·편입</dt><dd>{studentText.admission(student)}</dd></div>
              <div><dt>졸업요건 예외</dt><dd>{studentText.exception(student)}</dd></div>
              <div><dt>졸업 예정</dt><dd>{studentText.graduation(student)}</dd></div>
            </>
          )}
        </dl>
        <p className="hint">
          직접 입력한 값이며 학교 학적과 다를 수 있습니다. 목표 직무는 <Link to={paths.history}>내 이력</Link>에서
          {ownsProfile(student) && <>, 트랙은 <Link to={paths.tracks}>트랙 조합</Link>에서</>}
          {canEditAcademics(student) && <>, 입학 연도와 졸업 점검에 쓰는 값은 <Link to={`${paths.roadmap}#${ACADEMICS_ID}`}>로드맵의 졸업 점검</Link>에서</>} 바꿀 수 있습니다.
        </p>
        {!student.isSynthetic && <p className="hint">서비스를 운영하는 사람에게는 학생들의 로드맵과 화면 사용을 모아 센 수만 보이고, 이름, 아이디, 성적은 보이지 않습니다.</p>}
      </section>
    </>
  );
}

/** 성적에서 바로 알 수 있는 사실만 한 문장으로 적는다. 내려간 학기를 굳이 머리에 적지 않는다. */
function headline(averages: readonly number[], total: number | undefined): string | null {
  const risen = averages.length > 1 ? Math.round((averages.at(-1)! - averages[0]!) * 100) / 100 : 0;
  if (risen > 0) return `첫 학기보다 ${risen.toFixed(2)}점 올랐어요`;
  return total === undefined ? null : `지금까지 평균 ${total.toFixed(2)}점을 받았어요`;
}
