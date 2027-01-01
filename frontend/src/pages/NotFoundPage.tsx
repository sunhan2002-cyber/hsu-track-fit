import { Link, useLocation } from "react-router";
import { paths } from "../app/paths";
import { usePageTitle } from "../app/usePageTitle";

export function NotFoundPage() {
  const location = useLocation();
  usePageTitle("페이지 없음");
  return (
    <section aria-labelledby="page-title" className="page">
      <h1 id="page-title" className="headline">
        페이지를 찾을 수 없습니다
      </h1>
      <p>
        <code>{location.pathname}</code> 경로는 없습니다.
      </p>
      <p>
        <Link className="button" to={paths.home}>
          시작 화면으로
        </Link>
      </p>
    </section>
  );
}
