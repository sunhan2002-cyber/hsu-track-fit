import { usePageTitle } from "../app/usePageTitle";
import { EclassWeek } from "../eclass/EclassWeek";
import { TodayWorkspace } from "../roadmap/TodayWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 이번 주 할 일 (W1R2-GH-04). 우선순위·준비량 계산은 김선한 도메인. 화면은 서버 결과를 표시만 한다. */
export function TodayPage() {
  usePageTitle("이번 주 할 일");
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">이번 주 할 일</h1>
      <p>수강 중인 과목의 강의 영상·과제·퀴즈·출결과, 저장한 로드맵에서 할 일을 함께 보여 줍니다.</p>
      <RequireSession>
        {(student, epoch) => (
          <div key={`${student.studentId}:${epoch}`}>
            <EclassWeek />
            <section className="my-section" aria-label="로드맵 기준 할 일">
              <TodayWorkspace />
            </section>
          </div>
        )}
      </RequireSession>
    </section>
  );
}
