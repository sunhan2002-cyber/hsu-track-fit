import { useEffect, useRef } from "react";
import { demoMode } from "../session/demoMode";
import { NavLink, Outlet, useLocation } from "react-router";
import { useSession } from "../session/SessionProvider";
import { SessionBadge } from "../session/SessionBadge";
import { mainNav, paths } from "./paths";

type Props = { labEnabled: boolean };

/**
 * 모든 화면이 공유하는 틀(머리글·메뉴·본문 자리).
 * 버튼·카드 같은 공통 표현 컴포넌트는 김우영(W1R2-WY-01) 담당이며, 이 틀은 경로 연결만 맡는다.
 */
export function AppLayout({ labEnabled }: Props) {
  const location = useLocation();
  const { state } = useSession();
  const entrance = location.pathname === "/" && (state.status !== "active" || (state.student.isSynthetic && !demoMode()));
  const title = mainNav.find(item => item.to === location.pathname)?.label ?? "실험";
  // 휴대폰에서는 메뉴가 옆으로 밀린다. 지금 화면의 메뉴가 가려져 있으면 보이는 곳으로 옮긴다.
  const menu = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const active = menu.current?.querySelector<HTMLElement>("a.active");
    if (menu.current && active) menu.current.scrollLeft = active.offsetLeft - (menu.current.clientWidth - active.offsetWidth) / 2;
  }, [location.pathname]);
  return (
    <div className={`app ${entrance ? "entrance" : "campus-app"}`}>
      <a className="skip-link" href="#main">
        본문으로 건너뛰기
      </a>
      <header className="app-header">
        <div className="portal-identity"><img className="school-wordmark" src="/brand/hansung-eclass-logo.png" alt="한성대학교" />
        <NavLink to={paths.home} className="brand">
          트랙 fit
        </NavLink>
        <span className="portal-description">진로·학습 로드맵</span>
        </div>
        <div className="portal-account"><span className="portal-project">한성대 학생 프로젝트</span><SessionBadge /></div>
      </header>
      <div className="portal-body">
      <aside className="portal-sidebar">
        <div className="portal-menu-title">학생 서비스</div>
        <nav aria-label="주요 메뉴">
          <ul className="nav-list" ref={menu}>
            {mainNav.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === paths.home}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {labEnabled && (
          <nav aria-label="실험 메뉴" className="lab-nav">
            <NavLink to={paths.lab}>실험</NavLink>
          </nav>
        )}
        <div className="portal-school-links"><span>학교 서비스</span><a href="https://info.hansung.ac.kr/" target="_blank" rel="noreferrer">종합정보시스템 ↗</a><a href="https://learn.hansung.ac.kr/" target="_blank" rel="noreferrer">e-Class ↗</a></div>
      </aside>
      <div className="portal-workspace">
      <div className="portal-pagebar"><strong>{title}</strong><span>트랙 fit &gt; {title}</span></div>
      <p className="dev-banner" role="note">
        한성대학교 교과 참고 · 개인별 졸업 인정은 학교 확인이 필요합니다.
      </p>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="portal-footer">트랙 fit · 한성대학교 학생 프로젝트 <span>학교 공식 종합정보시스템과 별도로 운영되는 시연 서비스입니다.</span></footer>
      </div>
      </div>
    </div>
  );
}
