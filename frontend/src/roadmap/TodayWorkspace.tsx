import { Link } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { Icon } from "../components/Icon";
import { useSessionResource } from "../session/SessionProvider";
import { CheckSection } from "./CheckSection";
import { actionKindLabel, formatKst, issueMessage, mainName, safeSourceUrl, SourceBadge } from "./labels";
import type { Action, Today } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

/**
 * 이번 주 할 일 (W1R2-GH-04 / W1-FIX-GH-02). 저장한 대표 로드맵 기준.
 * 행동 순서는 서버(선한 rank_actions)가 정한다. topAction만 첫 행동으로, next·later는 따로 보여 준다.
 */
export function TodayWorkspace() {
  const roadmapApi = useRoadmapApi();
  const data = useSessionResource(async (signal) => {
    const [catalog, roadmaps] = await Promise.all([roadmapApi.catalog(signal), roadmapApi.list(signal)]);
    const roadmap = roadmaps[0] ?? null;
    const today = roadmap ? await roadmapApi.today(roadmap.roadmapId, signal) : null;
    return { catalog, roadmap, today, main: mainName(roadmaps) };
  });

  if (data.status === "idle" || data.status === "loading") return <p role="status">이번 주 할 일을 불러오는 중…</p>;
  if (data.status === "error") {
    return <ErrorNotice title="이번 주 할 일을 불러오지 못했습니다" error={data.error} onRetry={data.reload} />;
  }
  const { catalog, roadmap, today, main } = data.value;
  if (!roadmap || !today) {
    return (
      <div className="notice">
        <p>로드맵을 만들면 졸업 계획에서 할 일도 여기에 나옵니다.</p>
        <p>
          <Link className="button small" to={paths.roadmap}>
            로드맵 만들기
          </Link>
        </p>
      </div>
    );
  }

  return (
    <>
      <section aria-labelledby="plan-actions">
        <header className="section-head">
          <div>
            <h2 id="plan-actions">로드맵에서 할 일</h2>
            <p className="sub" data-testid="today-meta">
              {main ? `대표 계획 '${main}'` : "저장한 로드맵"} 기준 · {formatKst(today.today.asOf)}
            </p>
          </div>
          <button type="button" onClick={data.reload}>
            <Icon name="refresh" size={18} />
            다시 불러오기
          </button>
        </header>
        {today.version !== roadmap.version && (
          <p className="notice" role="status">
            할 일은 저장본 {today.version}, 로드맵 목록은 저장본 {roadmap.version} 기준입니다. 다시 불러오세요.
          </p>
        )}
        <ActionLists today={today.today} />
      </section>
      <CheckSection roadmap={roadmap} catalog={catalog} heading="계획 문제와 비교과 준비량" />
    </>
  );
}

export function ActionLists({ today }: { today: Today }) {
  return (
    <div className="todos">
      <section className="todo" aria-labelledby="top-action">
        <h3 id="top-action">가장 먼저 할 일</h3>
        {today.topAction ? (
          <ActionCard action={today.topAction} testId="top-action-card" />
        ) : (
          <p data-testid="no-top-action">지금 바로 할 일이 없습니다.</p>
        )}
      </section>
      <section className="todo" aria-labelledby="next-actions">
        <h3 id="next-actions">이어서 할 일</h3>
        <ActionList actions={today.nextActions} empty="이어서 할 일이 없습니다." testId="next-actions" />
      </section>
      <section className="todo" aria-labelledby="later-actions">
        <h3 id="later-actions">나중에 할 일</h3>
        <ActionList actions={today.laterActions} empty="나중에 할 일이 없습니다." testId="later-actions" />
        <p className="hint">7일보다 뒤에 마감되거나, 아직 시작 전이거나, 확인되지 않은 일정입니다.</p>
      </section>
      {today.excludedActionIds.length > 0 && (
        <p className="hint" data-testid="excluded-actions">
          마감이 지났거나 끝난 일정 {today.excludedActionIds.length}개는 목록에서 뺐습니다.
        </p>
      )}
    </div>
  );
}

/** 문구와 출처가 같은 계획 점검은 한 줄로 묶는다. 어떤 규칙인지는 아래 '계획 문제'에 하나씩 나온다. 순서는 서버가 준 그대로다. */
function joinSame(actions: Action[]) {
  const rows: { action: Action; count: number }[] = [];
  for (const action of actions) {
    const same = rows.find(
      ({ action: first }) =>
        action.kind === "plan_check" &&
        first.kind === "plan_check" &&
        first.reason === action.reason &&
        first.status === action.status &&
        first.sourceStatus === action.sourceStatus &&
        first.sourceUrl === action.sourceUrl,
    );
    if (same) same.count += 1;
    else rows.push({ action, count: 1 });
  }
  return rows;
}

function ActionList({ actions, empty, testId }: { actions: Action[]; empty: string; testId: string }) {
  if (actions.length === 0) return <p data-testid={`${testId}-empty`}>{empty}</p>;
  return (
    <ul className="todo-rows" data-testid={testId}>
      {joinSame(actions).map(({ action, count }) => (
        <li key={action.actionId}>
          <ActionCard action={action} count={count} />
        </li>
      ))}
    </ul>
  );
}

function ActionCard({ action, count = 1, testId }: { action: Action; count?: number; testId?: string }) {
  const due = formatKst(action.dueAt);
  const from = formatKst(action.availableFrom);
  const url = safeSourceUrl(action.sourceUrl);
  return (
    <article className="action-card" data-testid={testId} data-action-id={action.actionId} data-kind={action.kind}>
      <p>
        <span className="tag">{actionKindLabel(action.kind)}</span> <b>{issueMessage({ code: action.reason, message: action.reason })}</b> <SourceBadge status={action.sourceStatus} />
        {action.status === "needs_review" && <> <span className="tag">확인 필요</span></>}
      </p>
      <p className="sub">
        {count > 1 && `같은 점검 ${count}개 · `}
        {due ? `마감 ${due}` : "기한 없음"}
        {from && ` · 시작 ${from}`}
        {" · "}
        {url ? (
          <a href={url} target="_blank" rel="noreferrer">
            출처
          </a>
        ) : action.sourceStatus === "synthetic" ? (
          action.kind === "deadline" ? "합성 일정 — 출처 링크 없음" : "합성 자료 — 출처 링크 없음"
        ) : (
          "출처 링크 없음"
        )}
      </p>
      {action.kind === "plan_check" && (
        <Link className="button small" to={paths.roadmap} state={{ problems: true }}>
          로드맵에서 고치기
        </Link>
      )}
      {action.kind === "learning" && (
        <Link className="button small" to={`${paths.quests}?${new URLSearchParams(action.courseId ? { mode: "play", courseId: action.courseId } : { mode: "play" })}`}>
          문항 풀러 가기
        </Link>
      )}
    </article>
  );
}
