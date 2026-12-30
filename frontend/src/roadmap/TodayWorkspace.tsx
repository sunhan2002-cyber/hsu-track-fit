import { Link } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useSessionResource } from "../session/SessionProvider";
import { CheckSection } from "./CheckSection";
import { actionKindLabel, formatKst, safeSourceUrl, SourceBadge } from "./labels";
import type { Action, Today } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

/**
 * 이번 주 할 일 (W1R2-GH-04 / W1-FIX-GH-02). 가장 최근에 저장한 로드맵 기준.
 * 행동 순서는 서버(선한 rank_actions)가 정한다. topAction만 첫 행동으로, next·later는 따로 보여 준다.
 */
export function TodayWorkspace() {
  const roadmapApi = useRoadmapApi();
  const data = useSessionResource(async (signal) => {
    const [catalog, roadmaps] = await Promise.all([roadmapApi.catalog(signal), roadmapApi.list(signal)]);
    const roadmap = roadmaps[0] ?? null;
    const today = roadmap ? await roadmapApi.today(roadmap.roadmapId, signal) : null;
    return { catalog, roadmap, today };
  });

  if (data.status === "idle" || data.status === "loading") return <p role="status">이번 주 할 일을 불러오는 중…</p>;
  if (data.status === "error") {
    return <ErrorNotice title="이번 주 할 일을 불러오지 못했습니다" error={data.error} onRetry={data.reload} />;
  }
  const { catalog, roadmap, today } = data.value;
  if (!roadmap || !today) {
    return (
      <div className="notice">
        <p>로드맵을 만들면 졸업 계획에서 할 일도 여기에 나옵니다.</p>
        <Link to={paths.roadmap}>로드맵 만들기</Link>
      </div>
    );
  }

  return (
    <>
      <p className="subtle" data-testid="today-meta">
        로드맵 <code>{roadmap.roadmapId}</code> · version {today.version} 기준 · 기준 시각 {formatKst(today.today.asOf)}{" "}
        <button type="button" onClick={data.reload}>
          다시 불러오기
        </button>
      </p>
      {today.version !== roadmap.version && (
        <p className="notice" role="status">
          할 일은 version {today.version}, 로드맵 목록은 version {roadmap.version}입니다. 다시 불러오세요.
        </p>
      )}
      <ActionLists today={today.today} />
      <CheckSection roadmap={roadmap} catalog={catalog} heading="계획 문제와 비교과 준비량" />
    </>
  );
}

export function ActionLists({ today }: { today: Today }) {
  return (
    <div className="action-lists">
      <section aria-labelledby="top-action">
        <h2 id="top-action">가장 먼저 할 일</h2>
        {today.topAction ? (
          <ActionCard action={today.topAction} testId="top-action-card" />
        ) : (
          <p data-testid="no-top-action">지금 바로 할 일이 없습니다.</p>
        )}
      </section>
      <section aria-labelledby="next-actions">
        <h2 id="next-actions">이어서 할 일</h2>
        <ActionList actions={today.nextActions} empty="이어서 할 일이 없습니다." testId="next-actions" />
      </section>
      <section aria-labelledby="later-actions">
        <h2 id="later-actions">나중에 할 일</h2>
        <p className="hint">7일보다 뒤에 마감되거나, 아직 시작 전이거나, 확인되지 않은 일정입니다.</p>
        <ActionList actions={today.laterActions} empty="나중에 할 일이 없습니다." testId="later-actions" />
      </section>
      {today.excludedActionIds.length > 0 && (
        <p className="hint" data-testid="excluded-actions">
          마감이 지났거나 끝난 일정 {today.excludedActionIds.length}개는 목록에서 뺐습니다.
        </p>
      )}
    </div>
  );
}

function ActionList({ actions, empty, testId }: { actions: Action[]; empty: string; testId: string }) {
  if (actions.length === 0) return <p data-testid={`${testId}-empty`}>{empty}</p>;
  return (
    <ul className="action-list" data-testid={testId}>
      {actions.map((action) => (
        <li key={action.actionId}>
          <ActionCard action={action} />
        </li>
      ))}
    </ul>
  );
}

function ActionCard({ action, testId }: { action: Action; testId?: string }) {
  const due = formatKst(action.dueAt);
  const from = formatKst(action.availableFrom);
  const url = safeSourceUrl(action.sourceUrl);
  return (
    <article className="action-card" data-testid={testId} data-action-id={action.actionId} data-kind={action.kind}>
      <p>
        <span className="tag">{actionKindLabel(action.kind)}</span> {action.reason} <SourceBadge status={action.sourceStatus} />
        {action.status === "needs_review" && <span className="tag">확인 필요</span>}
      </p>
      <p className="subtle">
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
      {action.kind === "plan_check" && <Link to={paths.roadmap}>로드맵에서 고치기</Link>}
      {action.kind === "learning" && (
        <Link to={`${paths.quests}?${new URLSearchParams(action.courseId ? { mode: "play", courseId: action.courseId } : { mode: "play" })}`}>
          문항 풀러 가기
        </Link>
      )}
    </article>
  );
}
