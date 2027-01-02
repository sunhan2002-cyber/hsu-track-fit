import type { Catalog } from "./roadmapApi";

/** 과목 목록 응답(catalog.rules)에 없는 규칙. 이름만 붙인다. */
const systemRules: Record<string, string> = {
  "SYSTEM-CREDIT-COUNT": "학점 계산 점검",
  "PLAN-RESULT": "로드맵 현황에 표시한 결과",
  "USER-MAX-CREDITS": "내가 정한 학기당 최대 학점",
  "HSU-CREDIT-LIMIT": "학교의 학기당 신청 학점 상한",
  "HSU-CURRICULUM-TERM": "공식 교육과정의 학기",
  "HSU-REG-T1-REQUIRED-15": "졸업 점검 · 제1트랙 전공필수",
  "HSU-REG-T2-REQUIRED-15": "졸업 점검 · 제2트랙 전공필수",
  "CATALOG-REQUIRED-1": "공식 교육과정과 최근 시간표 · 제1트랙 전공필수",
  "CATALOG-REQUIRED-2": "공식 교육과정과 최근 시간표 · 제2트랙 전공필수",
};

export function courseLabel(courseId: string, catalog: Catalog): string {
  const course = catalog.courses.find((c) => c.courseId === courseId);
  return course ? `${course.title} (${courseId})` : courseId;
}

/** 규칙 번호를 학생이 읽을 이름으로. 모르는 규칙은 번호를 그대로 보여 준다. */
export function ruleName(ruleId: string, catalog: Catalog): string {
  if (systemRules[ruleId]) return systemRules[ruleId];
  const rule = catalog.rules.find((r) => r.ruleId === ruleId);
  const courseId = rule?.parameters?.courseId;
  if (rule?.kind === "required_course" && typeof courseId === "string") return `필수과목 ${courseLabel(courseId, catalog)}`;
  if (rule?.kind === "offering" && typeof courseId === "string") return `개설 학기 규칙 · ${courseLabel(courseId, catalog)}`;
  if (rule?.kind === "points_target") return `비교과 목표 규칙 · ${ruleId}`;
  return ruleId;
}
