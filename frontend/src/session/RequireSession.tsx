import { demoMode } from "./demoMode";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useSession } from "./SessionProvider";
import type { Student } from "./sessionApi";

/**
 * 세션 학생이 있어야 하는 화면을 감싼다. 세션이 없거나 확인에 실패하면 화면 자료를 요청하지 않는다.
 * children은 학생·epoch를 받는다. 호출하는 쪽은 `key`에 둘을 넣어 학생이 바뀌면 화면 상태(편집본 등)를 새로 시작한다.
 */
export function RequireSession({ children }: { children: (student: Student, epoch: number) => ReactNode }) {
  const { state, pending, epoch, retry, notice } = useSession();
  if (state.status === "checking") return <p role="status">세션 확인 중…</p>;
  if (state.status === "error") {
    return <ErrorNotice title="세션을 확인하지 못했습니다" error={state.error} onRetry={retry} />;
  }
  if (state.status === "none") {
    return (
      <div className={state.expired ? "error-notice" : "notice"} role={state.expired ? "alert" : "status"}>
        <p>{state.expired ? "세션이 만료되었거나 끝났습니다." : demoMode() ? "아직 가상 학생 세션이 없습니다." : "로그인이 필요합니다."}</p>
        <p>
          <Link to={paths.home}>{demoMode() ? "시작 화면에서 가상 학생 고르기" : "로그인 화면으로 이동"}</Link>
        </p>
      </div>
    );
  }
  if (pending) return <p role="status">학생을 전환하는 중…</p>;
  return (
    <>
      {/* 다른 탭 전환 등으로 서버 학생에 다시 맞췄을 때, 이 화면에서도 이유를 알 수 있게 한다. */}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {children(state.student, epoch)}
    </>
  );
}
