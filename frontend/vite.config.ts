import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// 개발 서버와 vite preview는 알 수 없는 경로에 index.html을 돌려준다(SPA fallback).
// 실제 배포 호스트도 같은 fallback이 필요하다. 자세한 내용은 README의 "배포 시 직접 경로" 참조.
//
// /api 요청은 FastAPI 서버(김재겸)로 넘긴다. 화면과 API가 같은 주소(localhost:5173)로 보여서
// 세션 쿠키(HttpOnly, path=/api)가 그대로 붙고 CORS 설정이 필요 없다.
// 서버 주소를 바꾸려면 TRACKFIT_API_TARGET 환경변수를 쓴다(기본 http://localhost:8000).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "TRACKFIT_");
  const proxy = { "/api": { target: env.TRACKFIT_API_TARGET || "http://localhost:8000" } };
  return {
    plugins: [react()],
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, strictPort: true, proxy },
    // 글꼴은 작은 조각도 파일로 둔다. CSS 안에 data: 주소로 넣으면 서버의 보안 머리글(CSP)이 막는다.
    build: { assetsInlineLimit: (file: string) => (file.endsWith(".woff2") ? false : undefined) },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/demoSetup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
    },
  };
});
