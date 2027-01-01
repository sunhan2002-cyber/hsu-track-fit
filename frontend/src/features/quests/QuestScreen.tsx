import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { paths } from "../../app/paths";
import { useHeadline } from "../../components/Page";
import { type AttemptInput, type Course, type PlayQuest, type QuestApi, type ReviewQuest, type Selection } from "./contracts";
import { GenerationStatus } from "./GenerationStatus";
import { Failure, Notice, QuestionCard } from "./QuizUi";
import { ReviewEditor } from "./ReviewEditor";
import { applySelection } from "./selection";
import { useAction } from "./useAction";
import { useResource } from "./useResource";

/** 과목이 많으므로 기록이 있는 과목(ownLabel)을 먼저 묶어 보여 준다. */
export function CoursePicker({ courses, value, change, all = false, own = [], ownLabel = "" }: {
  courses: Course[]; value: string; change: (id: string) => void; all?: boolean; own?: readonly string[]; ownLabel?: string;
}) {
  const first = courses.filter((course) => own.includes(course.courseId));
  const others = courses.filter((course) => !own.includes(course.courseId));
  const option = (course: Course) => <option key={course.courseId} value={course.courseId}>
    {course.title} ({course.courseId})
  </option>;
  const known = courses.some((course) => course.courseId === value);
  return <label className="quiz-picker">과목<select value={known ? value : ""} onChange={(event) => change(event.target.value)}>
    <option value="">{all ? "모든 과목" : "과목을 선택하세요"}</option>
    {first.length > 0 ? <><optgroup label={ownLabel}>{first.map(option)}</optgroup><optgroup label="그 밖의 과목">{others.map(option)}</optgroup></> : others.map(option)}
  </select></label>;
}

export function QuestScreen({ api }: { api: QuestApi }) {
  const [params, setParams] = useSearchParams();
  const courses = useResource(api.courses);
  const uploaded = useResource(useCallback((signal: AbortSignal) => api.documents("", signal), [api]));
  const review = params.get("mode") !== "play";
  const courseId = params.get("courseId") ?? "";
  const documentId = params.get("documentId") ?? "";
  const questId = params.get("questId") ?? "";
  const jobId = params.get("jobId") ?? "";
  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  if (!courses.state) return <Notice>과목을 불러오고 있습니다…</Notice>;
  if (!courses.state.value) return <Failure error={courses.state.error} retry={courses.retry} />;
  const knownCourse = courses.state.value.some((course) => course.courseId === courseId);
  return <div className="quiz-stack">
    <div className="filter" role="group" aria-label="문항 화면">
      <button type="button" aria-pressed={review} onClick={() => update({ mode: "", questId: "" })}>검수</button>
      <button type="button" aria-pressed={!review} onClick={() => update({ mode: "play", questId: "" })}>풀이</button>
    </div>
    <CoursePicker courses={courses.state.value} value={courseId} ownLabel="자료를 올린 과목" own={(uploaded.state?.value ?? []).map((document) => document.courseId)}
      change={(id) => update({ courseId: id, documentId: "", questId: "", jobId: "" })} />
    {!knownCourse && <Notice>{uploaded.state?.value?.length === 0 ? <>아직 올린 자료가 없습니다. <Link to={paths.documents}>학습 자료에서 PDF 올리기</Link></> : "과목을 선택하면 문항을 확인할 수 있습니다."}</Notice>}
    {knownCourse && (review
      ? <ReviewDocuments key={courseId} api={api} courseId={courseId} documentId={documentId}
          questId={questId} jobId={jobId} selectDocument={(id) => update({ documentId: id, questId: "", jobId: "" })}
          selectQuest={(id) => update({ questId: id })} showGenerated={() => update({ jobId: "", questId: "" })} />
      : <Playable key={courseId} api={api} courseId={courseId} />)}
  </div>;
}

function ReviewDocuments({ api, courseId, documentId, questId, jobId, selectDocument, selectQuest, showGenerated }: {
  api: QuestApi; courseId: string; documentId: string; questId: string; jobId: string;
  selectDocument: (id: string) => void; selectQuest: (id: string) => void; showGenerated: () => void;
}) {
  const load = useCallback((signal: AbortSignal) => api.documents(courseId, signal), [api, courseId]);
  const { state, retry } = useResource(load);
  if (!state) return <Notice>자료를 불러오고 있습니다…</Notice>;
  if (!state.value) return <Failure error={state.error} retry={retry} />;
  if (!state.value.length) return <Notice>이 과목의 자료가 없습니다. <Link to={paths.documents}>학습 자료 열기</Link></Notice>;
  const selected = state.value.find((document) => document.documentId === documentId);
  return <>
    <label className="quiz-picker">자료<select value={selected?.documentId ?? ""} onChange={(event) => selectDocument(event.target.value)}>
      <option value="">자료를 선택하세요</option>
      {state.value.map((document) => <option key={document.documentId} value={document.documentId}>{document.filename}</option>)}
    </select></label>
    {selected && selected.status !== "ready" && <Notice>
      {selected.status === "failed" ? "자료 처리에 실패했습니다. 학습 자료에서 상태를 확인하세요." : "자료 본문을 처리하고 있습니다."}
      {" "}<button type="button" onClick={retry}>자료 상태 갱신</button>
    </Notice>}
    {selected?.status === "ready" && jobId && <GenerationStatus key={`generation:${documentId}:${jobId}`}
      api={api} documentId={documentId} jobId={jobId} showQuests={showGenerated} />}
    {selected?.status === "ready" && <ReviewList key={`review:${documentId}:${jobId}`} api={api} documentId={documentId}
      questId={questId} selectQuest={selectQuest} />}
  </>;
}

