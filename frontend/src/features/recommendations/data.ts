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
  id: string; title: string; interest: string; keywords?: readonly string[]; tags: readonly Skill[]; reason: string; trackIds: readonly string[];
}[] = [
  { id: "research", keywords: ["UX", "사용자 조사"], title: "UX 리서처", interest: "사용자 조사", tags: ["research", "presentation"],
    reason: "사용자 조사 결과를 분석하고 팀에 설명하는 업무를 탐색합니다.", trackIds: ["SYN-TRACK-01"] },
  { id: "planning", keywords: ["서비스 기획"], title: "서비스 기획자", interest: "서비스 기획", tags: ["collaboration", "presentation"],
    reason: "문제를 정의하고 협업 팀과 우선순위를 조율하는 업무를 탐색합니다.", trackIds: ["SYN-TRACK-02"] },
  { id: "content", keywords: ["콘텐츠", "방송", "언론", "작가"], title: "콘텐츠 기획자", interest: "콘텐츠 제작", tags: ["writing", "portfolio"],
    reason: "글과 사례를 구성해 콘텐츠로 발전시키는 업무를 탐색합니다.", trackIds: [] },
  {"id": "policy", "title": "정책 분석·연구", "interest": "정치·정책", "keywords": ["정치", "정책", "행정", "국회", "공공", "외교"], "tags": ["research", "writing"], "reason": "사회 문제와 제도를 조사하고 정책 대안과 보고서를 만드는 업무를 탐색합니다.", "trackIds": []},
  {"id": "public", "title": "공공행정·공공기관", "interest": "정치·정책", "keywords": ["정치", "행정", "공공", "정책", "공무원"], "tags": ["collaboration", "research"], "reason": "공공 서비스와 사업을 기획·운영하는 업무를 탐색합니다.", "trackIds": []},
  {"id": "political", "title": "정치·사회 조사", "interest": "정치·정책", "keywords": ["정치", "선거", "정당", "여론", "사회조사"], "tags": ["research", "presentation"], "reason": "여론과 사회 현상을 조사하고 결과를 해석하는 업무를 탐색합니다.", "trackIds": []},
  {"id": "software", "title": "소프트웨어 개발", "interest": "소프트웨어·IT", "keywords": ["개발", "소프트웨어", "프로그래밍", "컴퓨터", "웹", "앱"], "tags": ["collaboration", "portfolio"], "reason": "사용자의 문제를 프로그램과 서비스로 구현하는 업무를 탐색합니다.", "trackIds": []},
  {"id": "data", "title": "데이터 분석", "interest": "데이터·AI", "keywords": ["데이터", "통계", "인공지능", "분석", "머신러닝"], "tags": ["research", "presentation"], "reason": "자료를 정리하고 분석 결과를 설명하는 업무를 탐색합니다.", "trackIds": []},
  {"id": "business", "title": "경영·사업 기획", "interest": "경영·경제", "keywords": ["경영", "경제", "사업", "창업", "금융"], "tags": ["research", "collaboration"], "reason": "사업과 시장을 조사하고 운영 전략을 만드는 업무를 탐색합니다.", "trackIds": []},
  {"id": "marketing", "title": "마케팅·홍보", "interest": "마케팅·홍보", "keywords": ["마케팅", "홍보", "광고", "브랜드"], "tags": ["writing", "presentation"], "reason": "시장과 고객을 조사하고 소통 내용을 기획하는 업무를 탐색합니다.", "trackIds": []},
  {"id": "design", "title": "디자인 기획·제작", "interest": "디자인", "keywords": ["디자인", "시각", "디지털아트", "미술", "그래픽"], "tags": ["portfolio", "collaboration"], "reason": "시각 자료와 사용자 경험을 기획하고 제작하는 업무를 탐색합니다.", "trackIds": []},
  {"id": "education", "title": "교육 콘텐츠·교육 운영", "interest": "교육", "keywords": ["교육", "교사", "학습", "강사"], "tags": ["presentation", "writing"], "reason": "교육 자료를 만들고 학습 프로그램을 운영하는 업무를 탐색합니다.", "trackIds": []},
  {"id": "culture", "title": "문화·역사 콘텐츠", "interest": "인문·문화", "keywords": ["역사", "문화", "문학", "인문", "철학"], "tags": ["research", "writing"], "reason": "인문·문화 자료를 조사하고 전달할 콘텐츠를 만드는 업무를 탐색합니다.", "trackIds": []},
  {"id": "engineering", "title": "공학 설계·기술 지원", "interest": "공학·기술", "keywords": ["기계", "전자", "반도체", "로봇", "공학"], "tags": ["research", "collaboration"], "reason": "기술 문제를 분석하고 설계·실험 결과를 설명하는 업무를 탐색합니다.", "trackIds": []},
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
