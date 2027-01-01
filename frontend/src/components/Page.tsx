import { createContext, use, useLayoutEffect, useState, type ReactNode } from "react";
import { usePageTitle } from "../app/usePageTitle";

const SayContext = createContext<(text: string | null) => void>(() => {});

/**
 * 안쪽 화면의 공통 머리. 큰 글씨 자리에는 화면 이름 대신 지금 자료를 한 문장으로 적는다.
 * 문장을 만들 자료가 아직 없으면(null) 화면 이름이 그 자리에 보이고, 빈 문장이면 머리를 비운다.
 * 제목(h1)은 늘 화면 이름이라 화면낭독기에서도 위치를 알 수 있다.
 */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(title);
  const [say, setSay] = useState<string | null>(null);
  return (
    <SayContext value={setSay}>
      <section aria-labelledby="page-title" className="page">
        <header className="page-head">
          <h1 id="page-title" className={say === null ? "headline" : "sr-only"}>
            {title}
          </h1>
          {say && <p className="headline">{say}</p>}
        </header>
        {children}
      </section>
    </SayContext>
  );
}

/** 화면 머리의 큰 문장을 정한다. 자료에서 확인한 사실만 넘긴다. 본문보다 늦게 바뀌어 앞의 문장이 잠깐 남지 않게, 그리기 전에 정한다. */
export function useHeadline(text: string | null) {
  const say = use(SayContext);
  useLayoutEffect(() => {
    say(text);
    return () => say(null);
  }, [say, text]);
}
