import { Fragment, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ErrorNotice } from "../components/ErrorNotice";
import { credits, issueMessage, issueStatusLabel, safeSourceUrl, SourceBadge } from "./labels";
import type { Catalog, CheckItem, CreditLimits, Fix, FixExplanation, Issue, Roadmap } from "./roadmapApi";
import { courseLabel, ruleName } from "./rules";
import { termName } from "./terms";
import type { PlanCheck } from "./usePlanCheck";
import { useRoadmapApi } from "./useRoadmapApi";

/** 문제 한 줄: 상태, 까닭, 근거. 수정안이 있으면 아래에 붙인다. */
export function IssueList({ issues, catalog, items, children }: {
  issues: readonly Issue[];
  catalog: Catalog;
  /** 점검한 계획의 과목. 문제와 관련된 줄을 이름으로 적는 데 쓴다. */
  items: readonly Pick<CheckItem, "itemId" | "courseId" | "term">[];
  children?(issue: Issue): ReactNode;
}) {
  if (issues.length === 0) return <p data-testid="no-issues">발견된 문제가 없습니다(불러온 규칙 기준).</p>;
  const itemText = (itemId: string) => {
    const item = items.find((i) => i.itemId === itemId);
    return item ? `${courseLabel(item.courseId, catalog)} · ${item.term}` : `항목 ${itemId}`;
  };
  return (
    <ul className="issue-list" data-testid="issues">
      {issues.map((issue, index) => {
        const url = safeSourceUrl(issue.sourceUrl);
        return (
          <li key={issue.key ?? `${issue.ruleId}:${issue.code}:${index}`} data-code={issue.code} data-status={issue.status}>
            <p>
              <span className="tag">{issueStatusLabel(issue.status)}</span> {issueMessage(issue)}
              {/* '확인 필요'라고 이미 적은 줄에 같은 뜻의 '미확인'을 또 붙이지 않는다. */}
              {issue.code !== "COURSE_MISSED" && !(issue.status === "needs_review" && issue.sourceStatus === "needs_review") && <> <SourceBadge status={issue.sourceStatus} /></>}
            </p>
            <p className="subtle">
              {ruleName(issue.ruleId, catalog)}
              {/* 학점이 넘친 학기는 과목이 많고 위 카드에 그대로 보이므로 늘어놓지 않는다. */}
              {issue.itemIds.length > 0 && issue.itemIds.length <= 3 && <> · 관련 항목: {issue.itemIds.map(itemText).join(", ")}</>}
              {url && (
                <>
                  {" · "}
                  <a href={url} target="_blank" rel="noreferrer">
                    공식 안내 열기
                  </a>
                </>
              )}
            </p>
            {children?.(issue)}
          </li>
        );
      })}
    </ul>
  );
}

export const PROBLEMS_ID = "plan-problems";
export const showProblems = () => document.getElementById(PROBLEMS_ID)?.scrollIntoView?.({ block: "start" });

type Props = {
  check: PlanCheck;
  roadmap: Roadmap;
  catalog: Catalog;
  /** 지금 화면의 계획. */
  items: readonly CheckItem[];
  /** items가 저장본과 다르면 true. 설명을 물을 때도 같은 계획을 보낸다. */
  dirty: boolean;
  locked: boolean;
  /** 방금 적용한 수정안. 그 뒤에 다른 것을 고쳤으면 null. */
  applied: string | null;
  onApply(fix: Fix): void;
  onUndo(): void;
  /** 학기당 최대 학점을 저장한 뒤 부른다. */
  onLimit(maxCredits: number | null): void;
};

/**
 * 계획 문제와 수정안. 문제와 수정안, 적용한 뒤의 학점과 필수과목 상태는 모두 서버가 계산한다.
 * 저장하지 않은 계획을 점검하고, 학생이 고른 안만 편집본에 옮긴다. 저장은 학생이 따로 한다.
 */
