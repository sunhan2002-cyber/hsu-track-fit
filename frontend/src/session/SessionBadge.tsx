import { Link } from "react-router";
import { paths } from "../app/paths";
import { useSession } from "./SessionProvider";

/** 머리글의 현재 세션 표시. 어느 화면에서든 지금 누구의 자료를 보는지 알 수 있게 한다. */
export function SessionBadge() {
  const { state, pending } = useSession();
  const text =
    pending === "switch"
      ? "학생 전환 중…"
      : state.status === "checking"
        ? "세션 확인 중…"
        : state.status === "active"
          ? state.student.demo ? `${state.student.year}학년 학생 (가상)` : state.student.isSynthetic ? `학생 ${state.student.studentId} (가상)` : `${state.student.username ?? "내 계정"}`
          : state.status === "none"
            ? state.expired
              ? "세션 만료 — 다시 시작"
              : "세션 없음 — 시작하기"
            : "세션 확인 실패";
  return (
    <p className="session-badge" aria-live="polite">
      <Link to={paths.home} data-session-status={state.status}>
        {text}
      </Link>
    </p>
  );
}
