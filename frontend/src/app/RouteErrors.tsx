import { Link, isRouteErrorResponse, useRouteError } from "react-router";
import { paths } from "./paths";
import { usePageTitle } from "./usePageTitle";

function describe(error: unknown): string {
  if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}`;
  if (error instanceof Error) return error.message;
  return "알 수 없는 오류";
}

/** 앱 전체 오류 화면. 틀(AppLayout) 자체가 실패했을 때만 보인다. */
export function AppError() {
  const error = useRouteError();
  usePageTitle("오류");
  return (
    <main className="standalone-error">
      <h1>화면을 불러오지 못했습니다</h1>
      <p>{describe(error)}</p>
      <a href={paths.home}>처음으로 돌아가기</a>
    </main>
  );
}

/** 실험 경로 전용 오류 화면. 메뉴와 본 흐름은 그대로 두고 이 자리에만 표시한다. */
export function LabError() {
  const error = useRouteError();
  usePageTitle("실험 경로 오류");
  return (
    <section aria-labelledby="lab-error-title">
      <h1 id="lab-error-title">실험 경로를 불러오지 못했습니다</h1>
      <p>{describe(error)}</p>
      <p>
        실험 기능의 실패는 본 흐름에 영향을 주지 않습니다. <Link to={paths.home}>시작 화면</Link>
        으로 돌아가 계속 사용할 수 있습니다.
      </p>
    </section>
  );
}

export function RouteLoading() {
  return <p role="status">불러오는 중…</p>;
}
