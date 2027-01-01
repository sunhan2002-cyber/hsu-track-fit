import { Page } from "../components/Page";
import { HistoryWorkspace } from "../history/HistoryWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 내 이력 (W2-GH-01). 저장·소유자 확인은 김재겸 API, 인정·졸업 판정은 김선한 도메인. 화면은 입력과 확인만 맡는다. */
export function HistoryPage() {
  return (
    <Page title="내 이력">
      <RequireSession>{(student, epoch) => <HistoryWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
  );
}
