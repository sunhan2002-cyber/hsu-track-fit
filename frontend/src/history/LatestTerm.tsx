import { calendarName } from "./terms";

/** 학교 자료에 최근 학기 성적이 실렸는지(서버 school_records.latest_state). source=semester면 학기별 성적 화면에서 채운 것이다. */
export type LatestTermState = {
  term: string;
  status: "graded" | "partial" | "registered" | "missing";
  graded: number;
  total: number;
  source: "cumulative" | "semester";
};

/** 최근 학기 성적을 반영했는지, 아니면 왜 빠졌고 무엇을 하면 되는지 알린다. */
export function LatestTerm({ latest, excluded }: { latest?: LatestTermState; excluded?: string }) {
  if (!latest) return null;
  const name = calendarName(latest.term);
  const text = {
    graded: `${name} 확정 성적 ${latest.total}과목을 반영했습니다.`,
    partial: `${name}은 ${latest.total}과목 중 ${latest.graded}과목만 성적이 나왔습니다. 나머지는 수강 중으로 표시합니다.`,
    registered: `학교 화면에 ${name} 성적이 아직 비어 있어 ${latest.total}과목을 수강 중으로 표시합니다. 성적이 보이면 다시 불러오세요.`,
    missing: `학교 성적 화면에 ${name} 과목이 아직 없습니다. 종합정보시스템에서 성적이 보이는지 확인한 뒤 다시 불러오거나, 성적표 파일을 올리세요.`,
  }[latest.status];
  return (
    <p className="notice" role="status" data-testid="latest-term" data-status={latest.status}>
      {text}
      {excluded && ` 학교 누적 화면에는 이 학기가 아직 더해지지 않아, 누적 평점과 취득 학점은 ${name} 이전까지의 값입니다.`}
    </p>
  );
}
