import type { RecommendationBasis } from "./graduation";

export const skillLabels = {
  presentation: "발표", writing: "글쓰기", research: "자료 조사", collaboration: "협업", portfolio: "포트폴리오",
};
export type Skill = keyof typeof skillLabels;
export const offeringLabels = { confirmed: "개설 확인", past: "과거 개설 참고", unverified: "개설 미확인" };

export type Source = { label: string; url?: string; checkedOn: string; kind: "official" | "synthetic" };
export type Profile = {
  studentId: string;
  trackIds: readonly string[];
  cohortYear: number | null;
  goal: string | null;
};
type Eligibility = "all" | "unknown" | { trackIds: readonly string[] };

export type Program = {
  id: string; title: string; organizer: string; eligibility: Eligibility;
  tags: readonly Skill[]; source: Source;
  relevanceScore?:number;matchReason?:string;
  application: { opensAt: string; closesAt: string } | null;
  /** 공고 카드에 적힌 포인트. 적혀 있지 않으면 null. */
  points?: number | null;
};
export type CourseCandidate = {
  id: string; courseId: string; title: string; kind: "major" | "general"; term: string;
  offering: "confirmed" | "past" | "unverified";
  tags: readonly Skill[]; reason: string; source: Source; ruleId?: string | null;
  /** 이 과목의 순서에 반영한 과목 소감(학기 돌아보기). up은 앞으로, down은 뒤로 보냈다. */
  notes?: readonly { effect: "up" | "down"; text: string }[];
};
export type GraduationRequirement = {
  ruleId: string; area: string; status: string; remainingCredits: number | null; explanation: string; source?: Source;
};
export type HistorySignal = {
  type: "course" | "activity" | "portfolio"; label: string; tag: Skill; level: "demonstrated" | "needs-practice";
};
export type RecommendationData = {
  programs?:readonly Program[];
  programNotice?:string;
  careerContext?: {goal: string | null; interests: string[]; activities: string[]};
  historyNotice?: string;
  kind: "synthetic" | "connected";
  basis?: RecommendationBasis;
  observed: readonly HistorySignal[];
  courses: readonly CourseCandidate[];
  graduation: readonly GraduationRequirement[] | null;
};
export type RecommendationLoader = (profile: Profile, signal: AbortSignal) => Promise<RecommendationData>;

export type PlanCandidate = { kind: "major" | "general" | "program"; id: string; title: string; courseId?: string; sourceKind?: Source["kind"]; offeredTerm?: string; offering?: CourseCandidate["offering"];
  /** 추천 질문으로 고른 후보의 이유와 출처. 기본 추천 목록에 없는 과목일 때 승인 화면이 쓴다. */
  reason?: string; source?: Source };
export type PlanPreview = { studentId: string; term: string; goal: string | null; items: readonly PlanCandidate[] };

type ProgramStatus = "upcoming" | "open" | "closed" | "ineligible" | "unknown";

export function programStatus(program: Program, profile: Profile, now: number): ProgramStatus {
  // A known closing time still closes a program whose eligibility is not confirmed.
  if(program.application && program.source.kind === "official" && evidenceUrl(program.source) && program.source.checkedOn.trim()) {
    const start=Date.parse(program.application.opensAt),end=Date.parse(program.application.closesAt);
    if(Number.isFinite(start)&&Number.isFinite(end)&&start<end&&now>=end)return "closed";
  }
  if (program.eligibility === "unknown" ||
      (program.eligibility !== "all" && profile.trackIds.length === 0)) return "unknown";
  if (program.eligibility !== "all" && !program.eligibility.trackIds.some((id) => profile.trackIds.includes(id))) return "ineligible";
  if (!program.application || !program.source.label.trim() || !program.source.checkedOn.trim() ||
      (program.source.kind === "official" && !evidenceUrl(program.source))) return "unknown";
  const opens = Date.parse(program.application.opensAt);
  const closes = Date.parse(program.application.closesAt);
  if (!Number.isFinite(opens) || !Number.isFinite(closes) || !Number.isFinite(now) || opens >= closes) return "unknown";
  if (now >= closes) return "closed";
  return now < opens ? "upcoming" : "open";
}

export function evidenceUrl(source: Source) {
  try {
    const url = new URL(source.url ?? "");
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function observedGaps(history: readonly HistorySignal[]) {
  const gaps = new Set(history.filter((item) => item.level === "needs-practice").map((item) => item.tag));
  for (const item of history) {
    if (item.level === "demonstrated") gaps.delete(item.tag);
  }
  return gaps;
}

export function recommendPrograms(
  programs: readonly Program[], profile: Profile, direct: readonly Skill[], history: readonly HistorySignal[],
  exploration: readonly Skill[], now: number,
) {
  const inferred = observedGaps(history);
  const seen = new Set<string>();
  return programs.flatMap((program) => {
    if (seen.has(program.id)) return [];
    seen.add(program.id);
    const status = programStatus(program, profile, now);
    const input = program.tags.filter((tag) => direct.includes(tag));
    const estimated = program.tags.filter((tag) => inferred.has(tag) && !direct.includes(tag));
    const related = program.tags.filter((tag) => exploration.includes(tag));
    const score = input.length * 100 + estimated.length * 10 + related.length + (program.relevanceScore??0);
    return [{ program, status, input, estimated, related, score }];
  }).sort((a, b) => {
    const blocked = (status: ProgramStatus) => Number(status === "closed" || status === "ineligible");
    return blocked(a.status) - blocked(b.status) || b.score - a.score || a.program.id.localeCompare(b.program.id);
  });
}
