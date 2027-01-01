import { useState } from "react";
import { Link } from "react-router";
import { CompareTable, type CompareRow } from "../components/CompareTable";
import { ErrorNotice } from "../components/ErrorNotice";
import { useAcademicsKey, useSessionResource } from "../session/SessionProvider";
import { useLatest } from "../session/useLatest";
import { changeText } from "./draft";
import { areaAmount, credits, issueStatusLabel, issueText } from "./labels";
import { planLink } from "./PlanPicker";
import type { ComparedPlan, Roadmap } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

const MAX = 3;
const keyOf = ({ roadmapId, version, maxCredits }: Roadmap) => [roadmapId, version, maxCredits].join("/");
const projected = ({ areas }: ComparedPlan, areaId: string) => areas.find((area) => area.areaId === areaId)?.projected ?? null;

type Props = {
  plans: readonly Roadmap[];
  selected: Roadmap;
  main: Roadmap;
  nameOf(courseId: string): string;
  working: boolean;
  onMain(plan: Roadmap): void;
};

/** 저장한 계획을 세 개까지 나란히 놓는다. 학점과 문제는 로드맵 점검, 졸업 점검과 같은 기준으로 서버가 계산한 값이다. */
export function PlanComparison({ plans, selected, main, nameOf, working, onMain }: Props) {
  const roadmapApi = useRoadmapApi();
  const [picked, setPicked] = useState(() => [...new Set([main, selected, ...plans].map(({ roadmapId }) => roadmapId))].slice(0, MAX));
  const shown = plans.length <= MAX ? plans : plans.filter(({ roadmapId }) => picked.includes(roadmapId));
  const loaded = useSessionResource((signal) => roadmapApi.compare(shown.map(({ roadmapId }) => roadmapId), signal), [shown.map(keyOf).join(), useAcademicsKey()]);
  const compared = useLatest(loaded) ?? [];
  // 이름과 대표는 방금 바꾼 값을 쓴다. 그사이 지운 계획은 보이지 않는다.
  const columns = compared.flatMap((row) => {
    const plan = shown.find(({ roadmapId }) => roadmapId === row.roadmap.roadmapId);
    if (!plan) return [];
    return [{
      id: plan.roadmapId,
      label: plan.name + (plan === main ? " (대표)" : ""),
      value: { ...row, roadmap: plan },
      head: (
        <>
          {plan.name} {plan === main && <span className="tag">대표</span>}
        </>
      ),
    }];
  });
  const areas = columns[0]?.value.areas.filter(({ minimum }) => minimum !== null) ?? [];
  const differs = ({ areaId }: { areaId: string }) => new Set(columns.map(({ value }) => projected(value, areaId))).size > 1;
  const same = areas.filter((area) => !differs(area));
  const terms = [...new Set(columns.flatMap(({ value }) => Object.keys(value.plannedCreditsByTerm)))].sort();
  const contents = ({ items, activities = [] }: Roadmap) => ({ items, activities });
  const rows: CompareRow<ComparedPlan>[] = [
    ["계획 학점", ({ plannedCredits, plannedCreditsByTerm }) => (
      <>
        <p className="combo-left">
          <b>{plannedCredits}</b>학점
        </p>
        <ul className="combo-courses">
          {terms.map((term) => (
            <li key={term}>
              {term} <b>{credits(plannedCreditsByTerm[term] ?? 0)}</b>
            </li>
          ))}
        </ul>
      </>
    )],
    ["확인할 문제", ({ issues }) => issues.length === 0 ? <p>없음</p> : (
      <details>
        <summary>{issues.length}개</summary>
        <ul className="combo-courses">
          {issues.map(({ message, status }, index) => (
            <li key={index}>
              <b>{issueStatusLabel(status)}</b> {issueText(message)}
            </li>
          ))}
        </ul>
      </details>
    )],
    ...areas.filter(differs).map((area): CompareRow<ComparedPlan> => [area.label, (value) => <p>{amount(projected(value, area.areaId), area)}</p>]),
    ["대표와 다른 점", ({ roadmap }) => <p>{roadmap === main ? "기준" : changeText(contents(main), contents(roadmap), nameOf)}</p>],
    ["고르기", ({ roadmap }) => (
      <>
        {roadmap === selected ? <p className="sub">지금 보는 안입니다.</p> : (
          <Link className="button small" to={planLink(roadmap)} aria-label={`${roadmap.name} 열기`}>
            이 안 열기
          </Link>
        )}
        {roadmap === main ? <p className="sub">대표 계획입니다.</p> : (
          <button type="button" className="small" disabled={working} aria-label={`${roadmap.name} 대표로 정하기`} onClick={() => onMain(roadmap)}>
            대표로 정하기
          </button>
        )}
      </>
    )],
  ];

  return (
    <div className="plan-compare">
      {plans.length > MAX && (
        <fieldset className="choice-chips">
          <legend>비교할 안 ({MAX}개까지)</legend>
          {plans.map(({ roadmapId, name }) => {
            const on = picked.includes(roadmapId);
            return (
              <label key={roadmapId}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={on ? shown.length <= 1 : shown.length >= MAX}
                  onChange={() => setPicked((ids) => (on ? ids.filter((id) => id !== roadmapId) : [...ids, roadmapId]))}
                />
                <span>{name}</span>
              </label>
            );
          })}
        </fieldset>
      )}
      {loaded.status === "error" ? (
        <ErrorNotice title="계획을 비교하지 못했습니다" error={loaded.error} onRetry={loaded.reload} />
      ) : columns.length === 0 ? (
        <p role="status">계획을 비교하는 중…</p>
      ) : (
        <>
          <CompareTable columns={columns} rows={rows} testId="plan-table" />
          {same.length > 0 && (
            <details>
              <summary>모든 안이 같은 졸업 기준 {same.length}개</summary>
              <ul className="combo-courses">
                {same.map((area) => (
                  <li key={area.areaId}>
                    {area.label} {amount(area.projected, area)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="hint">마지막으로 저장한 계획으로 비교합니다. 졸업 기준마다 적은 학점과 포인트는 지금까지의 값에 각 안의 계획을 더한 것이며 졸업 판정이 아닙니다.</p>
        </>
      )}
    </div>
  );
}

const amount = (value: number | null, { minimum, metric }: ComparedPlan["areas"][number]) => (value === null ? "확인 필요" : `${value} / ${areaAmount(minimum, metric)}`);
