import { Page } from "../components/Page";
import { InterestTest } from "../interests/InterestTest";
import { RequireSession } from "../session/RequireSession";

/** 진로 검사 (공모전 안내의 진로적성 검사로 전공 추천). 끌리는 일로 트랙을 찾으며 적성을 점수로 매기지 않는다. */
export function InterestsPage() {
  return (
    <Page title="진로 검사">
      <RequireSession>{(student, epoch) => <InterestTest key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
  );
}
