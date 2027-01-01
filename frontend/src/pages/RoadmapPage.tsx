import { Page } from "../components/Page";
import { RoadmapWorkspace } from "../roadmap/RoadmapWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 로드맵 (W1R2-GH-03, W2-GH-02). 학점 계산·점검은 김선한 도메인, 저장은 김재겸 API. 화면은 표시·편집만 한다. */
export function RoadmapPage() {
  return (
    <Page title="로드맵">
      <RequireSession>
        {(student, epoch) => <RoadmapWorkspace key={`${student.studentId}:${epoch}`} student={student} />}
      </RequireSession>
    </Page>
  );
}
