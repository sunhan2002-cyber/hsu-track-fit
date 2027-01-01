import { Page } from "../components/Page";
import { RequireSession } from "../session/RequireSession";
import { TracksWorkspace } from "../tracks/TracksWorkspace";

/** 트랙 조합 추천과 비교 (기획서의 맞춤 전공 추천·트랙 조합 분석). 조건과 학점 계산은 서버가 하고 화면은 보여 주기만 한다. */
export function TracksPage() {
  return (
    <Page title="트랙 조합">
      <RequireSession>{(student, epoch) => <TracksWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
  );
}
