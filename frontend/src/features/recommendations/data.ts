import { type Program, type RecommendationLoader, type Skill } from "./model";

const writingCenter = {
  kind: "official", label: "한성대학교 상상력교양대학 사고와표현과정",
  url: "https://www.hansung.ac.kr/LibArt/5423/subview.do", checkedOn: "2026-12-24",
} as const;
const library = {
  kind: "official", label: "한성대학교 학술정보관 비교과교육프로그램",
  url: "https://hsel.hansung.ac.kr/guide_extracurricular.mir", checkedOn: "2026-12-24",
} as const;
const demo = { kind: "synthetic", label: "트랙 fit 합성 검증 표본", checkedOn: "2026-12-24" } as const;

export const programs: readonly Program[] = [
  { id: "HSU-PRESENTATION", title: "한성인 프레젠테이션 대회", organizer: "한성대학교 사고와표현과정",
    eligibility: "unknown", application: null, tags: ["presentation", "writing"], source: writingCenter },
  { id: "HSU-EXPRESSION-COUNSEL", title: "표현능력 상담", organizer: "한성대학교 사고와표현과정",
    eligibility: "unknown", application: null, tags: ["writing", "presentation"], source: writingCenter },
  { id: "HSU-LIBRARY-RESEARCH", title: "정보활용교육", organizer: "한성대학교 학술정보관",
    eligibility: "unknown", application: null, tags: ["research"], source: library },
  { id: "SYN-SPEECH-LAB", title: "발표 실습 워크숍", organizer: "합성 시연 기관",
    eligibility: "all", tags: ["presentation", "collaboration"], source: demo,
    application: { opensAt: "2026-12-24T09:00:00+09:00", closesAt: "2027-01-04T18:00:00+09:00" } },
];

export const careers: readonly {
  id: string; title: string; interest: string; tags: readonly Skill[]; reason: string; trackIds: readonly string[];
}[] = [
  { id: "research", title: "UX 리서처", interest: "사용자 조사", tags: ["research", "presentation"],
    reason: "사용자 조사 결과를 분석하고 팀에 설명하는 업무를 탐색합니다.", trackIds: ["SYN-TRACK-01"] },
  { id: "planning", title: "서비스 기획자", interest: "서비스 기획", tags: ["collaboration", "presentation"],
    reason: "문제를 정의하고 협업 팀과 우선순위를 조율하는 업무를 탐색합니다.", trackIds: ["SYN-TRACK-02"] },
  { id: "content", title: "콘텐츠 기획자", interest: "콘텐츠 제작", tags: ["writing", "portfolio"],
    reason: "글과 사례를 구성해 콘텐츠로 발전시키는 업무를 탐색합니다.", trackIds: [] },
];

export const loadDemoRecommendations: RecommendationLoader = async () => ({
  kind: "synthetic",
  observed: [],
  courses: [
    { id: "demo-major", courseId: "SYN-COURSE-01", title: "자료구조 기초 (표본)", kind: "major", term: "2027-1",
      offering: "unverified", tags: ["research"], reason: "문제 해결 과정을 구조화하는 전공 후보입니다.", source: demo },
    { id: "demo-general", courseId: "SYN-COURSE-02", title: "발표와 글쓰기 (표본)", kind: "general", term: "2026-2",
      offering: "past", tags: ["presentation", "writing"], reason: "발표 구성과 글쓰기 연습을 탐색합니다.", source: demo },
  ],
  graduation: null,
});
