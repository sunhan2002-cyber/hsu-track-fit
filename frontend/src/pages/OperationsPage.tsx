import { Page } from "../components/Page";
import { OperationsWorkspace } from "../operations/OperationsWorkspace";
import { RequireSession } from "../session/RequireSession";
import { useSession } from "../session/SessionProvider";

/** 운영 현황 (OT의 시스템 관리자 대시보드). 운영자로 정한 계정과 시연에서만 보이고, 서버도 다른 계정의 요청을 막는다. */
export function OperationsPage() {
  const { state } = useSession();
  const allowed = state.status === "active" && state.operator !== null;
  return (
    <Page title="운영 현황">
      <RequireSession>
        {(student, epoch) => (allowed ? <OperationsWorkspace key={`${student.studentId}:${epoch}`} /> : <p className="empty-box">운영자로 정한 계정만 볼 수 있는 화면입니다.</p>)}
      </RequireSession>
    </Page>
  );
}
