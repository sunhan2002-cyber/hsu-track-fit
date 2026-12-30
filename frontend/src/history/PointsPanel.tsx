import type { SchoolRecords } from "./SchoolRecordsImport";

type Points = NonNullable<SchoolRecords["points"]>;
type Award = { title: string; url: string; points: number | null; date: string | null };

/** 예전에 저장한 자료에는 활동별 점수가 없다. 날짜는 저장된 요약에서 읽고 점수는 지어내지 않는다. */
function awardsOf(points: Points): Award[] {
  const list: Award[] = points.awards ?? (points.activities ?? []).map((activity) => ({
    title: activity.title, url: activity.url, points: null, date: activity.summary?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null,
  }));
  return [...list].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}
const pt = (value: number) => value.toLocaleString("ko-KR");

/** 비교과 포인트와 참여 활동. 참여·지급 기록과 졸업 인정 포인트를 나누어 보여 준다. */
export function PointsPanel({ points, required }: { points: Points; required?: number }) {
  const awards = awardsOf(points);
  const years = [...new Set(awards.map((award) => award.date?.slice(0, 4) ?? ""))];
  const ratio = required ? Math.min(100, (points.recognizedPoints / required) * 100) : null;
  return (
    <div className="points-panel" data-testid="points-panel">
      <dl className="point-tiles">
        <div className="main"><dt>졸업 인정 포인트</dt><dd>{pt(points.recognizedPoints)}<small>pt</small></dd></div>
        <div><dt>전체 누적 포인트</dt><dd>{pt(points.totalPoints)}<small>pt</small></dd></div>
        <div><dt>참여 활동</dt><dd>{awards.length}<small>개</small></dd></div>
      </dl>
      {ratio !== null && (
        <div className="point-goal">
          <div role="progressbar" aria-label="졸업에 필요한 비교과 포인트" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio)}><i style={{ width: `${ratio}%` }} /></div>
          <p>졸업에 필요한 {pt(required!)}pt 중 {pt(Math.min(points.recognizedPoints, required!))}pt{points.recognizedPoints < required! ? ` · ${pt(required! - points.recognizedPoints)}pt 남음` : " · 기준 도달"}</p>
        </div>
      )}
      {awards.length === 0 ? <p>포인트를 받은 활동 기록이 없습니다.</p> : years.map((year) => (
        <section key={year} className="award-year" aria-label={year ? `${year}년 비교과` : "지급일 미표기 비교과"}>
          <h3>{year ? `${year}년` : "지급일 미표기"}</h3>
          <ul>
            {awards.filter((award) => (award.date?.slice(0, 4) ?? "") === year).map((award) => (
              <li key={award.url}>
                <a href={award.url} target="_blank" rel="noopener noreferrer">{award.title}</a>
                {award.date && <time dateTime={award.date}>{award.date.slice(5).replace("-", ".")}</time>}
                {award.points !== null && <strong>+{pt(award.points)}pt</strong>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="hint">활동별 점수는 학교 비교과 포털의 지급 기록입니다. 졸업 인정 여부나 수료·역량 습득을 뜻하지 않습니다.</p>
    </div>
  );
}
