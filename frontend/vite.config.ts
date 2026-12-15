import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// 개발 서버와 vite preview는 알 수 없는 경로에 index.html을 돌려준다(SPA fallback).
// 실제 배포 호스트도 같은 fallback이 필요하다. 자세한 내용은 README의 "배포 시 직접 경로" 참조.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.tsx"],
  },
});
