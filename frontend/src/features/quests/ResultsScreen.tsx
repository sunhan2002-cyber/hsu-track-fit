import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { paths } from "../../app/paths";
import { useHeadline } from "../../components/Page";
import { RecommendationEntry } from "../recommendations/Recommendations";
import { type Attempt, type QuestApi } from "./contracts";
import { Failure, Feedback, History, Notice } from "./QuizUi";
import { CoursePicker } from "./QuestScreen";
import { useResource } from "./useResource";

export function ResultsScreen({ api }: { api: QuestApi }) {
  const [params] = useSearchParams();
  return params.get("view") === "recommendations"
    ? <div className="quiz-stack"><Link to="?">풀이 기록으로 돌아가기</Link><RecommendationEntry /></div>
    : <ResultHistory api={api} />;
}

function ResultHistory({ api }: { api: QuestApi }) {
  const [params, setParams] = useSearchParams();
  const courses = useResource(api.courses);
  const courseId = params.get("courseId") ?? "";
  const attemptId = params.get("attemptId") ?? "";
  return <div className="quiz-stack">
    <div className="section-head">
      {!courses.state ? <Notice>과목을 불러오고 있습니다…</Notice> : courses.state.value
        ? <CoursePicker courses={courses.state.value} value={courseId} all
          change={(id) => setParams(id ? { courseId: id } : {})} />
        : <Failure error={courses.state.error} retry={courses.retry} />}
      <Link className="button" to={paths.recommendations}>학습·진로 추천 열기</Link>
    </div>
    {attemptId && <AttemptDetails key={`${courseId}:${attemptId}`} api={api} attemptId={attemptId} courseId={courseId} />}
    <HistoryList api={api} courseId={courseId} />
  </div>;
}

function HistoryList({ api, courseId }: { api: QuestApi; courseId: string }) {
  const load = useCallback((signal: AbortSignal) => api.history(courseId, signal), [api, courseId]);
  const { state, retry } = useResource(load);
  const attempts = state?.value ?? [];
  useHeadline(attempts.length ? `${attempts.length}번 풀어서 ${attempts.filter((attempt) => attempt.isCorrect).length}번 맞았어요` : null);
  if (!state) return <Notice>풀이 기록을 불러오고 있습니다…</Notice>;
  if (!state.value) return <Failure error={state.error} retry={retry} />;
  return <section>
    <h2>시도 기록</h2>
    <History attempts={state.value} open={(attempt) => <Link
      to={`?courseId=${encodeURIComponent(courseId)}&attemptId=${encodeURIComponent(attempt.attemptId)}`}>
      {attempt.prompt}
    </Link>} />
  </section>;
}

function AttemptDetails({ api, attemptId, courseId }: { api: QuestApi; attemptId: string; courseId: string }) {
  const load = useCallback((signal: AbortSignal) => api.attempt(attemptId, signal), [api, attemptId]);
  const { state, retry } = useResource(load);
  if (!state) return <Notice>채점 결과를 불러오고 있습니다…</Notice>;
  if (!state.value) return <Failure error={state.error} retry={retry} />;
  if (courseId && state.value.courseId !== courseId) return <Notice>선택한 과목의 기록이 아닙니다.</Notice>;
  return <AttemptCard api={api} attempt={state.value} />;
}

function AttemptCard({ api, attempt }: { api: QuestApi; attempt: Attempt }) {
  const [page, setPage] = useState<number>();
  return <section className="quiz-card quiz-stack">
    <h2>{attempt.prompt}</h2>
    <p className="sub">시도 {attempt.attemptNumber} · 버전 {attempt.questVersion}</p>
    <Feedback attempt={attempt} onSource={setPage} />
    {page !== undefined && <SourcePage api={api} documentId={attempt.documentId} page={page} close={() => setPage(undefined)} />}
  </section>;
}

function SourcePage({ api, documentId, page, close }: { api: QuestApi; documentId: string; page: number; close: () => void }) {
  const load = useCallback((signal: AbortSignal) => api.pages(documentId, signal), [api, documentId]);
  const { state, retry } = useResource(load);
  const source = state?.value?.pages.find((item) => item.pageNumber === page);
  return <section className="quiz-source" aria-label={`${page}쪽 근거 본문`}>
    <h3>{page}쪽 본문</h3>
    {!state ? <Notice>본문을 불러오고 있습니다…</Notice>
      : !state.value ? <Failure error={state.error} retry={retry} />
      : source ? <p>{source.text}</p> : <Notice>해당 페이지를 찾을 수 없습니다.</Notice>}
    <button type="button" onClick={close}>본문 닫기</button>
  </section>;
}
