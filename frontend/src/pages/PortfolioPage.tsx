import { Page } from "../components/Page";
import { PortfolioWorkspace } from "../portfolio/PortfolioWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 포트폴리오. 학기마다의 이수 결과와 활동, 학생이 고른 경험을 그림과 글로 모아 인쇄하거나 글로 복사한다. */
export function PortfolioPage() {
  return (
    <Page title="포트폴리오">
      <RequireSession>{(student, epoch) => <PortfolioWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
  );
}
