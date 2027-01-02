import { safeSourceUrl } from "./labels";
import type { Course } from "./roadmapApi";
import { isTerm } from "./terms";

/**
 * 계획 학기의 개설 확인 상태 (W2-GH-02).
 *
 * 개설 여부는 학생 계획이 아니라 과목 자료의 사실이다. 그래서 로드맵에 저장하지 않고 볼 때마다 과목 자료에서 다시 읽는다.
 * 새로고침해도 '개설 미확인'이 그대로 남고, 공식 목록이 들어오면 저장된 계획의 표시도 함께 바뀐다.
 */
export type Offering = {
  confirmed: boolean;
  /** 확정일 때의 공식 근거 링크. */
  sourceUrl: string | null;
  /** 참고한 지난 개설 학기(예: 2026-2). 계획 학기의 개설 근거가 아니다. */
  pastTerm: string | null;
  /** 공식 교육과정에 적힌 학년과 학기. 역시 개설 근거가 아니다. */
  curriculum: string | null;
};

/** ["3-1"]을 '3학년 1학기'로 적는다. 교육과정에 없는 과목이면 null. */
export const curriculumText = (course: Pick<Course, "curriculumTerms"> | undefined): string | null =>
  course?.curriculumTerms?.map((term) => `${term[0]}학년 ${term.slice(-1)}학기`).join(", ") || null;

/**
 * 과목 자료의 `offerings: [{ term, status, sourceStatus, sourceUrl }]`(재겸 계약 week2-v1)를 읽는다.
 * 계획 학기와 정확히 같은 학기가 공식 근거와 함께 확정됐을 때만 확정이다. 자료가 없으면 미확인이다.
 * referenceTerm은 추천 후보처럼 과목 자료 밖에서 알게 된 실제 개설 학기다. 미확인 학기는 참고로도 넘기지 않는다.
 */
export function offeringFor(course: Course | undefined, term: string, referenceTerm: string | null = null): Offering {
  const rows = offeringsOf(course);
  const exact = rows.find((row) => row?.term === term && row.status === "confirmed");
  const sourceUrl = exact ? safeSourceUrl(exact.sourceUrl) : null;
  if (sourceUrl && course?.sourceStatus === "verified") return { confirmed: true, sourceUrl, pastTerm: null, curriculum: null };
  const past = [...rows.filter((row) => row?.status === "confirmed").map((row) => row.term), referenceTerm]
    .filter((value): value is string => typeof value === "string" && isTerm(value) && value < term)
    .sort();
  return { confirmed: false, sourceUrl: null, pastTerm: past[past.length - 1] ?? null, curriculum: curriculumText(course) };
}

type OfferingRow = { term?: unknown; status?: unknown; sourceUrl?: unknown };
const offeringsOf = (course: Course | undefined) => (Array.isArray(course?.offerings) ? (course.offerings as OfferingRow[]) : []);

/** 과목 자료에 나온 가장 최근 학기. 다음에 열릴 학기를 정할 때 참고만 한다. */
export function lastOffered(course: Course | undefined): string | null {
  return offeringsOf(course).map((row) => row?.term).filter((term): term is string => typeof term === "string" && isTerm(term)).sort().at(-1) ?? null;
}

export function offeringText(offering: Offering, term: string): string {
  if (offering.confirmed) return `${term} 개설 확인`;
  const known = [offering.curriculum && `교육과정 ${offering.curriculum}`, offering.pastTerm && `${offering.pastTerm} 개설 참고`].filter(Boolean);
  return `${term} 개설 미확인${known.length > 0 ? ` (${known.join(", ")})` : ""}`;
}
