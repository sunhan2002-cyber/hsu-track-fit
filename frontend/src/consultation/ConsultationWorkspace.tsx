import { Fragment, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { isApiError, STUDENT_CHANGED } from "../api/client";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { areaAmount, credits, issueStatusLabel, issueText, plainDay } from "../roadmap/labels";
import { useRoadmapApi } from "../roadmap/useRoadmapApi";
import { useAcademicsKey, useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useAction } from "../session/useAction";
import { useLatest } from "../session/useLatest";
import { createConsultationApi, MAX_OWN, MAX_QUESTION, type ConsultationApi, type Ideas, type Notes, type Sheet } from "./consultationApi";
import { CounselSection } from "./CounselSection";
import { aboutRows, counted, earnedText, lacking, planRows, planTitle, recordRows, sheetText, SHOWN_ISSUES, sourceDate, unconfirmedText, unjudged } from "./sheetText";

/**
 * 상담에 가져갈 한 장. 화면에 보이는 그대로 인쇄하고, 고르는 칸과 단추는 종이에 나오지 않는다.
 * 뺀 질문과 직접 적은 질문은 바로 저장한다. 성적은 학생이 넣겠다고 할 때만 불러온다.
 */
export function ConsultationWorkspace({ student }: { student: Student }) {
  const { api } = useSession();
  const roadmapApi = useRoadmapApi();
  const consultationApi = useMemo(() => createConsultationApi(api, student.studentId), [api, student.studentId]);
  const [params, setParams] = useSearchParams();
  const asked = params.get("plan");
  const [grades, setGrades] = useState(false);
  const loaded = useSessionResource(
    async (signal) => {
      const plans = await roadmapApi.list(signal);
      const plan = plans.find(({ roadmapId }) => roadmapId === asked)?.roadmapId; // 그사이 지운 계획이면 대표 계획으로 만든다
      return { plans, sheet: await consultationApi.sheet({ plan, grades }, signal) };
    },
    [asked, grades, useAcademicsKey()],
  );
  const latest = useLatest(loaded);
  if (loaded.status === "error") return <ErrorNotice title="상담 자료를 만들지 못했습니다" error={loaded.error} onRetry={loaded.reload} />;
  if (!latest) return <p role="status">상담 자료를 만드는 중…</p>;
  const { plans, sheet } = latest;
  return (
    <ConsultationSheet sheet={sheet} api={consultationApi} ready={loaded.status === "ready"} grades={grades} onGrades={setGrades}>
      {plans.length > 1 && sheet.plan && (
        <label>
          계획
          <select value={sheet.plan.roadmapId} onChange={(event) => setParams({ plan: event.target.value }, { replace: true, preventScrollReset: true })}>
            {plans.map(({ roadmapId, name, isMain }) => (
              <option key={roadmapId} value={roadmapId}>
                {name}
                {isMain && " (대표)"}
              </option>
            ))}
          </select>
        </label>
      )}
    </ConsultationSheet>
  );
}

type SheetProps = {
  sheet: Sheet;
  api: ConsultationApi;
  /** 고른 대로 다시 만드는 동안에는 false. 바뀌기 전 내용을 인쇄하지 않게 한다. */
  ready: boolean;
  grades: boolean;
  onGrades(on: boolean): void;
  /** 계획을 고르는 칸. */
  children: ReactNode;
};

function ConsultationSheet({ sheet, api, ready, grades, onGrades, children }: SheetProps) {
  const { plan, record, issues, sources } = sheet;
  const { notes, change, error, retry } = useNotes(api, sheet.notes);
  const [withCourses, setWithCourses] = useState(true);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const questions = [...sheet.questions.filter(({ id }) => !notes.hidden.includes(id)).map(({ text }) => text), ...notes.own];
  useHeadline(questions.length > 0 ? `상담에서 물어볼 질문 ${questions.length}개를 모았어요` : "상담에 가져갈 자료를 한 장에 모았어요");
  const text = sheetText(sheet, questions, withCourses);
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied("done"), () => setCopied("failed"));
  const open = unjudged(sheet);
  const unconfirmed = unconfirmedText(sheet);

  return (
    <>
      <section aria-label="상담 자료 내보내기" className="no-print">
        <div className="check-options">
          {children}
          {record.courses.length > 0 && (
            <label className="check-line">
              <input
                type="checkbox"
                checked={withCourses}
                onChange={(event) => {
                  setWithCourses(event.target.checked);
                  if (!event.target.checked) onGrades(false); // 과목을 빼면 평균평점도 남기지 않는다
                }}
              />{" "}
              이수 과목 넣기
            </label>
          )}
          {record.fromSchool && withCourses && (
            <label className="check-line">
              <input type="checkbox" checked={grades} onChange={(event) => onGrades(event.target.checked)} /> 성적도 넣기
            </label>
          )}
          <div className="buttons">
            <button type="button" className="primary" disabled={!ready} onClick={() => window.print()}>
              인쇄하거나 PDF로 저장
            </button>
            <button
              type="button"
              disabled={!ready}
              onClick={() => {
                if (navigator.clipboard) void copy();
                else setCopied("failed"); // 앱 안 브라우저처럼 복사를 막아 둔 곳
              }}
            >
              글로 복사
            </button>
          </div>
          <p className="hint">이름과 학번은 앱이 알지 못해 종이에 빈칸으로 나옵니다.</p>
        </div>
        {copied === "done" && <p role="status">글로 복사했습니다. 메일이나 메신저에 붙여 넣으세요.</p>}
        {copied === "failed" && (
          <label className="copy-box">
            이 브라우저에서는 바로 복사하지 못했습니다. 아래 글을 길게 눌러 복사하세요.
            <textarea readOnly rows={8} value={text} onFocus={(event) => event.target.select()} />
          </label>
        )}
      </section>

      <header className="paper-head">
        <h2>상담 자료</h2>
        <p>{plainDay(sheet.asOf)} · 트랙 fit에서 만듦</p>
        <p className="paper-blanks">
          <span>이름</span> <span>학번</span> <span>상담한 날</span>
        </p>
      </header>

      <section aria-labelledby="consult-about">
        <h2 id="consult-about">내 정보와 목표</h2>
        <dl className="facts">
          {aboutRows(sheet).map(([label, value]) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </Fragment>
          ))}
        </dl>
        <p className="hint no-print">
          목표와 관심 분야는 <Link to={paths.history}>내 이력</Link>에서, 학번과 졸업 예정은 <Link to={paths.roadmap}>로드맵</Link>의 졸업 점검에서 고칩니다.
        </p>
      </section>

      <Questions sheet={sheet} api={api} notes={notes} onChange={change} />
      {error !== null && <ErrorNotice title="고른 질문을 저장하지 못했습니다" error={error} onRetry={retry} retryLabel="다시 저장" />}

      <section aria-labelledby="consult-areas">
        <h2 id="consult-areas">현재 이수와 모자란 요건</h2>
        <p>
          {earnedText(sheet)} {unconfirmed && <small className="sub">{unconfirmed}</small>}
        </p>
        {counted(sheet).length > 0 && (
          <table className="data-table consult-areas" data-testid="consult-areas">
            <thead>
              <tr>
                <th scope="col">영역</th>
                <th scope="col">기준</th>
                <th scope="col">확인된 이수</th>
                <th scope="col">계획까지</th>
                <th scope="col">모자람</th>
              </tr>
            </thead>
            <tbody>
              {counted(sheet).map((area) => (
                <tr key={area.areaId} data-area={area.areaId}>
                  <th scope="row">{area.label}</th>
                  <td>{areaAmount(area.minimum, area.metric)}</td>
                  <td>{areaAmount(area.confirmed, area.metric)}</td>
                  <td>{areaAmount(area.projected, area.metric)}</td>
                  <td>{lacking(area)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {open.length > 0 && <p className="sub">앱이 판정하지 못해 학과에서 확인할 항목: {open.join(", ")}</p>}
      </section>

      <section aria-labelledby="consult-plan">
        <h2 id="consult-plan">{planTitle(sheet) ?? "계획"}</h2>
        {plan ? (
          <>
            <p>
              모두 {credits(plan.plannedCredits)} · {plainDay(plan.updatedAt)} 저장
            </p>
            {plan.terms.length > 0 ? <Ledger rows={planRows(sheet)} testId="consult-plan" /> : <p>아직 담은 과목이 없습니다.</p>}
            {issues.length > 0 && (
              <>
                <h3>계획에서 확인할 문제</h3>
                <ul className="consult-issues">
                  {issues.slice(0, SHOWN_ISSUES).map(({ message, status }, index) => (
                    <li key={index}>
                      <b>{issueStatusLabel(status)}</b> {issueText(message)}
                    </li>
                  ))}
                  {issues.length > SHOWN_ISSUES && <li>이 밖에 {issues.length - SHOWN_ISSUES}개는 로드맵에서 확인하세요.</li>}
                </ul>
              </>
            )}
          </>
        ) : (
          <p>
            아직 만든 계획이 없습니다.{" "}
            <Link className="no-print" to={paths.roadmap}>
              로드맵 만들기
            </Link>
          </p>
        )}
      </section>

      {withCourses && record.courses.length + record.activities.length > 0 && (
        <section aria-labelledby="consult-record">
          <h2 id="consult-record">이수 과목</h2>
          <Ledger rows={recordRows(sheet)} testId="consult-record" />
          {record.activities.length > 0 && <p>활동: {record.activities.map(({ title }) => title).join(", ")}</p>}
        </section>
      )}

      <section aria-labelledby="consult-sources">
        <h2 id="consult-sources">자료 기준일</h2>
        <ul className="consult-sources" data-testid="consult-sources">
          {sources.map(({ label, date, url }) => (
            <li key={label}>
              {url ? (
                <a href={url} target="_blank" rel="noreferrer">
                  {label}
                </a>
              ) : (
                label
              )}{" "}
              <span>{sourceDate(date)}</span>
            </li>
          ))}
        </ul>
        <p className="hint">트랙 fit이 저장된 계획과 이력으로 만든 상담 참고 자료이며 졸업 판정이 아닙니다. 최종 확인은 학과와 학사 공지에서 하세요.</p>
      </section>

      <CounselSection title="상담 신청하는 곳" counsel={sheet.counsel} />
    </>
  );
}

/** 학기, 학점, 과목을 한 줄씩. */
function Ledger({ rows, testId }: { rows: readonly { term: string; credits: string; text: string }[]; testId: string }) {
  return (
    <table className="data-table consult-ledger" data-testid={testId}>
      <tbody>
        {rows.map(({ term, credits: amount, text }) => (
          <tr key={term}>
            <th scope="row">
              {term} <span>{amount}</span>
            </th>
            <td>{text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 점검에서 나온 질문을 고르고, 더 적거나 AI에게 제안받는다. */
function Questions({ sheet, api, notes, onChange }: { sheet: Sheet; api: ConsultationApi; notes: Notes; onChange(next: Notes): void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const { working, error, run } = useAction();
  const full = notes.own.length >= MAX_OWN;
  const wanted = text.trim();
  const add = (question: string) => {
    if (!full && !notes.own.includes(question)) onChange({ ...notes, own: [...notes.own, question] });
  };
  const toggle = (key: string) => onChange({ ...notes, hidden: notes.hidden.includes(key) ? notes.hidden.filter((other) => other !== key) : [...notes.hidden, key] });
  const ask = () => {
    setIdeas(null);
    void run(() => api.ideas(sheet.plan?.roadmapId, wanted), setIdeas);
  };
  const offered = ideas?.questions.filter((question) => !notes.own.includes(question)) ?? [];

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>확인할 질문</h2>
      <p className="sub no-print">졸업 점검과 계획에서 나온 질문입니다. 묻지 않을 질문은 선택을 풀면 인쇄와 복사에서 빠집니다.</p>
      <ol className="consult-questions" data-testid="consult-questions">
        {sheet.questions.map(({ id: key, text: question, why }) => {
          const off = notes.hidden.includes(key);
          return (
            <li key={key} data-question={key} data-off={off}>
              <label>
                <input type="checkbox" checked={!off} onChange={() => toggle(key)} />
                <span>
                  {question}
                  <small>{why}</small>
                </span>
              </label>
            </li>
          );
        })}
        {notes.own.map((question) => (
          <li key={question} data-question="own">
            <span>{question}</span>
            <button type="button" className="small bare" aria-label={`'${question}' 빼기`} onClick={() => onChange({ ...notes, own: notes.own.filter((other) => other !== question) })}>
              빼기
            </button>
          </li>
        ))}
      </ol>
      <form
        className="add-item no-print"
        aria-label="질문 더하기"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!wanted || full) return;
          add(wanted);
          setText("");
        }}
      >
        <label className="wide">
          더 묻고 싶은 것
          <input value={text} maxLength={MAX_QUESTION} placeholder="예: 대학원에 가려면 무엇을 준비해야 하나요?" onChange={(event) => setText(event.target.value)} />
        </label>
        <button type="submit" className="primary" disabled={!wanted || full}>
          질문 넣기
        </button>
        <button type="button" disabled={working} onClick={ask}>
          {working ? "AI가 질문을 만드는 중…" : "AI에게 질문 받기"}
        </button>
        <p className="hint">
          {full ? `질문은 ${MAX_OWN}개까지 더할 수 있습니다. ` : ""}AI에는 목표와 관심 분야, 트랙 이름, 위 질문과 까닭만 보냅니다. 학번과 성적, 이수 과목은 보내지 않습니다.
        </p>
      </form>
      {error !== null && <ErrorNotice title="AI에게 질문을 받지 못했습니다" error={error} />}
      {ideas && (
        <div className="notice no-print" data-testid="consult-ideas" data-mode={ideas.mode}>
          {ideas.notice && <p role="status">{ideas.notice}</p>}
          {ideas.questions.length > 0 && (
            <p role="status">
              AI가 제안한 질문입니다. 쓸 것만 넣으세요.{ideas.mode === "ai" && ` 오늘 AI를 ${ideas.remainingToday}번 더 쓸 수 있습니다.`}
            </p>
          )}
          <ul className="consult-ideas">
            {offered.map((question) => (
              <li key={question}>
                <span>{question}</span>
                <button type="button" className="small" disabled={full} aria-label={`'${question}' 넣기`} onClick={() => add(question)}>
                  넣기
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** 뺀 질문과 더한 질문. 고르는 대로 화면에 먼저 적고, 보내는 사이 또 바꾸면 마지막 것을 이어서 보낸다. */
function useNotes(api: ConsultationApi, saved: Notes) {
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const [notes, setNotes] = useState(saved);
  const [error, setError] = useState<unknown>(null);
  const waiting = useRef<Notes | null>(null);
  const sending = useRef(false);
  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (waiting.current) {
        const next = waiting.current;
        waiting.current = null;
        await api.saveNotes(next);
      }
    } catch (e) {
      if (!isCurrentEpoch(epoch)) return;
      if (isApiError(e, STUDENT_CHANGED)) verifyWithServer();
      setError(e);
    } finally {
      sending.current = false;
    }
  };
  const change = (next: Notes) => {
    setNotes(next);
    setError(null);
    waiting.current = next;
    void send();
  };
  return { notes, change, error, retry: () => change(notes) };
}
