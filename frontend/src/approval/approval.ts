import { programStatus, skillLabels, type PlanCandidate, type PlanPreview, type Profile, type Program, type Source } from "../features/recommendations/model";
import type { History } from "../history/historyApi";
import { historyStatuses } from "../history/records";
import { addActivity, addItem, findSame, fromRoadmap, toActivities, toPayload, type Draft, type ItemSlot } from "../roadmap/draft";
import { offeringFor, offeringText } from "../roadmap/offering";
import type { Catalog, Course, Roadmap, RoadmapChange } from "../roadmap/roadmapApi";
import { planTermError } from "../roadmap/terms";
import type { Recommendation } from "./recommendationsApi";

/**
 * 추천 후보를 로드맵 계획으로 바꾸기 전의 확인 (W2-GH-03).
 * 저장할 수 없는 이유(blocked)와 학생이 더 확인할 조건(checks)을 나눈다. 여기서는 아무것도 저장하지 않는다.
 */
export type ApprovalItem = {
  key: string;
  kind: PlanCandidate["kind"];
  /** 저장될 이름. 과목은 추천 문구가 아니라 과목 목록의 이름이다. */
  name: string;
  /** 비교과 공고에 적힌 예정 포인트. 모르거나 과목이면 null. */
  points: number | null;
  term: string;
  included: boolean;
  /** 저장할 수 없는 이유. 있으면 승인 대상에서 빠진다. */
  blocked: string | null;
  checks: string[];
  reason: string | null;
  source: Source | null;
  /** 이 과목이 채우는 졸업 요건과 지금 판정(서버 값 그대로). 추천이 요건을 알려 주지 않았으면 null. */
  requirement: { ruleId: string; area: string; status: string } | null;
};

export type Choice = { term?: string; excluded?: boolean };

export type ApprovalInput = {
  preview: PlanPreview;
  /** 비교 기준이 되는 저장된 로드맵. */
  roadmap: Roadmap;
  catalog: Catalog;
  history: History | null;
  profile: Profile;
  /** 추천 화면이 보여 준 자료. 후보에 없는 이유·출처·졸업 요건을 여기서 찾는다. */
  data: Recommendation | null;
  programs: readonly Program[];
  /** 후보별로 학생이 바꾼 학기와 제외 여부. */
  choices: Readonly<Record<string, Choice>>;
  now: number;
};

export const candidateKey = (candidate: PlanCandidate) => `${candidate.kind}:${candidate.id}`;

/** 후보별 확인 결과와, 승인하면 저장될 편집본. 편집본에는 고른 항목 중 저장할 수 있는 것만 들어간다. */
export function reviewPreview(input: ApprovalInput): { items: ApprovalItem[]; draft: Draft } {
  let draft = fromRoadmap(input.roadmap);
  const items = input.preview.items.map((candidate): ApprovalItem => {
    const key = candidateKey(candidate);
    const choice = input.choices[key] ?? {};
    const term = choice.term ?? input.preview.term;
    const included = !choice.excluded;
    const course = input.catalog.courses.find((c) => c.courseId === candidate.courseId);
    const found = candidate.kind === "program" ? reviewProgram(input, candidate) : reviewCourse(input, candidate, course, term);
    const slot: ItemSlot =
      candidate.kind === "program"
        ? { kind: "program", courseId: null, title: found.name, term }
        : { kind: "course", courseId: candidate.courseId ?? "", title: null, term };
    // 앞에서 고른 후보까지 넣은 편집본과 견줘, 이미 있는 계획과 두 번 고른 과목을 함께 거른다.
    const blocked = found.blocked ?? planTermError(term) ?? (findSame(draft, slot) ? `${term} 계획에 이미 있습니다.` : null);
    if (included && !blocked) {
      draft = slot.courseId === null ? addActivity(draft, slot.kind, found.name, term, found.points) : addItem(draft, slot.courseId, term);
    }
    return { key, kind: candidate.kind, term, included, ...found, blocked };
  });
  return { items, draft };
}

type Found = Pick<ApprovalItem, "name" | "points" | "blocked" | "checks" | "reason" | "source" | "requirement">;

