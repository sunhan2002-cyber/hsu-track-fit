import { useEffect } from "react";

const APP_NAME = "트랙 fit";

/** 경로가 바뀔 때 브라우저 탭 제목을 바꾼다(화면낭독기 사용자의 위치 확인용). */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · ${APP_NAME}`;
  }, [title]);
}
