import { useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { AskProvider } from "../ask/AskProvider";
import { PastAsks } from "../ask/PastAsks";
import { Icon } from "../components/Icon";
import { PlanPanel } from "../plan/PlanPanel";
import { PlanProvider } from "../plan/PlanProvider";
import { LogoutButton } from "../session/AccountPanel";
import { demoMode } from "../session/demoMode";
import { SessionBadge } from "../session/SessionBadge";
import { useSession } from "../session/SessionProvider";
import { mainNav, navGroupOf, paths } from "./paths";

type Props = { labEnabled: boolean };

/**
 * 모든 화면이 공유하는 틀. 로그인·회원가입은 학교 사진 위 카드로, 들어간 뒤에는 메뉴·본문·내 계획 세 칸으로 보인다.
 * 가입을 마친 순간 틀이 바뀌어도 본문이 새로 시작되지 않게, 본문 자리(main)는 두 틀에서 같은 요소를 쓴다.
 */
export function AppLayout({ labEnabled }: Props) {
  const { pathname } = useLocation();
  const { state } = useSession();
  const entrance = pathname === paths.home && (state.status !== "active" || (state.student.isSynthetic && !demoMode()));
  useEffect(() => {
    if (!entrance) void import("./fonts");
  }, [entrance]);
  return (
    <PlanProvider>
      <AskProvider>
        <div className={`app ${entrance ? "entrance" : "campus-app"}`}>
          <a className="skip-link" href="#main">
            본문으로 건너뛰기
          </a>
          {entrance ? <EntranceHeader /> : <Rail labEnabled={labEnabled} />}
          <div className={entrance ? "workspace" : "sheet"}>
            {entrance ? null : <Tabs />}
            <main id="main" tabIndex={-1}>
              <Outlet />
            </main>
            {entrance ? (
              <footer>
                트랙 fit · 한성대학교 학생 프로젝트 <span>학교 공식 종합정보시스템과 별도로 운영되는 시연 서비스입니다.</span>
              </footer>
            ) : (
              <footer role="note">
                한성대학교 학생 프로젝트이며 학교 공식 종합정보시스템과 별도로 운영됩니다. 개인별 졸업 인정은 학교에서 확인하세요.
              </footer>
            )}
          </div>
          {!entrance && state.status === "active" && <PlanPanel />}
        </div>
      </AskProvider>
    </PlanProvider>
  );
}

function EntranceHeader() {
  return (
    <>
      <header className="app-header">
        <img className="school-wordmark" src="/brand/hansung-eclass-logo.png" alt="한성대학교" />
        <NavLink to={paths.home} className="brand">
          트랙 fit
        </NavLink>
        <span className="portal-description">진로·학습 로드맵</span>
      </header>
      <nav aria-label="주요 메뉴" className="entrance-menu">
        {mainNav.map(({ label, pages }) => (
          <Link key={label} to={pages[0].to}>
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}

function Rail({ labEnabled }: Props) {
  const { pathname } = useLocation();
  const { state } = useSession();
  const current = navGroupOf(pathname);
  return (
    <div className="rail">
      <Link to={paths.home} className="brand">
        트랙 <b>fit</b>
      </Link>
      <nav aria-label="주요 메뉴" className="main-nav">
        {mainNav.map((group) => (
          <Link key={group.label} to={group.pages[0].to} aria-current={group === current ? "page" : undefined}>
            <Icon name={group.icon} />
            {group.label}
          </Link>
        ))}
      </nav>
      <PastAsks />
      {labEnabled && (
        <nav aria-label="실험 메뉴" className="side-links">
          <NavLink to={paths.lab}>실험</NavLink>
        </nav>
      )}
      <div className="side-links">
        <h2>학교 서비스</h2>
        <a href="https://info.hansung.ac.kr/" target="_blank" rel="noreferrer">
          종합정보시스템 <Icon name="out" size={16} />
        </a>
        <a href="https://learn.hansung.ac.kr/" target="_blank" rel="noreferrer">
          e-Class <Icon name="out" size={16} />
        </a>
      </div>
      <div className="who">
        <SessionBadge />
        {state.status === "active" && !state.student.isSynthetic && <LogoutButton />}
      </div>
    </div>
  );
}

/** 지금 메뉴 묶음 안의 화면들. 한 화면뿐인 묶음에서는 보이지 않는다. */
function Tabs() {
  const { pathname } = useLocation();
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const current = strip.current?.querySelector("[aria-current]")?.getBoundingClientRect();
    if (!current) return;
    // 휴대폰에서 탭이 한 줄을 넘으면 지금 화면의 이름이 잘리지 않게 가운데로 민다.
    const { left, width } = strip.current!.getBoundingClientRect();
    strip.current!.scrollLeft += current.left + current.width / 2 - (left + width / 2);
  }, [pathname]);
  const group = navGroupOf(pathname);
  if (!group || group.pages.length < 2) return null;
  return (
    <nav ref={strip} aria-label={`${group.label} 안의 화면`} className="tabs">
      {group.pages.map((page) => (
        <NavLink key={page.to} to={page.to} end>
          {page.label}
        </NavLink>
      ))}
    </nav>
  );
}
