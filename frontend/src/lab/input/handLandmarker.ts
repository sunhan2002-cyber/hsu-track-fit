import { type Landmark, type LoadHandDetector } from "./hand";

/** @mediapipe/tasks-vision에서 쓰는 부분만 적은 형. 공용 의존성에 넣지 않은 패키지라 직접 적는다. */
type TasksVision = {
  HandLandmarker: {
    createFromOptions(
      wasm: { wasmLoaderPath: string; wasmBinaryPath: string },
      options: { baseOptions: { modelAssetPath: string }; runningMode: "VIDEO" },
    ): Promise<{
      detectForVideo(video: HTMLVideoElement, now: number): { landmarks: Landmark[][] };
      close(): void;
    }>;
  };
};

// 파일은 Git에 없고 scripts/get-hand-files.mjs로 받는다. 받지 않은 채 빌드하면 목록이 비어 손 입력을 끈다.
// 배포본에도 사용 조건이 함께 들어가도록 LICENSE.txt와 NOTICE.txt도 넣는다.
const libraries = import.meta.glob<TasksVision>("./mediapipe/vision_bundle.mjs");
const urls = import.meta.glob<string>("./mediapipe/*.{js,wasm,task,txt}", {
  eager: true, query: "?url", import: "default",
});
const loadLibrary = Object.values(libraries).at(0);

/**
 * MediaPipe는 영상은 보내지 않지만 사용 통계(버전, 처리 횟수와 시간)를 구글로 보내며, 끄는 설정이 없다(1.5.0).
 * 그래서 다른 주소로 가는 요청을 브라우저가 막게 한다. 한 번 넣으면 새로 고칠 때까지 유지된다.
 */
const sameOriginOnly = document.createElement("meta");
sameOriginOnly.httpEquiv = "Content-Security-Policy";
sameOriginOnly.content = "connect-src 'self'";

export const loadHandDetector: LoadHandDetector | null = loadLibrary ? async () => {
  if (!sameOriginOnly.isConnected) document.head.append(sameOriginOnly);
  const { HandLandmarker } = await loadLibrary();
  const landmarker = await HandLandmarker.createFromOptions(
    { wasmLoaderPath: urls["./mediapipe/vision_wasm_internal.js"], wasmBinaryPath: urls["./mediapipe/vision_wasm_internal.wasm"] },
    { baseOptions: { modelAssetPath: urls["./mediapipe/hand_landmarker.task"] }, runningMode: "VIDEO" },
  );
  return {
    detect: (video, now) => landmarker.detectForVideo(video, now).landmarks[0] ?? null,
    close: () => landmarker.close(),
  };
} : null;
