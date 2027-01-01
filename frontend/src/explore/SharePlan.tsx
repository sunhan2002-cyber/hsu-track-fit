import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { isApiError } from "../api/client";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { useRoadmapApi } from "../roadmap/useRoadmapApi";
import { useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useAction } from "../session/useAction";
import { useLatest } from "../session/useLatest";
import type { ExploreApi, ShareDraft, SharedRoadmap, ShareText } from "./exploreApi";
import { SharedBody } from "./SharedBody";

const MAX_TITLE = 40;
const MAX_JOB = 40;
const MAX_INTRO = 200;

/** 저장한 내 계획 하나를 골라, 다른 학생에게 보일 모습을 미리 보고 익명으로 공개한다. */
export function SharePlan({ student, exploreApi, asked }: { student: Student; exploreApi: ExploreApi; asked: string }) {
  const roadmapApi = useRoadmapApi();
  const [, setParams] = useSearchParams();
  const loaded = useSessionResource(
    async (signal) => {
      const plans = await roadmapApi.list(signal);
      const plan = plans.find(({ roadmapId }) => roadmapId === asked) ?? plans[0]; // 고르지 않았거나 그사이 지운 계획이면 대표 계획
      return { plans, draft: plan ? await exploreApi.draft(plan.roadmapId, signal) : null };
    },
    [asked],
  );
  const latest = useLatest(loaded);
  const back = (
    <p>
      <Link to={paths.explore}>로드맵 찾기로 돌아가기</Link>
    </p>
  );
  if (loaded.status === "error") {
    return (
      <>
        {back}
        <ErrorNotice title="공개할 계획을 불러오지 못했습니다" error={loaded.error} onRetry={loaded.reload} />
      </>
    );
  }
  if (!latest) return <p role="status">내 계획을 불러오는 중…</p>;
  const { plans, draft } = latest;
  const choice = plans.length > 1 && draft && (
    <label>
      공개할 계획
      <select value={draft.roadmapId} disabled={loaded.status !== "ready"} onChange={(event) => setParams({ share: event.target.value }, { replace: true, preventScrollReset: true })}>
        {plans.map(({ roadmapId, name, isMain }) => (
          <option key={roadmapId} value={roadmapId}>
            {name}
            {isMain && " (대표)"}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      {back}
      {draft && (draft.preview.terms.length > 0 || draft.published) ? (
        <ShareForm key={draft.roadmapId} draft={draft} ready={loaded.status === "ready"} student={student} exploreApi={exploreApi} onReload={loaded.reload}>
          {choice}
        </ShareForm>
      ) : (
        <>
          {choice && <div className="check-options">{choice}</div>}
          <p className="empty-box">
            공개할 과목이나 활동이 없습니다. <Link to={paths.roadmap}>로드맵</Link>에 담아 저장한 뒤 공개하세요. 이미 들었거나 신청한 과목은 공개하지 않습니다.
          </p>
        </>
      )}
    </>
  );
}

/** 고른 대로 공개하면 보일 모습. 서버도 같은 규칙으로 뺀다. */
function shownAs(preview: SharedRoadmap, { activities, after, ...text }: ShareText): SharedRoadmap {
  const terms = activities ? preview.terms : preview.terms.map((term) => ({ ...term, activities: [] })).filter(({ courses }) => courses.length > 0);
  return { ...preview, ...text, terms, after: after ? preview.after : [], activityCount: activities ? preview.activityCount : 0 };
}
const contentOf = ({ title, job, intro, terms, after }: SharedRoadmap) => JSON.stringify([title, job, intro, terms, after]);

function ShareForm({ draft: { roadmapId, version, preview, published: before }, ready, student, exploreApi, onReload, children }: {
  draft: ShareDraft;
  ready: boolean;
  student: Student;
  exploreApi: ExploreApi;
  onReload(): void;
  /** 계획을 고르는 칸. */
  children: ReactNode;
}) {
  const [published, setPublished] = useState(before);
  const [done, setDone] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState<ShareText>({
    title: before?.title ?? "",
    job: before?.job ?? preview.job,
    intro: before?.intro ?? "",
    activities: before ? before.activityCount > 0 : true,
    after: before ? before.after.length > 0 : false, // 진로와 살림 이야기를 적기 쉬운 칸이라 스스로 고를 때만 공개한다
  });
  const { working, error, run } = useAction();
  useHeadline(published ? "이 계획은 익명으로 공개 중이에요" : "내 계획을 익명으로 공개해 볼까요?");
  const trimmed: ShareText = { ...text, title: text.title.trim(), job: text.job.trim(), intro: text.intro.trim() };
  const shown = shownAs(preview, trimmed);
  const changed = !published || contentOf(shown) !== contentOf(published);
  const change = (next: Partial<ShareText>) => {
    setDone(null);
    setText({ ...text, ...next });
  };
  const publish = (event: FormEvent) => {
    event.preventDefault();
    run(() => exploreApi.publish(roadmapId, version, trimmed), (value) => {
      setDone(published ? "공개한 내용을 바꿨습니다." : "익명으로 공개했습니다.");
      setPublished(value);
    });
  };
  const withdraw = () =>
    run(() => exploreApi.withdraw(roadmapId), () => {
      setDone("공개를 거뒀습니다.");
      setPublished(null);
      setAsking(false);
    });
  const stale = isApiError(error, "VERSION_CONFLICT");

  return (
    <>
      <section aria-labelledby="share-title">
        <h2 id="share-title">내 로드맵 공개하기</h2>
        <p>
          저장한 계획을 다른 학생이 찾아보고 자기 계획안으로 가져갈 수 있습니다. 이름과 학번, 성적, 이미 들었거나 신청한 과목은 공개하지 않습니다.
          {student.isSynthetic && " 시연용 가상 학생이 공개한 로드맵은 이 브라우저의 시연 안에서만 보입니다."}
        </p>
        {published?.hidden && <p className="notice">신고가 모여 다른 학생에게 보이지 않습니다. 내용을 고쳐 다시 공개하면 목록에 돌아갑니다.</p>}
        <form className="add-item" aria-label="로드맵 공개하기" onSubmit={publish}>
          {children}
          <label className="wide">
            제목
            <input value={text.title} required maxLength={MAX_TITLE} placeholder="예: 데이터 분석가를 준비하는 로드맵" disabled={working} onChange={(event) => change({ title: event.target.value })} />
          </label>
          <label className="wide">
            희망 진로 (선택)
            <input value={text.job} maxLength={MAX_JOB} placeholder="예: 데이터 분석가" disabled={working} onChange={(event) => change({ job: event.target.value })} />
          </label>
          <label className="wide after-text">
            소개 (선택)
            <textarea value={text.intro} maxLength={MAX_INTRO} placeholder="어떤 학생에게 도움이 될지 적어 주세요." disabled={working} onChange={(event) => change({ intro: event.target.value })} />
          </label>
          {preview.activityCount > 0 && (
            <label className="check-line">
              <input type="checkbox" checked={text.activities} disabled={working} onChange={(event) => change({ activities: event.target.checked })} /> 비교과, 학사제도, 교외 활동도 공개
            </label>
          )}
          {preview.after.length > 0 && (
            <label className="check-line">
              <input type="checkbox" checked={text.after} disabled={working} onChange={(event) => change({ after: event.target.checked })} /> 졸업 후 5년 계획도 공개
            </label>
          )}
          <p className="hint">제목과 소개, 활동 이름에 이름이나 연락처처럼 나를 알 수 있는 말을 적지 마세요.</p>
          <div className="buttons">
            <button type="submit" className="primary" disabled={working || !ready || !changed || trimmed.title.length < 2 || shown.terms.length === 0}>
              {working ? "보내는 중…" : published ? "공개한 내용 바꾸기" : "익명으로 공개하기"}
            </button>
            {published && (
              <button type="button" disabled={working} aria-expanded={asking} onClick={() => setAsking(true)}>
                공개 거두기
              </button>
            )}
          </div>
        </form>
        {asking && (
          <div className="confirm-box" role="group" aria-label="공개 거두기 확인">
            <p>공개를 거둘까요? 목록에서 바로 사라지고, 지금까지 본 수와 가져간 수도 지워집니다. 다른 학생이 이미 가져간 계획안은 그대로 남습니다.</p>
            <button type="button" className="primary" disabled={working} onClick={withdraw}>
              거두기
            </button>
            <button type="button" disabled={working} onClick={() => setAsking(false)}>
              계속 공개하기
            </button>
          </div>
        )}
        {done && (
          <p className="notice" role="status">
            {done} {published && <Link to={{ pathname: paths.explore, search: `?${new URLSearchParams({ id: published.shareId })}` }}>공개한 모습 보기</Link>}
          </p>
        )}
        {error !== null && (
          <ErrorNotice title="공개하지 못했습니다" error={error} onRetry={stale ? onReload : undefined} retryLabel="바뀐 계획 다시 보기" />
        )}
      </section>
      <section aria-labelledby="share-preview">
        <h2 id="share-preview">다른 학생에게 보이는 모습</h2>
        {published && changed && <p className="notice">아직 공개한 내용과 다릅니다. '공개한 내용 바꾸기'를 눌러야 아래 모습으로 바뀝니다.</p>}
        <SharedBody roadmap={shown} />
      </section>
    </>
  );
}
