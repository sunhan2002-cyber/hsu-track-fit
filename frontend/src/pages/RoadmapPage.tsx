import { usePageTitle } from "../app/usePageTitle";
import { RoadmapWorkspace } from "../roadmap/RoadmapWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 로드맵 (W1R2-GH-03, W2-GH-02). 학점 계산·점검은 김선한 도메인, 저장은 김재겸 API. 화면은 표시·편집만 한다. */
export function RoadmapPage() {
  usePageTitle("로드맵");
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">로드맵</h1>
      <p>2027-1부터 학기별 과목을 추가·수정·삭제하고, 변경 내용을 확인한 뒤 저장합니다. 저장한 version 기준으로 점검 결과를 보여 줍니다.</p>
      <RequireSession>
        {(student, epoch) => <RoadmapWorkspace key={`${student.studentId}:${epoch}`} student={student} />}
      </RequireSession>
    </section>
  );
}
