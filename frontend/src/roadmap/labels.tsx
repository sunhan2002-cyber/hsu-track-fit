import type { Roadmap, SourceStatus } from "./roadmapApi";

/**
 * 서버 값 → 화면 문구. 알 수 없는 값은 꾸미지 않고 원래 코드를 보여 준다.
 * 판정은 하지 않는다(예: "충족"은 서버가 target_met일 때만).
 */
const sourceLabels: Record<string, string> = { synthetic: "합성", verified: "검증", needs_review: "미확인" };
const sourceTitles: Record<string, string> = {
  synthetic: "시연용 합성 자료입니다. 공식 학사 요건이 아닙니다.",
  verified: "검증된 출처 또는 계산 규칙입니다.",
  needs_review: "아직 확인되지 않은 자료입니다.",
};

export function SourceBadge({ status }: { status: SourceStatus | undefined }) {
  const value = status ?? "unknown";
  return (
    <span className={`source-badge source-${value}`} title={sourceTitles[value] ?? "출처 상태를 알 수 없습니다."}>
      {sourceLabels[value] ?? value}
    </span>
  );
}

export const itemStatusLabel = (status: string) =>
  ({ planned: "계획", registered: "신청", completed: "이수", cancelled: "취소", failed: "미이수" })[status] ?? status;

/** 인정 상태는 서버만 정한다. 화면은 읽기만 한다. */
export const recognitionLabel = (status: string | undefined) =>
  status === undefined
    ? "저장 후 서버가 정함"
    : ({ approved: "인정됨", needs_review: "확인 전", rejected: "인정 안 됨" })[status] ?? status;

/** 이수구분. 값은 서버 schemas.Category와 같고, 이름은 학교 시간표의 구분(교필·선필교·일교·일선)을 따른다. */
export const courseCategories: Record<string, string> = {
  major_basic: "전공기초",
  major_required: "전공필수",
  major_elective: "전공선택",
  liberal_required: "필수교양",
  liberal_distribution: "선택필수교양",
  liberal_elective: "일반교양",
  free_elective: "일반선택",
};

/** 트랙과 무관한 이수구분. 교양과 일반선택에는 트랙을 적지 않는다. */
export const isTrackless = (category: string) => category.startsWith("liberal") || category === "free_elective";

/** 과목이 아닌 계획의 종류 (재겸 계약 week2-v1). 졸업 후 계획(after)은 적는 칸이 따로 있어 여기에 없다. */
export const activityKinds: Record<string, string> = { program: "비교과", system: "학사제도", external: "교외 활동" };
export const activityKindLabel = (kind: string) => activityKinds[kind] ?? (kind === "after" ? "졸업 후" : kind);

/** 줄을 바꿔 적은 글을 한 줄로. */
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** 단추 이름과 바뀐 내용에 적는 이름. 졸업 후 계획처럼 긴 글은 앞부분만 쓴다. */
export const brief = (text: string) => (text.length > 40 ? `${oneLine(text).slice(0, 40).trimEnd()}…` : oneLine(text));

export const issueStatusLabel = (status: string) =>
  ({ action_required: "조치 필요", needs_review: "확인 필요" })[status] ?? status;

/** 서버가 문구 없이 코드만 준 점검 결과의 설명. 판정은 서버 그대로이고, 모르는 코드는 코드로 보여 준다. */
const issueMessages: Record<string, string> = {
  RULE_NEEDS_REVIEW: "내 학번·대학·트랙이나 규칙 자료가 확인되지 않아 적용 여부를 판단하지 않았습니다.",
  RECOGNITION_NEEDS_REVIEW: "인정 여부가 확인되지 않아 취득 학점에 넣지 않았습니다.",
  DUPLICATE_COURSE: "같은 학기에 같은 과목이 또 있어 학점은 한 번만 셌습니다.",
  OFFERING_MISMATCH: "규칙에 적힌 개설 학기와 계획한 학기가 다릅니다.",
};
/** 계획이 여러 개일 때만 대표 계획의 이름. 하나뿐이면 어느 계획인지 적지 않는다. 서버는 대표를 맨 앞에 준다. */
export const mainName = (plans: readonly Roadmap[]) => (plans.length > 1 ? plans[0]!.name : null);

/** 코드를 따로 받지 않는 비교와 상담 자료에서 쓴다. */
export const issueText = (message: string) => issueMessages[message] ?? message;
export const issueMessage = ({ code, message }: { code: string; message: string }) => (message === code ? issueText(code) : message);

const areaUnits: Record<string, string> = { credits: "학점", points: "pt", course: "과목", evidence: "건" };
/** 졸업 점검의 값과 단위. 확인되지 않은 값을 0으로 적지 않는다. */
export const areaAmount = (value: number | null, metric: string | null) => (value === null ? "확인 필요" : `${value}${areaUnits[metric ?? ""] ?? ""}`);

export const actionKindLabel = (kind: string) =>
  ({ deadline: "신청·마감", plan_check: "계획 점검", learning: "학습", prerequisite: "선행 학습" })[kind] ?? kind;

const kstFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 서버 시각(시간대 포함 ISO)을 한국 시간으로. 해석할 수 없으면 원문을 그대로 보여 준다. */
export function formatKst(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : `${kstFormat.format(date)} (한국 시간)`;
}

/** http(s) 링크만 링크로 쓴다. 합성 일정의 sourceUrl=null을 실제 링크처럼 꾸미지 않는다. */
export function safeSourceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export const points = (value: number) => `${value.toLocaleString("ko-KR")}pt`;
/** 비교과를 마치면 받을 포인트. 학교가 인정한 포인트와 헷갈리지 않게 늘 '예정'을 붙인다. 모르면 null. */
export const expected = (value: number | null | undefined) => (value ? `예정 ${points(value)}` : null);
/** 활동 이름. 예정 포인트를 알면 함께 적는다. */
export const activityName = (title: string, value: number | null | undefined) => (value ? `${title} (${expected(value)})` : title);
export const credits = (value: number) => `${value}학점`;

const plainFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" });
/** 한국 시각을 2027-01-04 18:00으로. */
export const plainTime = (value: string) => plainFormat.format(new Date(value));
/** 한국 날짜를 2027-01-04로. 날짜만 온 값은 그대로 둔다. */
export const plainDay = (value: string) => (value.length === 10 ? value : plainTime(value).slice(0, 10));
