import { useState, type FormEvent, type ReactNode } from "react";
import { ErrorNotice } from "../components/ErrorNotice";
import { credits, points, SourceBadge } from "./labels";
import { IssueList } from "./Problems";
import type { Catalog, CheckResult, Progress, Roadmap } from "./roadmapApi";
import { usePlanCheck, type PlanCheck } from "./usePlanCheck";

/**
 * 저장된 로드맵의 계획 문제, 학점, 비교과 준비량. 계산은 서버(선한 도메인)가 하고 여기서는 표시만 한다.
 * roadmap.version이 바뀌면(저장 후) 다시 불러온다.
 */
export function CheckSection({ roadmap, catalog, heading }: { roadmap: Roadmap; catalog: Catalog; heading: string }) {
  const [remainingTerms, setRemainingTerms] = useState<number>();
  const check = usePlanCheck(roadmap, { remainingTerms });
  return (
    <CheckDetails check={check} roadmap={roadmap} catalog={catalog} heading={heading} onRemainingTerms={setRemainingTerms}>
      {(result) => (
        <>
          <h3>계획 문제</h3>
          <IssueList issues={result.checks.issues} catalog={catalog} items={roadmap.items} />
        </>
      )}
    </CheckDetails>
  );
}

/** 학점과 비교과 준비량. children에는 그 위에 더 보여 줄 것을 넣는다. */
export function CheckDetails({ check: { result, checking, error, reload }, roadmap, catalog, heading, dirty = false, onRemainingTerms, children }: {
  check: PlanCheck;
  roadmap: Roadmap;
  catalog: Catalog;
  heading: string;
  /** 저장하지 않은 계획을 점검한 것인지. */
  dirty?: boolean;
  onRemainingTerms(terms: number | undefined): void;
  children?(result: CheckResult): ReactNode;
}) {
  return (
    <section className="check-section" aria-labelledby="check-heading">
      <h2 id="check-heading">
        {heading} <small>({dirty ? "저장하지 않은 계획까지 넣어 계산" : `저장본 ${roadmap.version} 기준`})</small>
      </h2>
      {error !== null && <ErrorNotice title="점검하지 못했습니다" error={error} onRetry={reload} />}
      {!result && checking && <p role="status">점검하는 중…</p>}
      {result && error === null && (
        <div className="check-view" data-testid="check-result" data-version={result.version} aria-busy={checking}>
          {result.version !== roadmap.version && !checking && (
            <p className="notice" role="status">
              서버의 로드맵은 저장본 {result.version}입니다(화면은 저장본 {roadmap.version}). 다른 곳에서 수정됐을 수 있으니 다시 불러오세요.
            </p>
          )}
          <p className="hint">
            불러온 규칙만 점검했으며 졸업 가능 여부는 판정하지 않습니다.
            {result.checks.assessmentStatus === "needs_review" && " 일부 규칙은 확인이 필요합니다."}
          </p>
          {children?.(result)}
          <Credits of={result.checks.credits} />
          <h3>비교과 준비량</h3>
          <ProgressView progress={result.progress} catalog={catalog} />
        </div>
      )}
      <RemainingTermsForm onApply={onRemainingTerms} />
    </section>
  );
}

function Credits({ of: { plannedCredits, plannedCreditsByTerm, earnedCredits } }: { of: CheckResult["checks"]["credits"] }) {
  const byTerm = Object.entries(plannedCreditsByTerm);
  return (
    <dl className="facts" data-testid="credits">
      <dt>계획 학점</dt>
      <dd data-testid="planned-credits">{credits(plannedCredits)}</dd>
      <dt>학기별</dt>
      <dd>{byTerm.length === 0 ? "계획 없음" : byTerm.map(([term, value]) => `${term}: ${credits(value)}`).join(", ")}</dd>
      <dt>로드맵 항목 중 인정된 취득 학점</dt>
      <dd>{credits(earnedCredits)}</dd>
    </dl>
  );
}

