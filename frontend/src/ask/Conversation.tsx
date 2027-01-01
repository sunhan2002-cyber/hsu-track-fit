import { useEffect, useRef } from "react";
import { Link } from "react-router";
import type { ApiClient } from "../api/client";
import { paths } from "../app/paths";
import { Boogi } from "../components/Boogi";
import { ErrorNotice } from "../components/ErrorNotice";
import { CandidateRow } from "../features/recommendations/CandidateRow";
import { CourseSyllabus } from "../features/recommendations/CourseSyllabus";
import type { PlanCandidate } from "../features/recommendations/model";
import type { Picks } from "../plan/PlanProvider";
import { courseCategories } from "../roadmap/labels";
import { examShare, followUps, questionText, type Advice, type AdviceCourse, type AdvicePick } from "./advice";
import { useAsk, type Turn } from "./AskProvider";

const modes: Record<Advice["mode"], string> = { ai: "AI가 고른 결과입니다.", cached: "전에 같은 질문으로 받은 AI 답을 다시 썼습니다.", rules: "AI 없이 규칙으로 고른 결과입니다." };
type Props = { client: ApiClient; studentId: string; picks: Picks };

/** 지금 상담. 질문과 답이 차례로 이어진다. */
export function Conversation(props: Props) {
  const { turns } = useAsk();
  return turns.map((turn, index) => <TurnView key={turn.id} turn={turn} last={index === turns.length - 1} {...props} />);
}

function TurnView({ turn, last, ...props }: Props & { turn: Turn; last: boolean }) {
  const { busy, ask } = useAsk();
  const { question, advice, error } = turn;
  const top = useRef<HTMLElement>(null);
  // 새 질문이 화면 아래에 생겨도 바로 보이게 옮긴다.
  useEffect(() => {
    if (last && top.current?.scrollIntoView) top.current.scrollIntoView({ block: "start" });
  }, [last]);
  return (
    <article className="turn" ref={top} {...(advice && { "data-testid": "advice-result", "data-mode": advice.mode })}>
      <p className="asked">{questionText(question)}</p>
      <div className="reply">
        <Boogi />
        <div className="reply-body">
          {error !== null ? (
            <ErrorNotice title="추천을 받지 못했습니다" error={error} onRetry={busy ? undefined : () => ask(question, { ai: turn.ai })} retryLabel="다시 묻기" />
          ) : !advice ? (
            <p className="say" role="status">
              {turn.ai ? "AI가 잘 맞는 과목을 고르고 있어요." : "잘 맞는 과목을 찾고 있어요."}
            </p>
          ) : (
            <Answer advice={advice} {...props} />
          )}
          {advice && last && (
            <div className="chips" role="group" aria-label="이 질문에 조건 더하기">
              {followUps(question).map((next) => (
                <button key={next.label} type="button" disabled={busy} onClick={() => ask(next.question, { ai: false })}>
                  {next.label}
                </button>
              ))}
              <Link to={paths.roadmap} state={{ write: true }}>
                과목 직접 적기
              </Link>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function Answer({ advice, client, studentId, picks }: Props & { advice: Advice }) {
  return (
    <>
      <p className="say" role="status">
        {advice.summary}
      </p>
      {advice.notice && <p className="notice">{advice.notice}</p>}
      {advice.picks.length > 0 && (
        <ol className="pick-list">
          {advice.picks.map((pick) => (
            <PickRow key={pick.type === "course" ? pick.course.id : pick.program.id} pick={pick} client={client} studentId={studentId} picks={picks} />
          ))}
        </ol>
      )}
      <details>
        <summary>무엇을 보고 골랐나요?</summary>
        <p>
          {modes[advice.mode]} 후보 {advice.candidates}개에서 골랐고, 이미 들었거나 계획한 과목은 뺐습니다. 과목은 2026-2 시간표 기준이라 다음 학기에 열리는지는 따로 확인해야 합니다.
          {advice.mode === "ai" && ` 오늘 AI를 ${advice.remainingToday}번 더 쓸 수 있습니다.`}
        </p>
        {advice.evaluationNote && advice.picks.length > 0 && <p>{advice.evaluationNote}</p>}
        {advice.mode !== "rules" && <p>AI에는 적은 말과 추려 낸 후보의 이름, 평가 비율, 수업목표 일부만 보냅니다. 찾을 낱말이 없을 때만 저장한 목표와 관심사를 함께 보냅니다.</p>}
      </details>
    </>
  );
}

function PickRow({ pick, client, studentId, picks }: Props & { pick: AdvicePick }) {
  const { candidate, line } = pick.type === "course" ? { candidate: courseCandidate(pick.course, pick.reason), line: courseLine(pick.course) } : programCandidate(pick);
  const exam = pick.type === "course" ? examShare(pick.course.evaluation) : null;
  return (
    <li>
      <CandidateRow
        heading="h3"
        title={candidate.title}
        line={line}
        chosen={picks.has(candidate.kind, candidate.id)}
        onToggle={() => picks.toggle(candidate)}
        aside={
          exam !== null && (
            <p className="exam">
              시험 비중 <b>{exam === 0 ? "없음" : `${exam}%`}</b>
            </p>
          )
        }
      >
        <p>{pick.reason}</p>
        {pick.type === "course" ? (
          <>
            {pick.course.otherTrack && <p className="sub">내 트랙이 아닌 전공이라 학점 인정 구분을 확인하세요.</p>}
            <details>
              <summary>근거 보기</summary>
              {pick.course.evaluation && <p>평가 비율: {pick.course.evaluation}</p>}
              <CourseSyllabus client={client} studentId={studentId} courseId={pick.course.courseId} term={pick.course.term} />
            </details>
          </>
        ) : (
          pick.program.source.url && (
            <p>
              <a href={pick.program.source.url} target="_blank" rel="noreferrer">
                공고 보기 (새 탭)
              </a>
            </p>
          )
        )}
      </CandidateRow>
    </li>
  );
}

const courseLine = (course: AdviceCourse) =>
  [course.category ? (courseCategories[course.category] ?? course.category) : course.otherTrack ? "다른 트랙 전공" : "이수구분 확인 필요", `${course.credits}학점`, course.courseId].join(" · ");

const courseCandidate = (course: AdviceCourse, reason: string): PlanCandidate => ({
  kind: course.kind, id: course.id, title: course.title, courseId: course.courseId, sourceKind: course.source.kind,
  offeredTerm: course.term, offering: course.offering, reason, source: course.source,
});

const programCandidate = ({ program, reason }: Extract<AdvicePick, { type: "program" }>) => ({
  candidate: { kind: "program", id: program.id, title: program.title, sourceKind: program.source.kind, reason, source: program.source } satisfies PlanCandidate as PlanCandidate,
  line: `비교과 · ${program.organizer} · 신청 대상과 기간은 공고에서 확인`,
});
