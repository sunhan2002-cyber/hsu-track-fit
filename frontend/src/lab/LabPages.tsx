/**
 * 실험 경로(/lab). 본 흐름과 분리된 별도 번들로만 불러온다(router.tsx의 동적 import).
 * 3D·미러(김우영 W1R2-WY-08)와 손·음성 공통 선택 실험(신기훈 W1R2-GH-08)이 있다.
 * 첫 주 실험 결과는 최종 기능 완료가 아니며, 실패해도 본 흐름(클릭 풀이)은 그대로 동작해야 한다.
 */
import { NavLink, Outlet } from "react-router";
import { paths } from "../app/paths";
import { usePageTitle } from "../app/usePageTitle";
export { InputExperiment as LabInputPage } from "./input/InputExperiment";
export { MirrorExperiment as Lab3DMirrorPage } from "./MirrorExperiment";

export function LabLayout() {
  return (
    <div className="lab" data-lab-root="true">
      <nav aria-label="실험 하위 메뉴">
        <ul className="nav-list">
          <li>
            <NavLink to={paths.lab} end>
              실험 안내
            </NavLink>
          </li>
          <li>
            <NavLink to={paths.lab3dMirror}>3D·미러</NavLink>
          </li>
          <li>
            <NavLink to={paths.labInput}>손·음성 입력</NavLink>
          </li>
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}

export function LabHomePage() {
  usePageTitle("실험 경로");
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">실험 경로</h1>
      <p>카메라·3D·손·음성처럼 장비가 필요한 기능을 본 흐름과 나눠 시험하는 곳입니다. 장비가 없거나 권한을 거부해도 본 흐름은 클릭으로 계속 쓸 수 있습니다.</p>
    </section>
  );
}
