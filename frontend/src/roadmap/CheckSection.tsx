import { useState, type FormEvent } from "react";
import { ErrorNotice } from "../components/ErrorNotice";
import { useAcademicsKey, useSessionResource } from "../session/SessionProvider";
import { credits, issueMessage, issueStatusLabel, points, SourceBadge } from "./labels";
import type { Catalog, CheckOptions, CheckResult, Progress, Roadmap } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

/** 과목 목록 응답(catalog.rules)에 없는 규칙. 이름만 붙인다. */
const systemRules: Record<string, string> = {
  "SYSTEM-CREDIT-COUNT": "학점 계산 점검",
  "USER-MAX-CREDITS": "학생이 정한 학기당 최대 학점",
  "HSU-REG-T1-REQUIRED-15": "졸업 점검 · 제1트랙 전공필수",
  "HSU-REG-T2-REQUIRED-15": "졸업 점검 · 제2트랙 전공필수",
  "CATALOG-REQUIRED-1": "최근 시간표 · 제1트랙 전공필수",
  "CATALOG-REQUIRED-2": "최근 시간표 · 제2트랙 전공필수",
};

type Props = {
  roadmap: Roadmap;
  catalog: Catalog;
  /** 저장하지 않은 편집이 있는지. 점검은 저장된 version만 대상으로 한다. */
  dirty?: boolean;
  heading?: string;
};

/**
 * 저장된 로드맵 version의 점검·비교과 준비량. 계산은 서버(선한 도메인)가 하고 여기서는 표시만 한다.
 * roadmap.version이 바뀌면(저장 후) 다시 불러온다.
 */
export function CheckSection({ roadmap, catalog, dirty = false, heading = "점검 결과" }: Props) {
  const roadmapApi = useRoadmapApi();
  const [options, setOptions] = useState<CheckOptions>({});
  const check = useSessionResource(
    (signal) => roadmapApi.check(roadmap.roadmapId, options, signal),
    [roadmap.roadmapId, roadmap.version, options.maxCredits ?? null, options.remainingTerms ?? null, useAcademicsKey()],
  );

  return (
    <section className="check-section" aria-labelledby="check-heading">
      <h2 id="check-heading">
        {heading} <small>(저장본 {roadmap.version} 기준)</small>
      </h2>
      {dirty && <p className="hint">저장하지 않은 변경은 아직 점검에 반영되지 않았습니다. 저장하면 다시 점검합니다.</p>}
      <CheckOptionsForm options={options} onApply={setOptions} />
      {(check.status === "idle" || check.status === "loading") && <p role="status">점검하는 중…</p>}
      {check.status === "error" && <ErrorNotice title="점검하지 못했습니다" error={check.error} onRetry={check.reload} />}
      {check.status === "ready" && <CheckView result={check.value} roadmap={roadmap} catalog={catalog} />}
    </section>
  );
}

function CheckOptionsForm({ options, onApply }: { options: CheckOptions; onApply(next: CheckOptions): void }) {
  const [maxCredits, setMaxCredits] = useState(options.maxCredits?.toString() ?? "");
  const [remainingTerms, setRemainingTerms] = useState(options.remainingTerms?.toString() ?? "");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parse = (text: string) => (text.trim() === "" ? undefined : Number(text));
    onApply({ maxCredits: parse(maxCredits), remainingTerms: parse(remainingTerms) });
  };
  return (
    <form className="check-options" onSubmit={submit}>
      <label>
        학기당 최대 학점 (선택)
        <input type="number" inputMode="decimal" min={0} step="any" value={maxCredits} onChange={(e) => setMaxCredits(e.target.value)} />
      </label>
      <label>
        남은 학기 수 (선택)
        <input type="number" inputMode="numeric" min={0} step={1} value={remainingTerms} onChange={(e) => setRemainingTerms(e.target.value)} />
      </label>
      <button type="submit">이 조건으로 다시 점검</button>
    </form>
  );
}

function CheckView({ result, roadmap, catalog }: { result: CheckResult; roadmap: Roadmap; catalog: Catalog }) {
  const { checks, progress } = result;
  const courseTitle = (courseId: string) => {
    const course = catalog.courses.find((c) => c.courseId === courseId);
    return course ? `${course.title} (${courseId})` : courseId;
  };
  const itemText = (itemId: string) => {
    const item = roadmap.items.find((i) => i.itemId === itemId);
    return item ? `${courseTitle(item.courseId)} · ${item.term}` : `항목 ${itemId}`;
  };
  const ruleText = (ruleId: string) => {
    if (systemRules[ruleId]) return systemRules[ruleId];
    const rule = catalog.rules.find((r) => r.ruleId === ruleId);
    const courseId = rule?.parameters?.courseId;
    if (rule?.kind === "required_course" && typeof courseId === "string") return `필수과목 ${courseTitle(courseId)}`;
    if (rule?.kind === "offering" && typeof courseId === "string") return `개설 학기 규칙 · ${courseTitle(courseId)}`;
    if (rule?.kind === "points_target") return `비교과 목표 규칙 · ${ruleId}`;
    return ruleId;
  };
  const byTerm = Object.entries(checks.credits.plannedCreditsByTerm);

  return (
    <div className="check-view" data-testid="check-result" data-version={result.version}>
      {result.version !== roadmap.version && (
        <p className="notice" role="status">
          서버의 로드맵은 저장본 {result.version}입니다(화면은 저장본 {roadmap.version}). 다른 곳에서 수정됐을 수 있으니 다시 불러오세요.
        </p>
      )}
      <p className="hint">
        불러온 규칙만 점검했으며 졸업 가능 여부는 판정하지 않습니다.
        {checks.assessmentStatus === "needs_review" && " 일부 규칙은 확인이 필요합니다."}
      </p>
      <dl className="facts" data-testid="credits">
        <dt>계획 학점</dt>
        <dd data-testid="planned-credits">{credits(checks.credits.plannedCredits)}</dd>
        <dt>학기별</dt>
        <dd>{byTerm.length === 0 ? "계획 없음" : byTerm.map(([term, value]) => `${term}: ${credits(value)}`).join(", ")}</dd>
        <dt>로드맵 항목 중 인정된 취득 학점</dt>
        <dd>{credits(checks.credits.earnedCredits)}</dd>
      </dl>

      <h3>계획 문제</h3>
      {checks.issues.length === 0 ? (
        <p data-testid="no-issues">발견된 문제가 없습니다(불러온 규칙 기준).</p>
      ) : (
        <ul className="issue-list" data-testid="issues">
          {checks.issues.map((issue, index) => (
            <li key={`${issue.ruleId}:${issue.code}:${index}`} data-code={issue.code}>
              <p>
                <strong>{issueStatusLabel(issue.status)}</strong> {issueMessage(issue)} <SourceBadge status={issue.sourceStatus} />
              </p>
              <p className="subtle">
                {ruleText(issue.ruleId)}
                {issue.itemIds.length > 0 && <> · 관련 항목: {issue.itemIds.map(itemText).join(", ")}</>}
              </p>
            </li>
          ))}
        </ul>
      )}

      <h3>비교과 준비량</h3>
      <ProgressView progress={progress} catalog={catalog} />
    </div>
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
          ? "학교 누적성적 화면의 기준과 학교가 졸업 기준으로 인정한 포인트입니다. 예정인 비교과는 넣지 않았습니다."
          : "승인된 기록만 합산합니다. 예정이거나 확인되지 않은 기록은 포함하지 않습니다."}
        {source === "synthetic" && " 목표는 시연용 합성 규칙이며 공식 기준이 아닙니다."}
      </p>
    </div>
  );
}
