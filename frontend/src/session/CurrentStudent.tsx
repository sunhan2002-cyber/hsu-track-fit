import { useEffect } from "react";
import { ErrorNotice } from "../components/ErrorNotice";
import { useSession, useSessionResource } from "./SessionProvider";
import { studentText } from "./studentText";

/** 현재 세션 학생의 학적 프로필(GET /api/students/me). 학생이 바뀌면 이전 응답을 버리고 다시 불러온다. */
export function CurrentStudent() {
  const { sessionApi, state, pending, notice, verifyWithServer } = useSession();
  const profile = useSessionResource((signal) => sessionApi.me(signal));

  // 다른 탭이 그사이 학생을 바꾸면 서버는 다른 학생 자료를 줄 수 있다. 그 자료를 지금 학생 것으로 보여 주지 않는다.
  const sessionStudentId = state.status === "active" ? state.student.studentId : null;
  const mismatch = profile.status === "ready" && profile.value.studentId !== sessionStudentId;
  useEffect(() => {
    if (mismatch) verifyWithServer();
  }, [mismatch, verifyWithServer]);

  return (
    <section aria-labelledby="current-student-title" className="current-student">
      <h2 id="current-student-title">{state.status === "active" && !state.student.isSynthetic ? "내 학업 정보" : "현재 가상 학생"}</h2>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {pending === "switch" || profile.status === "idle" ? (
        <p role="status">학생을 전환하는 중…</p>
      ) : profile.status === "loading" ? (
        <p role="status">학적 정보를 불러오는 중…</p>
      ) : profile.status === "error" ? (
        <ErrorNotice title="학적 정보를 불러오지 못했습니다" error={profile.error} onRetry={profile.reload} />
      ) : mismatch ? (
        <p role="status">
          서버의 현재 학생({profile.value.studentId})이 화면 학생과 달라 다시 확인하는 중…{" "}
          <button type="button" onClick={profile.reload}>
            다시 불러오기
          </button>
        </p>
      ) : (
        <>
          {profile.value.demo && (
            <p>
              <b>{profile.value.demo.title}</b> {profile.value.demo.story}
            </p>
          )}
          <dl className="meta" data-testid="student-profile" data-student-id={profile.value.studentId}>
            {!profile.value.demo && (
              <>
                <dt>학생 ID</dt>
                <dd>{profile.value.studentId}</dd>
                <dt>자료 구분</dt>
                <dd>{studentText.kind(profile.value)}</dd>
              </>
            )}
            <dt>입학·학년</dt>
            <dd>
              {studentText.cohort(profile.value)} · {studentText.year(profile.value)}
            </dd>
            <dt>현재 학기</dt>
            <dd>{studentText.term(profile.value)}</dd>
            <dt>단과대학</dt>
            <dd>{studentText.college(profile.value)}</dd>
            <dt>트랙</dt>
            <dd>{studentText.tracks(profile.value)}</dd>
            {!profile.value.demo && (
              <>
                <dt>목표 직무</dt>
                <dd>{studentText.goal(profile.value)}</dd>
              </>
            )}
          </dl>
        </>
      )}
    </section>
  );
}