function ReviewList({ api, documentId, questId, selectQuest }: {
  api: QuestApi; documentId: string; questId: string; selectQuest: (id: string) => void;
}) {
  const load = useCallback((signal: AbortSignal) => api.review(documentId, signal), [api, documentId]);
  const { state, retry } = useResource(load);
  if (!state) return <Notice>검수 문항을 불러오고 있습니다…</Notice>;
  if (!state.value) return <Failure error={state.error} retry={retry} />;
  return <ReviewListContent initial={state.value} api={api} questId={questId} selectQuest={selectQuest} refresh={retry} />;
}

function ReviewListContent({ initial, api, questId, selectQuest, refresh }: {
  initial: ReviewQuest[]; api: QuestApi; questId: string; selectQuest: (id: string) => void; refresh: () => void;
}) {
  const [quests, setQuests] = useState(initial);
  const selected = quests.find((quest) => quest.questId === questId);
  const waiting = quests.filter((quest) => quest.status === "draft").length;
  useHeadline(!quests.length ? null : waiting ? `확인할 문항이 ${waiting}개 있어요` : `문항 ${quests.length}개를 모두 승인했어요`);
  if (!quests.length) return <Notice>검수할 문항이 없습니다. 생성·재생성을 요청했다면 완료 후 목록을 갱신하세요.{" "}
    <button type="button" onClick={refresh}>문항 목록 갱신</button></Notice>;
  return <>
    <label className="quiz-picker">검수 문항<select value={selected?.questId ?? ""} onChange={(event) => selectQuest(event.target.value)}>
      <option value="">문항을 선택하세요</option>
      {quests.map((quest) => <option key={quest.questId} value={quest.questId}>
        {quest.status === "draft" ? "검수 대기" : "승인됨"} · {quest.prompt}
      </option>)}
    </select></label>
    {selected ? <ReviewEditor key={selected.questId} quest={selected} api={api} refresh={refresh}
      changed={(saved) => setQuests((previous) => previous.map((quest) => quest.questId === saved.questId ? saved : quest))} />
      : <button type="button" onClick={refresh}>문항 목록 갱신</button>}
  </>;
}

function Playable({ api, courseId }: { api: QuestApi; courseId: string }) {
  const load = useCallback((signal: AbortSignal) => api.playable(courseId, signal), [api, courseId]);
  const { state, retry } = useResource(load);
  const [questId, setQuestId] = useState("");
  if (!state) return <Notice>풀이 문항을 불러오고 있습니다…</Notice>;
  if (!state.value) return <Failure error={state.error} retry={retry} />;
  if (!state.value.length) return <Notice>승인된 문항이 없습니다. 검수에서 문항을 승인하세요.</Notice>;
  const quest = state.value.find((question) => question.questId === questId) ?? state.value[0];
  return <>
    <label className="quiz-picker">풀이 문항<select value={quest.questId} onChange={(event) => setQuestId(event.target.value)}>
      {state.value.map((question) => <option key={question.questId} value={question.questId}>{question.prompt}</option>)}
    </select></label>
    <PlayCard key={`${quest.questId}:${quest.version}`} quest={quest} api={api} refresh={retry} />
  </>;
}

function PlayCard({ quest, api, refresh }: { quest: PlayQuest; api: QuestApi; refresh: () => void }) {
  const [selected, setSelected] = useState("");
  const [pending, setPending] = useState<AttemptInput>();
  const [attemptId, setAttemptId] = useState("");
  const action = useAction();
  function select(event: Selection) {
    if (pending || attemptId) return;
    applySelection(quest, event, (accepted) => setSelected(accepted.optionId));
  }

  // 풀이에서는 화면 이름 대신 문제를 큰 글씨로 보여 준다.
  useHeadline("");
  return <form className="quiz-play quiz-stack" onSubmit={(event) => {
    event.preventDefault();
    if (!selected || attemptId || action.busy) return;
    const request = pending ?? {
      questId: quest.questId, questVersion: quest.version, selectedOptionId: selected,
      clientRequestId: crypto.randomUUID(),
    };
    void action.run((signal) => {
      setPending(request);
      return api.submit(request, signal);
    }, (attempt) => setAttemptId(attempt.attemptId));
  }}>
    <QuestionCard quest={quest} selected={selected} onSelect={select} disabled={!!pending || !!attemptId} />
    {action.failure && <Failure error={action.failure.error} />}
    {attemptId ? <Link className="button primary" to={`${paths.results}?courseId=${encodeURIComponent(quest.courseId)}&attemptId=${encodeURIComponent(attemptId)}`}>
      채점 결과 보기
    </Link> : <div className="quiz-actions">
      <button type="submit" className="primary" disabled={!selected || action.busy}>{action.busy ? "제출 중…" : pending ? "같은 답으로 다시 제출" : "답안 제출"}</button>
      {action.failure && <button type="button" onClick={refresh}>문항 다시 불러오기</button>}
    </div>}
  </form>;
}
