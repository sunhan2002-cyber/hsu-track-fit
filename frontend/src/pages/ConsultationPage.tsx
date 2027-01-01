import { Page } from "../components/Page";
import { ConsultationWorkspace } from "../consultation/ConsultationWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 상담 자료. 계획, 이수 현황, 부족 요건, 확인할 질문, 자료 기준일을 한 장에 모아 인쇄하거나 글로 복사한다. */
export function ConsultationPage() {
  return (
    <Page title="상담 자료">
      <RequireSession>{(student, epoch) => <ConsultationWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
  );
}
