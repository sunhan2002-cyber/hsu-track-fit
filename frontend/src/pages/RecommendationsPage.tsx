import { usePageTitle } from "../app/usePageTitle";
import { RecommendationWorkspace } from "../approval/RecommendationWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 추천 (W2-GH-03). 후보 선택 화면은 김우영, 승인·저장 연결은 신기훈. */
export function RecommendationsPage() {
  usePageTitle("추천");
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">추천</h1>
      <p>전공·교양·비교과와 진로 후보를 고르고, 바뀌는 내용을 확인한 뒤 승인한 것만 로드맵에 저장합니다.</p>
      <RequireSession>{(student, epoch) => <RecommendationWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </section>
  );
}
