/**
 * 실험 경로(/lab). 본 흐름과 분리된 별도 번들로만 불러온다(router.tsx의 동적 import).
 * 3D·미러(김우영 W1R2-WY-08)와 손/음성 공통 선택 실험(신기훈 W1R2-GH-08)이 들어올 자리다.
 * 첫 주 실험 결과는 최종 기능 완료가 아니며, 실패해도 본 흐름(클릭 풀이)은 그대로 동작해야 한다.
 */
import { NavLink, Outlet } from "react-router";
import { paths } from "../app/paths";
import { PlaceholderPage } from "../pages/PlaceholderPage";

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
  return (
    <PlaceholderPage
      title="실험 경로"
      summary="카메라·3D·손·음성 같은 장비 의존 기능을 본 흐름과 분리해 시험하는 곳입니다. 장비가 없거나 권한을 거부해도 본 흐름은 클릭으로 계속 사용할 수 있어야 합니다."
      owners={["김우영 W1R2-WY-08", "신기훈 W1R2-GH-08"]}
    />
  );
}

export function Lab3DMirrorPage() {
  return (
    <PlaceholderPage
      title="3D·미러 실험"
      summary="웹캠 미러 영상 위 3D 카드와 클릭 선택 실험이 들어올 자리입니다. 영상은 저장하지 않습니다."
      owners={["김우영 W1R2-WY-08"]}
    />
  );
}

export function LabInputPage() {
  return (
    <PlaceholderPage
      title="손·음성 입력 실험"
      summary="손 랜드마크 1동작·음성 번호 1개를 클릭과 같은 선택 명령으로 보내는 실험이 들어올 자리입니다."
      owners={["신기훈 W1R2-GH-08"]}
    />
  );
}
