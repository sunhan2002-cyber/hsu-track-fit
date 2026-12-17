import { NavLink, Outlet } from "react-router";
import { SessionBadge } from "../session/SessionBadge";
import { mainNav, paths } from "./paths";

type Props = { labEnabled: boolean };

/**
 * 모든 화면이 공유하는 틀(머리글·메뉴·본문 자리).
 * 버튼·카드 같은 공통 표현 컴포넌트는 김우영(W1R2-WY-01) 담당이며, 이 틀은 경로 연결만 맡는다.
 */
export function AppLayout({ labEnabled }: Props) {
  return (
    <div className="app">
      <a className="skip-link" href="#main">
        본문으로 건너뛰기
      </a>
      <header className="app-header">
        <NavLink to={paths.home} className="brand">
          트랙 fit
        </NavLink>
        <nav aria-label="주요 메뉴">
          <ul className="nav-list">
            {mainNav.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === paths.home}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <SessionBadge />
        {labEnabled && (
          <nav aria-label="실험 메뉴" className="lab-nav">
            <NavLink to={paths.lab}>실험</NavLink>
          </nav>
        )}
      </header>
      <p className="dev-banner" role="note">
        개발 환경입니다. 가상 학생과 가상 학습 자료를 사용하세요.
      </p>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
