import { useState } from "react";
import { Link, useLocation } from "react-router";
import { paths } from "../app/paths";
import { Icon } from "../components/Icon";
import { ChangeList } from "../components/SaveDock";
import { termName } from "../roadmap/terms";
import { usePicks, usePlan } from "./PlanProvider";
import { summarize, type PlanSummary, type Progress } from "./records";

const kindNames = { major: "전공", general: "교양·일반선택", program: "비교과" };

/**
 * 내 계획. 어느 화면에서나 지금까지의 학점과 다음 학기 계획, 아직 저장하지 않은 내용을 보여 주고 저장 단추를 같은 자리에 둔다.
 * 좁은 화면에서는 아래 막대로 접히고, 누르면 펼쳐진다.
 */
export function PlanPanel() {
  const plan = usePlan();
  const picks = usePicks();
  const { pathname } = useLocation();
  const [openAt, setOpenAt] = useState<string | null>(null);
  if (!plan) return null;
  const open = openAt === pathname; // 다른 화면으로 옮기면 접는다
  const summary = plan.records ? summarize(plan.records, plan.catalog) : null;
  const count = picks.items.length;
  // 휴대폰에서는 저장할 것이 있는 화면에서만 아래 막대를 보인다.
  const busy = plan.docked || count > 0;
  return (
    <aside className="plan" aria-label="내 계획" data-open={open} data-busy={busy}>
      <button type="button" className="plan-toggle" aria-expanded={open} aria-controls="plan-body" onClick={() => setOpenAt(open ? null : pathname)}>
        <span>
          <b>내 계획</b>
          <small>{summary ? (summary.earned === null ? "취득 학점 확인 필요" : `취득 ${summary.earned}${summary.required === null ? "" : ` / ${summary.required}`}학점`) : "불러오는 중"}</small>
        </span>
        <Icon name="open" />
      </button>
      <div className="plan-body" id="plan-body">
        <h2>내 계획</h2>
        {summary ? <Totals summary={summary} /> : plan.failed ? null : <p role="status">저장된 기록을 불러오는 중…</p>}
        {plan.failed && (
          <p role="alert" className="plan-note">
            계획을 불러오지 못했습니다.{" "}
            <button type="button" className="link-button" onClick={plan.reload}>
              다시 불러오기
            </button>
          </p>
        )}
        <div ref={plan.setChanges} />
        {count > 0 && (
          <ChangeList
            title={`담아 둔 추천 ${count}개`}
            changes={picks.items.map((item) => ({ key: `${item.kind}:${item.id}`, title: item.title, note: `${kindNames[item.kind]} · 아직 저장 전`, undo: "빼기", onUndo: () => picks.toggle(item) }))}
          />
        )}
        {summary && pathname !== paths.roadmap && <Terms summary={summary} hasRoadmap={plan.records?.roadmap != null} />}
        {summary && <Checks summary={summary} />}
      </div>
      <div className="plan-dock">
        <div ref={plan.setDock} />
        {!plan.docked && (
          <Link className="button primary" to={count > 0 ? paths.recommendations : paths.roadmap}>
            {count > 0 ? `담은 ${count}개 확인하고 넣기` : plan.records && !plan.records.roadmap ? "첫 로드맵 만들기" : "로드맵 열기"}
          </Link>
        )}
      </div>
    </aside>
  );
}

function Totals({ summary: { earned, required, studying, planned, unknown, basis, stale } }: { summary: PlanSummary }) {
  const width = (value: number) => ({ width: `${Math.min(100, (value / required!) * 100)}%` });
  const label = `취득 학점 ${earned === null ? "확인 필요" : `${earned}학점`}${required === null ? "" : `, 기준 ${required}학점`}`;
  return (
    <div className="plan-total">
      <p data-testid="plan-earned">
        {earned === null ? (
          "취득 학점 확인 필요"
        ) : (
          <>
            <b>{earned}</b>
            {required === null ? "학점 취득" : ` / ${required}학점 취득`}
          </>
        )}
      </p>
      {required !== null && (
        <div className="meter" role="img" aria-label={label}>
          {earned !== null && <i style={width(earned)} />}
          {studying > 0 && <i data-kind="studying" style={width(studying)} />}
          {planned > 0 && <i data-kind="planned" style={width(planned)} />}
        </div>
      )}
      <p className="plan-legend">
        {earned !== null && (
          <span>
            <i aria-hidden="true" /> 취득 {earned}
          </span>
        )}
        <span>
          <i data-kind="studying" aria-hidden="true" /> 수강 중 {studying}
        </span>
        <span>
          <i data-kind="planned" aria-hidden="true" /> 계획 {planned}
        </span>
      </p>
      <p className="plan-note" data-testid="plan-basis">
        {basis}
        {earned !== null && studying + planned > 0 && ` · 모두 마치면 ${earned + studying + planned}학점`}
        {unknown > 0 && ` · 학점을 모르는 계획 ${unknown}개는 뺐습니다`}
        {earned === null && !stale && (
          <>
            {" "}
            <Link to={paths.history}>성적 불러오기</Link>
          </>
        )}
      </p>
      {stale && (
        <p role="status" className="plan-note">
          학교 자료를 불러온 뒤 이력을 고쳤습니다. <Link to={paths.history}>성적을 다시 불러오세요.</Link>
        </p>
      )}
    </div>
  );
}

function Terms({ summary: { terms, missing }, hasRoadmap }: { summary: PlanSummary; hasRoadmap: boolean }) {
  return (
    <div className="plan-terms">
      {terms.slice(0, 4).map(({ term, credits, names }) => (
        <section key={term}>
          <h3>
            {termName(term)} <span>{credits}학점</span>
          </h3>
          <ul>
            {names.slice(0, 6).map((name, index) => (
              <li key={index}>{name}</li>
            ))}
            {names.length > 6 && <li>이 밖에 {names.length - 6}개</li>}
          </ul>
        </section>
      ))}
      {terms.length === 0 && <p className="plan-note">{hasRoadmap ? "아직 계획한 과목이 없습니다." : "아직 로드맵이 없습니다."}</p>}
      {missing.slice(0, 3).map(({ code, title }) => (
        <p key={code} className="plan-gap">
          필수 과목 {title}을(를) 아직 안 넣었어요
        </p>
      ))}
    </div>
  );
}

const state = ({ value, minimum, unit }: Progress) => (value === null ? "확인 필요" : minimum === null ? `${value}${unit}` : `${value} / ${minimum}${unit}`);

function Checks({ summary: { parts } }: { summary: PlanSummary }) {
  return (
    <section className="plan-checks" aria-labelledby="plan-checks-title">
      <h3 id="plan-checks-title">졸업 점검</h3>
      <dl>
        {parts.map((part) => (
          <div key={part.label} data-short={part.value !== null && part.minimum !== null && part.value < part.minimum}>
            <dt>{part.label}</dt>
            <dd data-testid={`plan-${part.label}`}>{state(part)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
