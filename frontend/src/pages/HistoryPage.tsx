import { usePageTitle } from "../app/usePageTitle";
import { HistoryWorkspace } from "../history/HistoryWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 내 이력 (W2-GH-01). 저장·소유자 확인은 김재겸 API, 인정·졸업 판정은 김선한 도메인. 화면은 입력과 확인만 맡는다. */
export function HistoryPage() {
  usePageTitle("내 이력");
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">내 이력</h1>
      <p>수강·이수 과목과 활동을 직접 적거나 CSV로 가져옵니다. 모두 비워 두어도 시작할 수 있고, 확인하고 저장하기 전에는 서버에 보내지 않습니다.</p>
      <RequireSession>{(student, epoch) => <HistoryWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </section>
  );
}