function RemainingTermsForm({ onApply }: { onApply(terms: number | undefined): void }) {
  const [value, setValue] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onApply(value.trim() === "" ? undefined : Number(value));
  };
  return (
    <form className="check-options" onSubmit={submit} aria-label="비교과 준비량 조건">
      <label>
        남은 학기 수 (선택)
        <input type="number" inputMode="numeric" min={0} max={20} step={1} value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <button type="submit">이 조건으로 다시 점검</button>
    </form>
  );
}

function progressStatus(progress: Progress): string {
  switch (progress.status) {
    case "target_met":
      return "목표 충족";
    case "in_progress":
      return "진행 중";
    case "no_remaining_terms":
      return "남은 학기 없음 — 목표까지 부족";
    case "needs_review":
      return progress.targetPoints === null
        ? "목표 미확인 — 계산 보류"
        : "남은 학기를 입력하면 학기당 필요량을 계산합니다";
    default:
      return progress.status;
  }
}

/** 미확인 목표를 충족으로 표시하지 않는다. "충족"은 서버 status가 target_met일 때만 쓴다. */
export function ProgressView({ progress, catalog }: { progress: Progress; catalog: Catalog }) {
  const targets = catalog.rules.filter((rule) => rule.kind === "points_target");
  // 학교 화면에서 읽은 목표면 그 출처를, 아니면 적용된 규칙의 출처를 보인다.
  const source = progress.sourceStatus ?? (targets.length === 1 ? targets[0].sourceStatus : null);
  return (
    <div className="progress-view">
      <dl className="facts" data-testid="progress" data-status={progress.status}>
        <dt>상태</dt>
        <dd data-testid="progress-status">{progressStatus(progress)}</dd>
        <dt>목표</dt>
        <dd>
          {progress.targetPoints === null ? "미확인 (적용 목표가 확정되지 않음)" : points(progress.targetPoints)}{" "}
          {source && <SourceBadge status={source} />}
        </dd>
        <dt>{progress.sourceStatus === "verified" ? "졸업 인정 포인트" : "승인된 기록 합계"}</dt>
        <dd>{points(progress.approvedPoints)}</dd>
        <dt>남은 양</dt>
        <dd>{progress.remainingPoints === null ? "계산 보류" : points(progress.remainingPoints)}</dd>
        {progress.plannedPoints > 0 && (
          <>
            <dt>계획한 비교과의 예정 포인트</dt>
            <dd>{points(progress.plannedPoints)}</dd>
            <dt>계획대로 받으면 남는 양</dt>
            <dd>{progress.projectedRemainingPoints === null ? "계산 보류" : points(progress.projectedRemainingPoints)}</dd>
          </>
        )}
        <dt>남은 학기</dt>
        <dd>{progress.remainingTerms === null ? "입력하지 않음" : `${progress.remainingTerms}학기`}</dd>
        <dt>학기당 필요량</dt>
        <dd data-testid="average-per-term">
          {progress.averagePerTerm !== null
            ? points(progress.averagePerTerm)
            : progress.status === "no_remaining_terms"
              ? "계산할 수 없음 (남은 학기 0)"
              : "계산 보류"}
        </dd>
      </dl>
      <p className="hint">
        {progress.sourceStatus === "verified"
          ? "학교 누적성적 화면의 기준과 학교가 졸업 기준으로 인정한 포인트입니다."
          : "승인된 기록만 합산합니다. 예정이거나 확인되지 않은 기록은 포함하지 않습니다."}
        {progress.plannedPoints > 0
          ? " 예정 포인트는 공고에 적혀 있거나 내가 적은 값이라 남은 양과 학기당 필요량에서 빼지 않았습니다. 졸업에 얼마나 인정되는지는 학교가 정합니다."
          : " 계획한 비교과에 예정 포인트를 적으면 계획대로 받았을 때 남는 양도 보여 줍니다."}
        {source === "synthetic" && " 목표는 시연용 합성 규칙이며 공식 기준이 아닙니다."}
      </p>
    </div>
  );
}
