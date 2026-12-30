import { useState } from "react";
import { AccountPanel, LogoutButton } from "../session/AccountPanel";
import { SignupSchoolStep } from "../session/SignupSchoolStep";
import { demoMode } from "../session/demoMode";
import { AcademicDashboard } from "../components/AcademicDashboard";
import { Link } from "react-router";
import { paths } from "../app/paths";
import { usePageTitle } from "../app/usePageTitle";
import { ErrorNotice } from "../components/ErrorNotice";
import { CurrentStudent } from "../session/CurrentStudent";
import { useSession } from "../session/SessionProvider";
import { StudentPicker } from "../session/StudentPicker";

const serviceFlow = [
  { to: paths.home, label: "계정으로 시작 (목표 직무 없이도 시작)" },
  { to: paths.history, label: "수강·이수 과목과 활동 이력 적기 (비워 두어도 됩니다)" },
  { to: paths.recommendations, label: "전공·교양·비교과·진로 추천에서 고르고 승인" },
  { to: paths.roadmap, label: "2027-1부터 학기별 로드맵 편집과 서버 저장" },
  { to: paths.today, label: "계획 문제와 이번 주 할 일 확인" },
  { to: paths.documents, label: "같은 과목의 PDF 업로드" },
  { to: paths.quests, label: "AI 문항 검수·승인 후 클릭 풀이" },
  { to: paths.results, label: "결과 저장과 새로고침 후 복원" },
];

/** 시작 화면: 가상 학생 세션 시작·복원·전환 (W1R2-GH-02). */
export function HomePage() {
  usePageTitle("시작하기");
  const { state, retry } = useSession();
  const demo = demoMode();
  const active = state.status === "active" && (!state.student.isSynthetic || demo);

  // 방금 가입한 계정에만 학교 자료 불러오기 단계를 보여 준다. 새로고침하거나 다른 계정이면 바로 홈이다.
  const [signedUp, setSignedUp] = useState<string | null>(null);
  if (active && state.status === "active" && state.student.studentId === signedUp) {
    return (
      <section aria-labelledby="page-title" className="home-page signup-import">
        <h1 id="page-title" className="sr-only">회원가입</h1>
        <SignupSchoolStep studentId={signedUp} onDone={() => setSignedUp(null)} />
      </section>
    );
  }

  return (
    <section aria-labelledby="page-title" className={active ? "home-page" : "login-page"}>
      <h1 id="page-title" className="sr-only">시작하기</h1>
      {!active && <div className="login-story"><span className="eyebrow">HANSUNG UNIVERSITY</span><h2>나의 선택이 <br />더 나은 선택으로 !</h2><p>수업과 경험을 연결하는 나만의 진로 로드맵</p><div className="mascot-crop"><img src="/brand/ssangsang-friends.png" alt="한성대학교 공식 캐릭터 상상부기와 친구들" /></div><span className="login-story-caption">트랙 fit</span></div>}
      {active && <AcademicDashboard />}
      <div className={active ? "home-account portal-panel" : "login-form-panel"}>
      {!active && <header className="login-panel-title"><span>트랙 <b>fit</b></span><h2>나의 로드맵 시작하기</h2><p>계정에 로그인해 나의 학업 계획을 이어가세요.</p></header>}

      {state.status === "checking" && <p role="status">세션을 확인하는 중…</p>}

      {state.status === "error" && (
        <>
          <ErrorNotice title="세션 상태를 확인하지 못했습니다" error={state.error} onRetry={retry} />
          <p className="hint">기존 자료를 보호하려고, 확인에 실패했을 때는 새 세션을 자동으로 만들지 않습니다.</p>
        </>
      )}

      {(state.status === "none" || (state.status === "active" && !active)) && (
        <>
          {state.status === "none" && state.expired && (
            <p className="notice" role="alert">
              세션이 만료되었거나 끝났습니다. 계정에 다시 로그인하세요.
            </p>
          )}
          {demo ? <StudentPicker mode="start" /> : <AccountPanel onRegistered={setSignedUp} />}
        </>
      )}

      {active && state.status === "active" && (
        <>
          <CurrentStudent />
          {state.student.isSynthetic ? <StudentPicker mode="switch" /> : <LogoutButton />}
        </>
      )}

      </div>
      {demo && <details className="policy home-help"><summary>세션과 시연 서비스 안내</summary>
      <section aria-labelledby="session-policy-title">
        <h2 id="session-policy-title">세션 유지·전환·종료 안내</h2>
        <ul>
          <li>
            세션은 이 브라우저의 쿠키로 유지됩니다(서버 제안 유효기간 30일). 새로고침하거나 다시 접속하면 같은 세션이 자동으로
            복원됩니다.
          </li>
          <li>학생을 전환해도 같은 세션입니다. 학생마다 자료가 따로 저장되고, 다시 돌아오면 그대로 있습니다.</li>
          <li>
            세션 종료(로그아웃) 기능은 아직 서버에 없습니다. 브라우저 쿠키를 지우면 세션이 끝나고, 다시 시작하면 새 세션이
            만들어져 이전 자료는 볼 수 없습니다.
          </li>
          <li>모든 학생은 가상(합성) 자료입니다. 실제 학적 정보를 입력하지 마세요.</li>
        </ul>
      </section>

      </details>}
      <div className="home-service-flow"><h2>서비스 이용 순서</h2>
      <ol className="flow">
        {serviceFlow.map((step) => (
          <li key={step.label}>
            <Link to={step.to}>{step.label}</Link>
          </li>
        ))}
      </ol></div>
    </section>
  );
}