export function ProblemsSection({ check, roadmap, catalog, items, dirty, locked, applied, onApply, onUndo, onLimit }: Props) {
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set());
  const pass = (key: string, on: boolean) =>
    setPassed((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const { result, checking, error } = check;
  const limits = result?.checks.limits;
  return (
    <section id={PROBLEMS_ID} className="problems" aria-labelledby={`${PROBLEMS_ID}-title`} aria-busy={checking}>
      <header className="section-head">
        <h2 id={`${PROBLEMS_ID}-title`}>계획 문제와 수정안</h2>
        {checking && <p role="status">{result ? "바뀐 계획을 다시 점검하는 중…" : "점검하는 중…"}</p>}
      </header>
      {applied && (
        <div className="notice" role="status" data-testid="fix-applied">
          <p>
            <b>{applied}</b> 안을 계획에 옮겼습니다. 저장하기를 눌러야 확정됩니다.
          </p>
          <button type="button" className="small" disabled={locked} onClick={onUndo}>
            적용 되돌리기
          </button>
        </div>
      )}
      {error !== null && <ErrorNotice title="점검하지 못했습니다" error={error} onRetry={check.reload} />}
      {result && error === null && (
        <IssueList issues={result.checks.issues} catalog={catalog} items={items}>
          {(issue) => {
            const { key = issue.code, fixes = [] } = issue;
            if (issue.fixedWith) return <p className="subtle">위 문제의 수정안을 적용하면 함께 풀립니다.</p>;
            if (fixes.length === 0) return null;
            if (passed.has(key)) {
              return (
                <p className="subtle">
                  그대로 두기로 했습니다.{" "}
                  <button type="button" className="link-button" onClick={() => pass(key, false)}>
                    수정안 {fixes.length}개 다시 보기
                  </button>
                </p>
              );
            }
            return (
              <>
                <Fixes
                  key={JSON.stringify(fixes)}
                  issueKey={key}
                  fixes={fixes}
                  roadmapId={roadmap.roadmapId}
                  items={dirty ? [...items] : undefined}
                  disabled={locked || checking}
                  onApply={onApply}
                  onPass={() => pass(key, true)}
                />
                {issue.code === "COURSE_MISSED" && fixes.some(({ changes }) => changes.some(({ op }) => op === "add")) && (
                  <p className="hint">남은 자리와 수업 시간은 이 앱이 알 수 없습니다. 다른 과목을 넣기 전에 종합정보시스템의 수강신청 화면에서 확인하세요.</p>
                )}
              </>
            );
          }}
        </IssueList>
      )}
      {limits && <LimitForm key={String(roadmap.maxCredits)} roadmap={roadmap} limits={limits} disabled={locked} onSaved={onLimit} />}
    </section>
  );
}

const change = (before: number, after: number) => (before === after ? `${credits(after)} 그대로` : `${credits(before)}에서 ${credits(after)}으로`);

function Fixes({ issueKey, fixes, roadmapId, items, disabled, onApply, onPass }: {
  issueKey: string;
  fixes: readonly Fix[];
  roadmapId: string;
  items: CheckItem[] | undefined;
  disabled: boolean;
  onApply(fix: Fix): void;
  onPass(): void;
}) {
  const roadmapApi = useRoadmapApi();
  const id = useId();
  const waiting = useRef(false); // 화면이 다시 그려지기 전에 두 번 눌려도 한 번만 묻는다
  const [told, setTold] = useState<{ busy: boolean; value: FixExplanation | null; error: unknown }>({ busy: false, value: null, error: null });
  const pair = fixes.length > 1;
  const explain = () => {
    if (waiting.current) return;
    waiting.current = true;
    const finish = (next: Partial<typeof told>) => {
      waiting.current = false;
      setTold({ busy: false, value: null, error: null, ...next });
    };
    setTold({ busy: true, value: null, error: null });
    roadmapApi.explainFixes(roadmapId, issueKey, items).then((value) => finish({ value }), (error: unknown) => finish({ error }));
  };
  const textOf = (fix: Fix) => told.value?.options.find((option) => option.id === fix.id)?.text;
  return (
    <div className="fix-area">
      <div className="fixes">
        {fixes.map((fix) => (
          <article key={fix.id} className="fix" aria-labelledby={`${id}-${fix.id}`} data-fix={fix.id}>
            <h3 id={`${id}-${fix.id}`}>
              {pair && <span className="tag">{fix.id}안</span>} {fix.title}
            </h3>
            <ul>
              {fix.changes.map((item, index) => (
                <li key={index}>
                  {item.text !== fix.title && item.text}
                  <small>{item.note}</small>
                </li>
              ))}
            </ul>
            <dl className="facts">
              {fix.terms.map(({ term, before, after }) => (
                <Fragment key={term}>
                  <dt>{termName(term)}</dt>
                  <dd>{change(before, after)}</dd>
                </Fragment>
              ))}
              {fix.requirement && (
                <>
                  <dt>{fix.requirement.label}</dt>
                  <dd>
                    {change(fix.requirement.before, fix.requirement.after)} (기준 {credits(fix.requirement.minimum)})
                  </dd>
                </>
              )}
            </dl>
            <p className="sub">
              {fix.solved ? "적용하면 이 문제가 사라집니다." : fix.left.length > 0 ? `${fix.left.join(", ")}은(는) 남은 학기에 넣을 자리를 찾지 못했습니다.` : "적용해도 이 문제의 일부가 남습니다."}
              {fix.alsoSolved.length > 0 && ` 다른 문제 ${fix.alsoSolved.length}개도 함께 풀립니다.`}
            </p>
            {fix.newIssues.length > 0 && <p className="sub">새로 생기는 문제: {fix.newIssues.join(" ")}</p>}
            {textOf(fix) && <p className="fix-told">{textOf(fix)}</p>}
            <button type="button" className="primary" disabled={disabled} onClick={() => onApply(fix)} aria-label={`${fix.title} 적용`}>
              이 안 적용
            </button>
          </article>
        ))}
      </div>
      {told.value && (
        <div className="fix-summary" role="status" data-testid="fix-explanation" data-mode={told.value.mode}>
          <p>{told.value.summary}</p>
          {told.value.notice && <p className="hint">{told.value.notice}</p>}
          <p className="hint">
            {told.value.mode === "rules" ? "AI 없이 계산한 값으로 쓴 설명입니다." : "AI가 계산 결과를 풀어 쓴 설명입니다. 학번과 성적, 이수내역은 보내지 않습니다."}
            {told.value.mode === "ai" && ` 오늘 AI를 ${told.value.remainingToday}번 더 쓸 수 있습니다.`}
          </p>
        </div>
      )}
      {told.error !== null && <ErrorNotice title="설명을 불러오지 못했습니다" error={told.error} onRetry={explain} />}
      <div className="buttons">
        {!told.value && (
          <button type="button" className="small" disabled={disabled || told.busy} onClick={explain}>
            {told.busy ? "설명을 쓰는 중…" : pair ? `${fixes.length === 2 ? "두" : "세"} 안의 차이 설명 듣기` : "이 안의 설명 듣기"}
          </button>
        )}
        <button type="button" className="small bare" onClick={onPass}>
          그대로 두기
        </button>
      </div>
    </div>
  );
}

/** 학생이 정한 학기당 최대 학점. 학교 상한과 따로 점검한다. */
function LimitForm({ roadmap, limits, disabled, onSaved }: { roadmap: Roadmap; limits: CreditLimits; disabled: boolean; onSaved(maxCredits: number | null): void }) {
  const roadmapApi = useRoadmapApi();
  const [value, setValue] = useState(roadmap.maxCredits?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const url = safeSourceUrl(limits.sourceUrl);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onSaved((await roadmapApi.setSettings(roadmap.roadmapId, { maxCredits: value.trim() === "" ? null : Number(value) })).maxCredits ?? null);
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="check-options" onSubmit={save} aria-label="학기당 최대 학점">
      <label>
        내가 정한 학기당 최대 학점
        <input type="number" inputMode="decimal" min={1} max={100} step="any" placeholder="정하지 않음" value={value} disabled={disabled || saving} onChange={(e) => setValue(e.target.value)} />
      </label>
      <button type="submit" disabled={disabled || saving}>
        {saving ? "저장하는 중…" : "이 학점으로 점검"}
      </button>
      {limits.school !== null && (
        <p className="hint">
          이보다 많이 담은 학기를 알려 드립니다. 비워 두면 학교의 신청 상한({credits(limits.school)}, 조건을 채우면 {credits(limits.school + (limits.extra ?? 0))})만 점검합니다.
          {url && (
            <>
              {" "}
              <a href={url} target="_blank" rel="noreferrer">
                {limits.sourceTitle}
              </a>
            </>
          )}
        </p>
      )}
      {error !== null && <ErrorNotice title="저장하지 못했습니다" error={error} />}
    </form>
  );
}
