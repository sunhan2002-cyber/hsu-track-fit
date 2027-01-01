import type { ReactNode } from "react";
import { usePageTitle } from "../app/usePageTitle";

export type PlaceholderProps = {
  title: string;
  summary: string;
  /** 이 화면의 기능을 구현할 담당과 작업ID. */
  owners: string[];
  children?: ReactNode;
};

/**
 * 아직 기능이 없는 화면의 자리. 실제 기능처럼 보이지 않도록 상태를 명시한다.
 * 각 담당이 기능을 구현하면 이 컴포넌트를 실제 화면으로 바꾼다.
 */
export function PlaceholderPage({ title, summary, owners, children }: PlaceholderProps) {
  usePageTitle(title);
  return (
    <section aria-labelledby="page-title" className="page">
      <h1 id="page-title" className="headline">
        {title}
      </h1>
      <p>{summary}</p>
      <dl className="meta">
        <dt>현재 상태</dt>
        <dd>경로만 연결됨 · 기능 미구현</dd>
        <dt>구현 담당</dt>
        <dd>{owners.join(" / ")}</dd>
      </dl>
      {children}
    </section>
  );
}
