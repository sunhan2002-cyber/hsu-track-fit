import { Page } from "../components/Page";
import { DocumentsWorkspace } from "../documents/DocumentsWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 학습 자료 (W1R2-GH-05). 파일 검사·보관·추출은 김재겸 서버와 김원광 엔진, 화면은 올리기·상태 표시만 한다. */
export function DocumentsPage() {
  return (
    <Page title="학습 자료">
      <RequireSession>
        {(student, epoch) => <DocumentsWorkspace key={`${student.studentId}:${epoch}`} student={student} />}
      </RequireSession>
    </Page>
  );
}
