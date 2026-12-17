import { usePageTitle } from "../app/usePageTitle";
import { TodayWorkspace } from "../roadmap/TodayWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 이번 주 할 일 (W1R2-GH-04). 우선순위·준비량 계산은 김선한 도메인. 화면은 서버 결과를 표시만 한다. */
export function TodayPage() {
  usePageTitle("이번 주 할 일");
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">이번 주 할 일</h1>
      <p>가장 최근에 저장한 로드맵을 기준으로, 먼저 할 일과 나중에 할 일, 계획 문제, 비교과 준비량을 보여 줍니다.</p>
      <RequireSession>{(student, epoch) => <TodayWorkspace key={`${student.studentId}:${epoch}`} />}</RequireSession>
    </section>
  );
}
