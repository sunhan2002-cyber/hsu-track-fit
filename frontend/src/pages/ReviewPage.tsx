import { Page } from "../components/Page";
import { ReviewWorkspace } from "../review/ReviewWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 학기 돌아보기. 이수한 과목의 소감을 남기고, 결과와 소감이 추천과 트랙 비교를 어떻게 바꾸는지 본다. */
export function ReviewPage() {
  return (
    <Page title="학기 돌아보기">
      <RequireSession>{(student, epoch) => <ReviewWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
  );
}
