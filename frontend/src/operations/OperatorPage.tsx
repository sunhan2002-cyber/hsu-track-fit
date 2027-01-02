import { Fragment, type ReactNode } from "react";
import { Page } from "../components/Page";
import { RequireSession } from "../session/RequireSession";
import { useSession } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";

/** 운영 화면의 틀 (OT의 시스템 관리자 대시보드). 운영자로 정한 계정과 시연에서만 보이고, 서버도 다른 계정의 요청을 막는다. */
export function OperatorPage({ title, children }: { title: string; children(student: Student): ReactNode }) {
  const { state } = useSession();
  const allowed = state.status === "active" && state.operator !== null;
  return (
    <Page title={title}>
      <RequireSession>
        {(student, epoch) => (allowed ? <Fragment key={`${student.studentId}:${epoch}`}>{children(student)}</Fragment> : <p className="empty-box">운영자로 정한 계정만 볼 수 있는 화면입니다.</p>)}
      </RequireSession>
    </Page>
  );
}
