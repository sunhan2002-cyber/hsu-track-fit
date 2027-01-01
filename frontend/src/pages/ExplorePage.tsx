import { Page } from "../components/Page";
import { ExploreWorkspace } from "../explore/ExploreWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 로드맵 찾기 (학교 요구의 진로로드맵 공유 및 추천). 공개, 검색, 가져오기의 판단은 서버가 하고 화면은 받은 값만 보여 준다. */
export function ExplorePage() {
  return (
    <Page title="로드맵 찾기">
      <RequireSession>{(student, epoch) => <ExploreWorkspace key={`${student.studentId}:${epoch}`} student={student} />}</RequireSession>
    </Page>
  );
}
