import { useCallback, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { isApiError, STUDENT_CHANGED } from "../api/client";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { skillLabels, type HistorySignal, type PlanPreview, type Profile } from "../features/recommendations/model";
import { Recommendations } from "../features/recommendations/Recommendations";
import { createHistoryApi, type History } from "../history/historyApi";
import { skillLevels } from "../history/records";
import { usePicks, useReloadPlan } from "../plan/PlanProvider";
import { mainName } from "../roadmap/labels";
import type { Roadmap } from "../roadmap/roadmapApi";
import { termSuggestions } from "../roadmap/terms";
import { useRoadmapApi } from "../roadmap/useRoadmapApi";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { ApprovalPanel } from "./ApprovalPanel";
import { awaitsEngine, createRecommendationLoader, type EngineStatus, type LoadRecommendation, type Recommendation } from "./recommendationsApi";

/**
 * 추천 → 승인 → 로드맵 저장 (W2-GH-03).
 * 후보 선택 화면은 김우영 `Recommendations`를 그대로 쓰고, 확인한 미리보기(PlanPreview)만 받아 승인 절차를 붙인다.
 * 과목 후보와 졸업 잔여는 지금 학생으로 추천 API에서 받고, 저장 이력의 역량(학생이 직접 고른 것)은 추천 근거로 더한다.
 * children은 기본 추천 위에 놓는 상담이다. 승인 확인은 그보다 위에 열어, 무엇을 저장하는지 먼저 보게 한다.
 */
export function RecommendationWorkspace({ student, load, children }: { student: Student; load?: LoadRecommendation; children?: ReactNode }) {
  const { api } = useSession();
  const picks = usePicks();
  const [top, setTop] = useState<HTMLElement | null>(null);
  const roadmapApi = useRoadmapApi();
  const historyApi = useMemo(() => createHistoryApi(api, student.studentId), [api, student.studentId]);
  const [samples, setSamples] = useState(false);
  const loadFromServer = useMemo(() => createRecommendationLoader(api, samples), [api, samples]);
  const history = useSessionResource((signal) => historyApi.get(signal));
  const plan = useSessionResource(async (signal) => {
    const [catalog, roadmaps] = await Promise.all([roadmapApi.catalog(signal), roadmapApi.list(signal)]);
    return { catalog, roadmap: roadmaps[0] ?? null, main: mainName(roadmaps) };
  });
  const [notice, setNotice] = useState<string | null>(null);
  const settled = (status: string) => status === "ready" || status === "error";
  return (
    <>
      <div ref={setTop} className="approval-place" />
      {children}
      {!settled(history.status) || !settled(plan.status) ? (
        <p role="status">이력과 로드맵을 불러오는 중…</p>
      ) : (
        <>
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          {history.status === "error" && (
            <ErrorNotice title="이력을 불러오지 못해 이력 근거 없이 추천합니다" error={history.error} onRetry={history.reload} />
          )}
          {plan.status === "error" && (
            <ErrorNotice title="로드맵을 불러오지 못해 지금은 후보만 볼 수 있습니다" error={plan.error} onRetry={plan.reload} />
          )}
          <RecommendationFlow
            student={student}
            history={history.status === "ready" ? history.value : null}
            plan={plan.status === "ready" ? plan.value : null}
            load={load ?? loadFromServer}
            samples={samples}
            onSamples={setSamples}
            top={top}
            onReload={(message) => {
              setNotice(message);
              picks.clear();
              history.reload();
              plan.reload();
            }}
          />
        </>
      )}
    </>
  );
}

type Plan = { catalog: Awaited<ReturnType<ReturnType<typeof useRoadmapApi>["catalog"]>>; roadmap: Roadmap | null; main: string | null };

type FlowProps = {
  student: Student;
  history: History | null;
  plan: Plan | null;
  load: LoadRecommendation;
  samples: boolean;
  onSamples(on: boolean): void;
  /** 승인 확인을 여는 자리. */
  top: HTMLElement | null;
  onReload(message: string): void;
};

function RecommendationFlow({ student, history, plan, load, samples, onSamples, top, onReload }: FlowProps) {
  const { api, verifyWithServer } = useSession();
  const picks = usePicks();
  const reloadPlan = useReloadPlan();
  // 우영 화면은 profile·load가 바뀔 때마다 추천을 새로 받으므로 값이 바뀔 때만 새로 만든다.
  const goal = history?.goal ?? student.goal;
  const profile = useMemo<Profile>(
    () => ({ studentId: student.studentId, trackIds: student.trackIds ?? [], cohortYear: student.cohortYear, goal }),
    [student, goal],
  );
  const tagged = useMemo(() => (history?.activities ?? []).filter((activity) => activity.skill !== null), [history]);
  const [excluded, setExcluded] = useState<readonly string[]>([]);
  const signals = useMemo<HistorySignal[]>(
    () =>
      tagged
        .filter((activity) => !excluded.includes(activity.recordId))
        .map(({ type, title, skill, level }) => ({ type: type === "portfolio" ? "portfolio" : "activity", label: title, tag: skill!, level: level ?? "demonstrated" })),
    [tagged, excluded],
  );
  /** 추천 화면이 지금 보여 주는 자료. 엔진 상태를 알리고, 승인 화면에서 이유·출처를 찾을 때 쓴다. */
  const [shown, setShown] = useState<Recommendation | null>(null);
  const loadWithHistory = useCallback<LoadRecommendation>(
    async (current, signal) => {
      try {
        const result = await load(current, signal);
        const data = { ...result, observed: [...signals, ...result.observed] };
        if (!signal.aborted) setShown(data); // 취소된 이전 요청의 늦은 답은 쓰지 않는다
        return data;
      } catch (error) {
        if (isApiError(error, STUDENT_CHANGED) && !signal.aborted) verifyWithServer();
        throw error;
      }
    },
    [load, signals, verifyWithServer],
  );

  const [roadmap, setRoadmap] = useState(plan?.roadmap ?? null);
  const [recommendationRevision, refreshRecommendations] = useState(0);
  const [approval, setApproval] = useState<{ id: number; preview: PlanPreview; data: Recommendation | null } | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const openApproval = (preview: PlanPreview) => {
    setCancelled(false);
    setApproval((current) => ({ id: (current?.id ?? 0) + 1, preview, data: shown }));
  };

  return (
    <>
      {cancelled && (
        <p className="notice" role="status">
          승인을 취소했습니다. 저장한 것은 없습니다. 담은 후보는 그대로 있으니 '로드맵에 넣기'를 다시 누르면 됩니다.
        </p>
      )}
      {plan && !roadmap && (
        <p className="notice">
          이 학생의 로드맵이 아직 없어 후보를 저장할 수 없습니다. <Link to={paths.roadmap}>로드맵 만들기</Link>
        </p>
      )}
      <Recommendations profile={profile} load={loadWithHistory} onConfirmPreview={plan && roadmap ? openApproval : undefined}
        notice={
          <EngineNotice
            status={shown?.engineStatus}
            samples={samples}
            onSamples={(on) => {
              setApproval(null);
              picks.clear();
              onSamples(on);
            }}
            onRetry={() => onReload("추천을 다시 받았습니다.")}
          />
        }
        client={api} roadmapVersion={roadmap?.version} refreshRevision={recommendationRevision} onScopeMismatch={verifyWithServer} />
      <section aria-labelledby="basis-title">
        <h3 id="basis-title">추천에 쓰는 이력</h3>
        <HistoryBasis history={history} />
        {tagged.length > 0 && (
          <fieldset className="history-signals">
            <legend>추천에 반영할 저장 이력</legend>
            {tagged.map((activity) => (
              <label key={activity.recordId}>
                <input
                  type="checkbox"
                  checked={!excluded.includes(activity.recordId)}
                  onChange={(e) => {
                    setApproval(null);
                    picks.clear();
                    setExcluded((ids) => (e.target.checked ? ids.filter((id) => id !== activity.recordId) : [...ids, activity.recordId]));
                  }}
                />{" "}
                {activity.title} · {skillLabels[activity.skill!]} · {skillLevels[activity.level ?? "demonstrated"]}
              </label>
            ))}
            <p className="hint">바꾸면 추천을 새로 받으며, 담은 후보는 처음부터 다시 고릅니다.</p>
          </fieldset>
        )}
      </section>
      {approval && plan && roadmap && top && createPortal(
        <ApprovalPanel
          key={approval.id}
          profile={profile}
          preview={approval.preview}
          data={approval.data}
          catalog={plan.catalog}
          history={history}
          basis={roadmap}
          main={plan.main}
          terms={termSuggestions(student.term)}
          onSaved={(next) => {
            setRoadmap(next);
            picks.clear();
            reloadPlan();
            if (shown?.basis?.roadmapVersion !== undefined && shown.engineStatus !== "failed") {
              refreshRecommendations((revision) => revision + 1);
            }
          }}
          onClose={() => {
            setApproval(null);
            setCancelled(true);
          }}
          onReload={onReload}
        />,
        top,
      )}
    </>
  );
}

const engineNotices: Record<string, string> = {
  unavailable: "이 서버에는 과목 추천 조회가 아직 없습니다. 비교과·진로 후보는 고를 수 있습니다.",
  not_connected: "과목 추천 엔진이 아직 연결되지 않아, 졸업 규칙이 정한 필수 과목이 있을 때만 과목이 나옵니다. 비교과·진로 후보는 고를 수 있습니다.",
  failed: "과목 추천을 만들지 못했습니다. 졸업 규칙이 정한 필수 과목과 졸업 잔여, 비교과·진로 후보는 그대로 고를 수 있습니다.",
};

type EngineNoticeProps = { status: EngineStatus | undefined; samples: boolean; onSamples(on: boolean): void; onRetry(): void };

/**
 * 과목 순위를 만들지 못한 이유. 규칙 추천은 이와 상관없이 보인다. 다시 받기는 학생이 누를 때만 한다(유료 호출 자동 반복 금지).
 * 합성 표본은 엔진이 연결되기 전에 선택·승인 화면을 확인하는 용도라 기본으로 꺼 둔다.
 */
function EngineNotice({ status, samples, onSamples, onRetry }: EngineNoticeProps) {
  const text = status && engineNotices[status];
  if (!text) return null;
  return (
    <div className="notice" data-testid="engine-notice" data-engine={status}>
      <p role="status">{text}</p>
      {awaitsEngine(status) && (
        <label className="check-line">
          <input type="checkbox" checked={samples} onChange={(e) => onSamples(e.target.checked)} /> 화면 확인용 합성 표본 과목도 보기 ('(표본)'은 이 학생의 추천 결과가
          아닙니다)
        </label>
      )}
      {status === "failed" && (
        <button type="button" onClick={onRetry}>
          과목 추천 다시 받기
        </button>
      )}
    </div>
  );
}

function HistoryBasis({ history }: { history: History | null }) {
  const link = <Link to={paths.history}>내 이력</Link>;
  if (!history || history.version === 0) return <p>저장한 이력이 없어 이력 근거 없이 추천합니다. {link}에서 적을 수 있고, 비워 두어도 됩니다.</p>;
  return (
    <p data-testid="history-basis">
      저장한 이력: 과목 {history.courses.length}개, 활동 {history.activities.length}개(저장본 {history.version}). 과목은 이미 들은 과목을 빼는 데 쓰고, 과목·활동 이름은 관련 주제를 찾는 데
      씁니다. 활동의 역량은 직접 고른 것만 반영합니다. {link}에서 고칠 수 있습니다. <Link to={paths.review}>학기 돌아보기</Link>에 과목 소감을 남기면 잘 맞은 방식과 더 배우고 싶은 주제에 가까운 과목을 앞에
      둡니다.
    </p>
  );
}
