import { usePageTitle } from "../app/usePageTitle";
import { DocumentsWorkspace } from "../documents/DocumentsWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 학습 자료 (W1R2-GH-05). 파일 검사·보관·추출은 김재겸 서버와 김원광 엔진, 화면은 올리기·상태 표시만 한다. */
export function DocumentsPage() {
  usePageTitle("학습 자료");
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">학습 자료</h1>
      <p>과목별로 PDF를 올리고 본문 추출 결과를 확인합니다. 추출이 끝난 자료에서만 문항 생성을 요청할 수 있습니다.</p>
      <RequireSession>
        {(student, epoch) => <DocumentsWorkspace key={`${student.studentId}:${epoch}`} student={student} />}
      </RequireSession>
    </section>
  );
}
