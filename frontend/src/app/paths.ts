/**
 * 앱 경로 목록. 다른 화면·공통 client(GH-02)·E2E(GH-09)가 이 값을 함께 쓴다.
 * 경로 문자열을 각 파일에 직접 쓰지 않는다.
 */
export const paths = {
  home: "/",
  mypage: "/mypage",
  history: "/history",
  recommendations: "/recommendations",
  roadmap: "/roadmap",
  today: "/today",
  documents: "/documents",
  quests: "/quests",
  results: "/results",
  lab: "/lab",
  lab3dMirror: "/lab/3d-mirror",
  labInput: "/lab/input",
} as const;

/** 주요 메뉴에 보이는 본 흐름 경로 (실험 경로 제외). */
export const mainNav = [
  { to: paths.home, label: "시작" },
  { to: paths.mypage, label: "마이페이지" },
  { to: paths.history, label: "내 이력" },
  { to: paths.recommendations, label: "추천" },
  { to: paths.roadmap, label: "로드맵" },
  { to: paths.today, label: "이번 주 할 일" },
  { to: paths.documents, label: "학습 자료" },
  { to: paths.quests, label: "문항 검수·풀이" },
  { to: paths.results, label: "결과·기록" },
] as const;