function reviewCourse({ roadmap, history, data }: ApprovalInput, candidate: PlanCandidate, course: Course | undefined, term: string): Found {
  const shown = data?.courses.find((c) => c.id === candidate.id);
  const requirement = (shown?.ruleId && data?.graduation?.find((rule) => rule.ruleId === shown.ruleId)) || null;
  const common = { points: null, reason: candidate.reason ?? shown?.reason ?? null, source: shown?.source ?? candidate.source ?? null, requirement };
  if (!candidate.courseId || !course) {
    return { ...common, name: candidate.title, checks: [], blocked: `과목 목록에 없는 과목이라 저장할 수 없습니다(${candidate.courseId ?? "과목코드 없음"}).` };
  }
  const checks: string[] = [];
  const offered = candidate.offering === "past" || candidate.offering === "confirmed" ? candidate.offeredTerm : null;
  const offering = offeringFor(course, term, offered);
  if (!offering.confirmed) checks.push(`${offeringText(offering, term)}: 그 학기 공식 시간표가 나오면 다시 확인하세요.`);
  if (course.title !== candidate.title) checks.push(`추천에 나온 이름은 '${candidate.title}'입니다. 저장은 과목코드(${course.courseId}) 기준으로 합니다.`);
  if (course.applicabilityStatus !== "applies") checks.push("내 학번·대학·트랙에 적용되는 과목인지 확인이 필요합니다.");
  if (candidate.sourceKind === "synthetic" || course.sourceStatus === "synthetic") checks.push("합성 표본입니다. 실제 학교 과목이 아닙니다.");
  else if (course.sourceStatus !== "verified") checks.push("출처가 확인되지 않은 과목 자료입니다.");
  const elsewhere = roadmap.items.filter((item) => item.courseId === course.courseId && item.term !== term).map((item) => item.term);
  if (elsewhere.length > 0) checks.push(`다른 학기(${elsewhere.join(", ")}) 계획에도 있는 과목입니다.`);
  const taken = history?.courses.filter((c) => c.courseCode.toUpperCase() === course.courseId.toUpperCase() && c.status !== "cancelled") ?? [];
  for (const record of taken) checks.push(`내 이력에 있는 과목입니다(${record.term} ${historyStatuses[record.status] ?? record.status}).`);
  return { ...common, name: `${course.title} (${course.courseId})`, checks, blocked: null };
}

function reviewProgram({ roadmap, profile, programs, now, history }: ApprovalInput, candidate: PlanCandidate): Found {
  const program = programs.find((p) => p.id === candidate.id);
  const status = program ? programStatus(program, profile, now) : "unknown";
  const checks: string[] = [];
  if (status === "unknown") checks.push("신청 일정과 대상이 확인되지 않았습니다. 공식 안내에서 확인하세요.");
  if (status === "upcoming" || status === "open") checks.push("신청은 이 서비스가 아니라 주관 기관에서 합니다.");
  if ((program?.source.kind ?? candidate.sourceKind) === "synthetic") checks.push("합성 표본입니다. 실제 프로그램이 아닙니다.");
  const points = program?.points ?? null;
  if (points !== null) checks.push("예정 포인트는 공고에 적힌 값입니다. 졸업에 얼마나 인정되는지는 학교가 정합니다.");
  let blocked: string | null = null;
  if (roadmap.activities === undefined) blocked = "이 서버는 아직 비교과 계획을 저장하지 못합니다.";
  else if (status === "closed") blocked = "모집이 끝난 프로그램입니다.";
  else if (status === "ineligible") blocked = "신청 대상이 아닌 프로그램입니다.";
  else if (program && history?.activities.some(a=>a.type==='program' && (a.url ? a.url===program.source.url : a.title.replace(/\s/g,'')===program.title.replace(/\s/g,'')))) blocked="이미 참여 이력에 있는 프로그램입니다.";
  else if (roadmap.activities?.some(a=>a.title===candidate.title)) blocked="이미 로드맵에 있는 비교과입니다.";
  // 추천 화면에 보인 이유를 그대로 쓴다. 역량 태그가 없는 공식 공고에 빈 "관련 역량:"을 남기지 않는다.
  const skills = program?.tags.map((tag) => skillLabels[tag]).join(" · ");
  const reason = candidate.reason ?? program?.matchReason ?? (skills ? `관련 역량: ${skills}` : null);
  return { name: candidate.title, points, blocked, checks, reason, source: program?.source ?? candidate.source ?? null, requirement: null };
}

/** expectedHistoryVersion은 추천 API가 알려 준 이력 version이 있을 때만 넣는다(모르는 서버는 이 칸을 거부한다). */
export const toRoadmapChange = (draft: Draft, expectedHistoryVersion?: number): RoadmapChange => ({
  expectedVersion: draft.baseVersion,
  items: toPayload(draft),
  activities: toActivities(draft),
  expectedHistoryVersion,
  reason: "추천에서 고른 항목을 넣음",
});
