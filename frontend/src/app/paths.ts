import type { IconName } from "../components/Icon";

/**
 * 앱 경로 목록. 다른 화면·공통 client(GH-02)·E2E(GH-09)가 이 값을 함께 쓴다.
 * 경로 문자열을 각 파일에 직접 쓰지 않는다.
 */
export const paths = {
  home: "/",
  mypage: "/mypage",
  history: "/history",
  review: "/review",
  portfolio: "/portfolio",
  recommendations: "/recommendations",
  interests: "/interests",
  roadmap: "/roadmap",
  explore: "/explore",
  tracks: "/tracks",
  consultation: "/consultation",
  today: "/today",
  progress: "/progress",
  documents: "/documents",
  quests: "/quests",
  results: "/results",
  operations: "/operations",
  materials: "/materials",
  lab: "/lab",
  lab3dMirror: "/lab/3d-mirror",
  labInput: "/lab/input",
} as const;

export type NavPage = { to: string; label: string };
export type NavGroup = { label: string; icon: IconName; pages: readonly [NavPage, ...NavPage[]] };

/** 학생의 주요 메뉴 다섯 묶음(실험 경로 제외). 메뉴는 묶음의 첫 화면을 열고, 묶음 안의 다른 화면은 본문 위 탭으로 옮겨 다닌다. */
export const mainNav: readonly NavGroup[] = [
  { label: "물어보기", icon: "chat", pages: [{ to: paths.home, label: "물어보기" }, { to: paths.recommendations, label: "추천" }, { to: paths.interests, label: "진로 검사" }] },
  { label: "로드맵", icon: "route", pages: [{ to: paths.roadmap, label: "로드맵" }, { to: paths.explore, label: "로드맵 찾기" }, { to: paths.tracks, label: "트랙 조합" }, { to: paths.consultation, label: "상담 자료" }] },
  { label: "이번 주", icon: "week", pages: [{ to: paths.today, label: "이번 주 할 일" }, { to: paths.progress, label: "로드맵 현황" }] },
  {
    label: "공부",
    icon: "book",
    pages: [
      { to: paths.documents, label: "학습 자료" },
      { to: paths.quests, label: "문항 검수·풀이" },
      { to: paths.results, label: "결과·기록" },
    ],
  },
  { label: "내 기록", icon: "user", pages: [{ to: paths.mypage, label: "마이페이지" }, { to: paths.history, label: "내 이력" }, { to: paths.review, label: "학기 돌아보기" }, { to: paths.portfolio, label: "포트폴리오" }] },
];

/** 운영자로 정한 계정과 시연에만 더 보이는 묶음. */
export const operatorNav: NavGroup = { label: "운영", icon: "chart", pages: [{ to: paths.operations, label: "운영 현황" }, { to: paths.materials, label: "자료 올리기" }] };
