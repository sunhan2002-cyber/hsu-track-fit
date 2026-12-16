import type { SourceStatus } from "./roadmapApi";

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

export const issueStatusLabel = (status: string) =>
  ({ action_required: "조치 필요", needs_review: "확인 필요" })[status] ?? status;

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
export const credits = (value: number) => `${value}학점`;
