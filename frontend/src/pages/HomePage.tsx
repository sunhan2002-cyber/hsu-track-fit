import { useState } from "react";
import { AskHome } from "../ask/AskHome";
import { usePageTitle } from "../app/usePageTitle";
import { ErrorNotice } from "../components/ErrorNotice";
import { AccountPanel } from "../session/AccountPanel";
import { CurrentStudent } from "../session/CurrentStudent";
import { demoMode } from "../session/demoMode";
import { useSession } from "../session/SessionProvider";
import { SignupSchoolStep } from "../session/SignupSchoolStep";
import { StudentPicker } from "../session/StudentPicker";

/** 첫 주소. 세션이 없으면 로그인·회원가입, 있으면 물어보기 화면이다 (W1R2-GH-02). */
export function HomePage() {
  const { state, notice } = useSession();
  const demo = demoMode();
  // 방금 가입한 계정에만 학교 자료 불러오기 단계를 보여 준다. 새로고침하거나 다른 계정이면 바로 홈이다.
  const [signedUp, setSignedUp] = useState<string | null>(null);
  if (state.status !== "active" || (state.student.isSynthetic && !demo)) return <Entrance demo={demo} onRegistered={setSignedUp} />;
  if (state.student.studentId === signedUp) return <SignupImport studentId={signedUp} onDone={() => setSignedUp(null)} />;
  return (
    <>
      {/* 가상 학생 시연에서는 아래 학생 정보가 같은 안내를 보여 준다. */}
      {notice && !state.student.isSynthetic && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <AskHome />
      {state.student.isSynthetic && (
        <div className="demo-tools">
          <CurrentStudent />
          <StudentPicker mode="switch" />
          <SessionPolicy />
        </div>
      )}
    </>
  );
}

function SignupImport({ studentId, onDone }: { studentId: string; onDone(): void }) {
  usePageTitle("회원가입");
  return (
    <section aria-labelledby="page-title" className="page signup-import">
      <h1 id="page-title" className="sr-only">
        회원가입
      </h1>
      <SignupSchoolStep studentId={studentId} onDone={onDone} />
    </section>
  );
}

/** 로그인·회원가입 화면. 모양은 entrance.css가 따로 정한다. */
function Entrance({ demo, onRegistered }: { demo: boolean; onRegistered(studentId: string): void }) {
  usePageTitle("시작하기");
  const { state, retry } = useSession();
  return (
    <section aria-labelledby="page-title" className="login-page">
      <h1 id="page-title" className="sr-only">
        시작하기
      </h1>
      <div className="login-story">
        <span className="eyebrow">HANSUNG UNIVERSITY</span>
        <h2>
          나의 선택이 <br />더 나은 선택으로 !
        </h2>
        <p>수업과 경험을 연결하는 나만의 진로 로드맵</p>
        <div className="mascot-crop">
          <img src="/brand/ssangsang-friends.png" alt="한성대학교 공식 캐릭터 상상부기와 친구들" />
        </div>
        <span className="login-story-caption">트랙 fit</span>
      </div>
      <div className="login-form-panel">
        <header className="login-panel-title">
          <span>
            트랙 <b>fit</b>
          </span>
          <h2>{demo ? "가상 학생으로 둘러보기" : "나의 로드맵 시작하기"}</h2>
          <p>{demo ? "가입하지 않고 트랙 fit의 모든 화면을 써 볼 수 있습니다." : "계정에 로그인해 나의 학업 계획을 이어가세요."}</p>
        </header>
        {state.status === "checking" && <p role="status">세션을 확인하는 중…</p>}
        {state.status === "error" && (
          <>
            <ErrorNotice title="세션 상태를 확인하지 못했습니다" error={state.error} onRetry={retry} />
            <p className="hint">기존 자료를 보호하려고, 확인에 실패했을 때는 새 세션을 자동으로 만들지 않습니다.</p>
          </>
        )}
        {(state.status === "none" || state.status === "active") && (
          <>
            {state.status === "none" && state.expired && (
              <p className="notice" role="alert">
                세션이 만료되었거나 끝났습니다. 계정에 다시 로그인하세요.
              </p>
            )}
            {demo ? <StudentPicker mode="start" /> : <AccountPanel onRegistered={onRegistered} />}
          </>
        )}
      </div>
    </section>
  );
}

function SessionPolicy() {
  return (
    <details>
      <summary>세션과 시연 서비스 안내</summary>
      <ul>
        <li>세션은 이 브라우저의 쿠키로 유지됩니다(서버 제안 유효기간 30일). 새로고침하거나 다시 접속하면 같은 세션이 자동으로 복원됩니다.</li>
        <li>학생을 전환해도 같은 세션입니다. 학생마다 자료가 따로 저장되고, 다시 돌아오면 그대로 있습니다.</li>
        <li>세션 종료(로그아웃) 기능은 가상 학생 세션에는 없습니다. 브라우저 쿠키를 지우면 세션이 끝나고, 다시 시작하면 새 세션이 만들어져 이전 자료는 볼 수 없습니다.</li>
        <li>모든 학생은 가상(합성) 자료입니다. 실제 학적 정보를 입력하지 마세요.</li>
      </ul>
    </details>
  );
}
