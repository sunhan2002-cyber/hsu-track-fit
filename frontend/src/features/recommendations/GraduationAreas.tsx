import { evidenceUrl } from "./model";
import type { GraduationArea, GraduationPanel } from "./graduation";

const statuses: Record<string, string> = { met: "충족", missing: "부족", needs_review: "확인 필요" };
const units: Record<string, string> = { credits: "학점", course: "과목", points: "pt", evidence: "건" };

function Remaining({ area }: { area: GraduationArea }) {
  const unit = area.metric ? units[area.metric] : undefined;
  if (!unit || (area.remaining === null && area.projectedRemaining === null)) return null;
  return <dl className="recommendation-remaining">
    <div><dt>확정 잔여</dt><dd>{area.remaining === null ? "확인 필요" : `${area.remaining}${unit}`}</dd></div>
    <div><dt>예상 잔여</dt><dd>{area.projectedRemaining === null ? "확인 필요" : `${area.projectedRemaining}${unit}`}</dd></div>
  </dl>;
}

function AreaDetails({ area }: { area: GraduationArea }) {
  const sources = area.sources.flatMap((url) => {
    const safe = evidenceUrl({ url, kind: "official", label: "", checkedOn: "" });
    return safe ? [safe] : [];
  });
  return <>
    <p>{statuses[area.status] ?? area.status}</p>
    <Remaining area={area} />
    <p>{area.reason}</p>
    <p>출처 · {area.sourceStatus === "synthetic" ? "합성 규칙" : area.sourceStatus === "verified" ? "공식 자료" : "확인 필요"}</p>
    {sources.map((source, index) => <a key={source} href={source} target="_blank" rel="noreferrer">졸업 근거 {index + 1} 열기 (새 탭)</a>)}
  </>;
}

export function GraduationAreas({ panel, retry }: { panel: GraduationPanel; retry: () => void }) {
  if (panel.status !== "ready") return <div className="quiz-notice">
    <p role="status">{panel.status === "mismatch"
      ? "추천과 졸업 점검의 기준 버전이 달라 잔여를 표시할 수 없습니다."
      : "졸업 잔여를 불러올 수 없습니다."}</p>
    <button type="button" onClick={retry}>추천과 졸업 점검 다시 불러오기</button>
  </div>;
  if (!panel.areas.length) return <p>표시할 잔여 영역이 없습니다.</p>;
  return <div className="recommendation-grid" data-testid="recommendation-graduation">
    {panel.areas.map((area) => <article key={area.areaId} className="quiz-card quiz-stack" data-area={area.areaId}>
      <h4>{area.label}</h4><AreaDetails area={area} />
    </article>)}
  </div>;
}

export function RelatedGraduationArea({ ruleId, panel }: { ruleId?: string | null; panel?: GraduationPanel }) {
  if (!ruleId || panel?.status !== "ready") return null;
  const area = panel.areas.find((item) => item.ruleId === ruleId);
  if (!area) return null;
  return <details><summary>연결된 졸업 요건 · {area.label}</summary>
    <AreaDetails area={area} />
  </details>;
}
