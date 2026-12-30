import { calendarName } from "./terms";

/** 학교 자료에 최근 학기 성적이 실렸는지(서버 school_records.latest_state). source=semester면 성적조회(현학기) 화면에서 채운 것이다. */
export type LatestTermState = {
  term: string;
  status: "graded" | "partial" | "registered" | "missing";
  graded: number;
  total: number;
  source: "cumulative" | "semester";
  /** 학교 화면에 학기가 적혀 있지 않아 이 학기로 본 것. */
  assumed?: boolean;
  /** 성적 대신 학교가 적어 둔 안내. */
  notice?: string;
  /** 읽지 못했을 때 확인한 학교 화면의 구조. 이름·학번·성적은 들어 있지 않다. */
  checked?: string[];
};

/** 최근 학기 성적을 반영했는지, 아니면 왜 빠졌고 무엇을 하면 되는지 알린다. */
export function LatestTerm({ latest, excluded }: { latest?: LatestTermState; excluded?: string }) {
  if (!latest) return null;
  const name = calendarName(latest.term);
  const current = latest.source === "semester";
  const text = {
    graded: current
      ? `${name} 성적 ${latest.total}과목을 학교의 성적조회(현학기) 화면에서 가져왔습니다. 학교가 최종 확정하기 전에는 바뀔 수 있습니다.`
      : `${name} 확정 성적 ${latest.total}과목을 반영했습니다.`,
    partial: `${name}는 ${latest.total}과목 중 ${latest.graded}과목만 성적이 나왔습니다. 나머지는 수강 중으로 표시합니다.`,
    registered: `학교 화면에 ${name} 성적이 아직 비어 있어 ${latest.total}과목을 수강 중으로 표시합니다. 성적이 보이면 다시 불러오세요.`,
    missing: `학교의 성적조회(누적)에 ${name}가 아직 없고, 성적조회(현학기)에서도 과목을 읽지 못했습니다. 기말 수업평가를 하지 않았으면 학교가 성적을 늦게 보여 주니, 종합정보시스템에서 성적이 보이는지 먼저 확인하세요.`,
  }[latest.status];
  return (
    <div className="notice latest-term" role="status" data-testid="latest-term" data-status={latest.status}>
      <p>
        {text}
        {latest.assumed && ` 학교 화면에 학기가 적혀 있지 않아 ${name}로 넣었으니 과목이 맞는지 확인하세요.`}
        {excluded && ` 학교 누적 화면에는 이 학기가 아직 더해지지 않아, 누적 평점과 취득 학점은 ${name} 이전까지의 값입니다.`}
      </p>
      {latest.notice && <p>학교 안내: “{latest.notice}”</p>}
      {!!latest.checked?.length && (
        <details>
          <summary>확인한 학교 화면</summary>
          <p>학교에서는 성적이 보이는데 여기에 없다면 아래 내용을 알려 주세요. 이름·학번·성적은 들어 있지 않습니다.</p>
          <ul>{latest.checked.map((line) => <li key={line}>{line}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
