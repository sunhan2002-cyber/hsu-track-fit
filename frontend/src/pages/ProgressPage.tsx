import { Page } from "../components/Page";
import { ProgressWorkspace } from "../progress/ProgressWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 로드맵 현황. 졸업까지의 달성률과, 계획한 과목과 활동을 학기마다 어디까지 했는지 본다. */
export function ProgressPage() {
  return (
    <Page title="로드맵 현황">
      <RequireSession>{(student, epoch) => <ProgressWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
  );
}
