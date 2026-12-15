/** 빌드 시 결정되는 공개 설정. 비밀값을 여기에 두지 않는다. */
export const appConfig = {
  /** 실험 경로(/lab) 표시 여부. VITE_ENABLE_LAB=false 일 때만 끈다. */
  labEnabled: import.meta.env.VITE_ENABLE_LAB !== "false",
};
