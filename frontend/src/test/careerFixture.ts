import type { CareerResult } from "../features/recommendations/AiCareers";

const source = { label: "2026-2 과목 목록(확인 필요)", url: "https://example.invalid/courses", checkedOn: "2026-12-20", kind: "official" } as const;

/** 저장된 진로 추천. 역량 네 개가 준비함, 계획에 있음, 채울 것이 있는 부족함, 채울 것이 없는 부족함이다. */
export const careerFixture = (studentId: string, historyVersion = 0): CareerResult => ({
  basis: { studentId, historyVersion, inputHash: "fixture" }, status: "ready", cached: true, model: "test-double", errorCode: null, madeAt: "2027-01-02T00:30:00.000000+00:00",
  inputCounts: { courses: 1, activities: 1, goal: 1, interests: 0 }, sentCounts: { courses: 1, activities: 1, goal: 1, interests: 0 },
  sources: [
    { id: "F1", kind: "goal", text: "서비스 기획 탐색" },
    { id: "F2", kind: "course", text: "검증 통계 · 2026-1 · completed" },
    { id: "F3", kind: "activity", text: "검증 경진대회 자료를 모았다 research demonstrated" },
    { id: "F4", kind: "course", text: "검증 체육 · 2026-1 · failed" },
  ],
  trackGuide: { checkedOn: "2027-01-01", tracks: [{ name: "검증 트랙", jobs: ["서비스 기획자", "검증 분석가"], introUrl: "https://example.invalid/track" }] },
  careers: [{
    id: "career-1", title: "서비스 기획자", description: "검증용 직무", reason: "입력한 목표와 연결", evidenceIds: ["F1", "F2", "F3"], skills: ["collaboration"], nextStep: "직무 탐색",
    portfolio: "검증용 기획서 한 편",
    needs: [
      { ability: "통계 해석", state: "ready", courses: [], programs: [], evidence: [
        { kind: "course", title: "검증 통계", term: "2026-1", state: "completed" }, { kind: "activity", title: "검증 경진대회", term: null, state: "completed" }] },
      { ability: "화면 설계", state: "planned", courses: [], programs: [], evidence: [
        { kind: "course", title: "검증 설계", term: "2027-1", state: "planned" }, { kind: "course", title: "검증 실습", term: "2026-2", state: "registered" }] },
      { ability: "사용자 조사", state: "missing", evidence: [], courses: [
        { id: "course:SYN-COURSE-76", courseId: "SYN-COURSE-76", title: "검증 조사 실습", kind: "general", category: "liberal_required", credits: 3, curriculumTerms: [], term: "2026-2", offering: "past", source },
        { id: "course:SYN-COURSE-77", courseId: "SYN-COURSE-77", title: "검증 조사론", kind: "major", category: null, credits: 3, curriculumTerms: ["3-1"], term: null, offering: "unverified", source: null }],
        programs: [{ id: "SYN-PROGRAM-77", title: "검증 조사 캠프", organizer: "검증 기관", eligibility: "unknown", tags: [], application: null,
          source: { kind: "official", label: "검증 공고", url: "https://example.invalid/program", checkedOn: "2027-01-01" } }] },
      { ability: "현장 경험", state: "missing", evidence: [], courses: [], programs: [] },
    ],
    tracks: [{ name: "검증 트랙", slot: 1, jobs: ["서비스 기획자"], introUrl: "https://example.invalid/track" }, { name: "다른 트랙", slot: null, jobs: ["모바일 서비스 기획자"], introUrl: "https://example.invalid/other" }],
  }],
});
