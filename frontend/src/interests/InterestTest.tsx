import { useEffect, useId, useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { SaveDock } from "../components/SaveDock";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { answered, createInterestsApi, type Answers, type Feeling, type Match, type Questions, type Result } from "./interestsApi";

const SHOWN = 6;
const NAMES = 5;
const feelings: Record<Feeling, string> = { liked: "끌려요", disliked: "별로예요" };

/** 고른 답과 결과를 보는 중인지. 주소가 아니라 방문 기록에 두어 새로고침하거나 뒤로 가도 남고, 주소나 서버에는 남지 않는다. */
type Kept = { studentId: string; answers: Answers; done: boolean };

/** 진로 검사: 끌리는 일을 고르면 이어지는 트랙을 학교가 안내하는 진로 이름과 함께 보여 준다. */
export function InterestTest({ student: { studentId } }: { student: Student }) {
  const { api } = useSession();
  const interestsApi = useMemo(() => createInterestsApi(api, studentId), [api, studentId]);
  const test = useSessionResource((signal) => interestsApi.questions(signal));
  const navigate = useNavigate();
  const kept = useLocation().state as Partial<Kept> | null;

  if (test.status === "error") return <ErrorNotice title="문항을 불러오지 못했습니다" error={test.error} onRetry={test.reload} />;
  if (test.status !== "ready") return <p role="status">문항을 불러오는 중…</p>;
  const questions = test.value;
  // 다른 학생이 고른 답과 그사이 없어진 문항은 쓰지 않는다.
  const before = kept?.studentId === studentId ? kept : {};
  const answers = Object.fromEntries(Object.entries(before.answers ?? {}).filter(([id]) => questions.items.some((item) => item.id === id)));
  const ready = answered(answers, "liked").length >= questions.minLiked;
  /** 잇달아 눌러도 앞의 답이 빠지지 않게 바로 그린다. */
  const go = (next: Answers, done: boolean, replace = false) =>
    void navigate(".", { state: { studentId, answers: next, done } satisfies Kept, replace, preventScrollReset: true, flushSync: true });

  if (before.done && ready) {
    return <Results questions={questions} answers={answers} load={(signal) => interestsApi.result(answers, signal)} onEdit={() => go(answers, false)} />;
  }
  return <Statements questions={questions} answers={answers} ready={ready} onAnswer={(next) => go(next, false, true)} onDone={() => go(answers, true)} />;
}

function Statements({ questions: { items, minLiked }, answers, ready, onAnswer, onDone }: {
  questions: Questions;
  answers: Answers;
  ready: boolean;
  onAnswer(next: Answers): void;
  onDone(): void;
}) {
  const id = useId();
  useHeadline("어떤 일이 끌리나요?");
  const liked = answered(answers, "liked").length;
  const choose = (item: string, feeling: Feeling) => {
    const { [item]: before, ...rest } = answers;
    onAnswer(before === feeling ? rest : { ...rest, [item]: feeling });
  };
  return (
    <section aria-label="문항">
      <p className="sub">
        {items.length}가지 일을 보고 끌리거나 별로인 것만 누르세요. 잘 모르겠으면 넘어가도 됩니다. 끌리는 일을 {minLiked}개 이상 고르면 학교가 안내하는 진로와 견주어 이어지는 트랙을 보여 드립니다.
      </p>
      <ol className="marks">
        {items.map((item) => (
          <li key={item.id}>
            <p id={`${id}-${item.id}`}>{item.text}</p>
            <div className="filter" role="group" aria-labelledby={`${id}-${item.id}`}>
              {(Object.entries(feelings) as [Feeling, string][]).map(([feeling, label]) => (
                <button key={feeling} type="button" aria-pressed={answers[item.id] === feeling} onClick={() => choose(item.id, feeling)}>
                  {label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <SaveDock>
        <p className="dock-note" role="status">
          {liked > 0 ? `끌리는 일을 ${liked}개 골랐어요.` : "끌리는 일부터 골라 보세요."}
        </p>
        <div className="dock-actions">
          <button type="button" className="primary" disabled={!ready} onClick={onDone}>
            {ready ? "이어지는 트랙 보기" : `끌리는 일 ${minLiked - liked}개 더 고르기`}
          </button>
          {Object.keys(answers).length > 0 && (
            <button type="button" onClick={() => onAnswer({})}>
              모두 지우기
            </button>
          )}
        </div>
      </SaveDock>
    </section>
  );
}

function Results({ questions, answers, load, onEdit }: { questions: Questions; answers: Answers; load(signal: AbortSignal): Promise<Result>; onEdit(): void }) {
  const id = useId();
  const result = useSessionResource(load, [JSON.stringify(answers)]);
  useHeadline("끌리는 일과 이어지는 트랙이에요");
  useEffect(() => {
    // 긴 문항의 아래에서 눌러도 결과는 맨 위부터 보인다.
    const main = document.getElementById("main");
    main?.scrollIntoView?.({ block: "start" });
    main?.focus({ preventScroll: true });
  }, []);
  const interests = questions.items.filter((item) => answers[item.id] === "liked").map((item) => item.interest);
  return (
    <>
      <section aria-label="내 답">
        <p>
          <b>끌린다고 한 일</b> {interests.join(", ")}
        </p>
        <button type="button" className="small" onClick={onEdit}>
          답 고치기
        </button>
      </section>
      {result.status === "error" && <ErrorNotice title="이어지는 트랙을 찾지 못했습니다" error={result.error} onRetry={result.reload} />}
      {(result.status === "idle" || result.status === "loading") && <p role="status">이어지는 트랙을 찾고 있어요.</p>}
      {result.status === "ready" && <Matches result={result.value} />}
      <section aria-labelledby={`${id}-next`}>
        <h2 id={`${id}-next`}>이 결과로 이어서 하기</h2>
        <p className="sub">관심 분야에 넣으면 과목, 비교과, 진로 추천이 이 분야를 함께 봅니다.</p>
        <div className="buttons">
          <Link className="button primary" to={paths.history} state={{ interests }}>
            내 관심 분야에 넣기
          </Link>
          <Link className="button" to={paths.tracks} state={{ text: interests.join(", ") }}>
            이 분야로 트랙 조합 찾기
          </Link>
        </div>
      </section>
      <section aria-labelledby={`${id}-how`}>
        <h2 id={`${id}-how`}>이 검사에 대해</h2>
        <p>
          학교 누리집의 트랙 안내에 적힌 진로와 역량({questions.checkedOn} 확인)을 문항과 이어 두고, 끌리는 일과 많이 이어지는 트랙부터 보여 줍니다. 진로 하나가 끌리는 일 여럿과 이어지면 그만큼 세고, 별로라고 한 일과 이어지면 뺍니다.
          문항과 연결은 트랙 fit이 정한 것이라 표준화된 심리검사가 아니고, 적성이나 선발 결과를 판정하지 않습니다. 고른 답은 서버에 저장하지 않습니다.
        </p>
        <p>
          {questions.official.message}{" "}
          <a href={questions.official.url} target="_blank" rel="noreferrer">
            {questions.official.title}
          </a>
        </p>
      </section>
    </>
  );
}

function Matches({ result: { held, tracks, closed, unlisted } }: { result: Result }) {
  const id = useId();
  const rows = (some: readonly Match[]) => (
    <ol className="pick-list combo-picks">
      {some.map((track) => (
        <li key={track.code}>
          <MatchRow track={track} held={held} />
        </li>
      ))}
    </ol>
  );
  const rest = tracks.slice(SHOWN);
  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>많이 이어지는 트랙</h2>
      {tracks.length === 0 ? <p className="empty-box">끌리는 일보다 별로인 일과 더 이어지는 트랙뿐입니다. 끌리는 일을 더 고르거나 별로인 일을 줄여 보세요.</p> : rows(tracks.slice(0, SHOWN))}
      {rest.length > 0 && (
        <details>
          <summary>이어지는 트랙 {rest.length}개 더 보기</summary>
          {rows(rest)}
        </details>
      )}
      <p className="hint">
        제1트랙은 소속 모집단위 안에서, 제2트랙은 다른 단과대학에서도 고릅니다. 조합마다 붙는 조건은 트랙 조합 화면에서 확인하세요.
        {closed.length > 0 && ` 어떤 조합으로도 고를 수 없는 ${closed.length}개(${closed.join(", ")})는 뺐습니다.`}
        {unlisted.length > 0 && ` ${unlisted.join(", ")}은 학교 안내에 진로가 적혀 있지 않아 나오지 않습니다.`}
      </p>
    </section>
  );
}

const listed = (names: readonly string[]) => names.slice(0, NAMES).join(", ") + (names.length > NAMES ? ` 외 ${names.length - NAMES}개` : "");

function MatchRow({ track: { code, name, college, introUrl, interests, total, liked, disliked }, held }: { track: Match; held: Result["held"] }) {
  const mine = held.some((other) => other.code === code);
  const first = held[0];
  return (
    <article className="pick">
      <div className="pick-body">
        <h3>
          {name} {mine && <span className="tag">내 트랙</span>}
        </h3>
        <p className="sub">
          {college} · 진로·역량 {total}개를 견주어 {liked.length === total ? "모두" : `${liked.length}개가`} 이어졌어요
        </p>
        <ul className="combo-reasons">
          <li>
            <b>끌리는 일</b> {interests.join(", ")}
          </li>
          <li>
            <b>이어지는 진로</b> {listed(liked)}
          </li>
          {disliked.length > 0 && (
            <li>
              <b>별로인 일과 이어지는 진로</b> {listed(disliked)}
            </li>
          )}
        </ul>
        {introUrl && (
          <p>
            <a href={introUrl} target="_blank" rel="noreferrer" aria-label={`${name} 학교 안내 (새 탭)`}>
              학교 안내
            </a>
          </p>
        )}
      </div>
      {!mine && (
        <Link className="button" aria-label={`${name} ${first ? "지금 조합과 비교" : "조합 찾기"}`}
          {...(first ? { to: `${paths.tracks}?combo=${first.code}-${code}` } : { to: paths.tracks, state: { secondary: code, text: interests.join(", ") } })}>
          {first ? "지금 조합과 비교" : "조합 찾기"}
        </Link>
      )}
    </article>
  );
}
