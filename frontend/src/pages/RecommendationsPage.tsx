import { AskArea } from "../ask/AskArea";
import { RecommendationWorkspace } from "../approval/RecommendationWorkspace";
import { Page } from "../components/Page";
import { RequireSession } from "../session/RequireSession";

/** 추천 (W2-GH-03). 위는 묻고 답하는 상담, 아래는 저장한 이력으로 고른 기본 추천. 승인·저장 연결은 신기훈. */
export function RecommendationsPage() {
  return (
    <Page title="추천">
      <RequireSession>
        {(student, epoch) => (
          <RecommendationWorkspace key={`${student.studentId}:${epoch}`} student={student}>
            <AskArea studentId={student.studentId} />
          </RecommendationWorkspace>
        )}
      </RequireSession>
    </Page>
  );
}
