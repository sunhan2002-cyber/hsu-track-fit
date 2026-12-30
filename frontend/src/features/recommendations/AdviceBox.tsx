import { useState, type FormEvent } from "react";
import { isApiError, STUDENT_CHANGED, type ApiClient } from "../../api/client";
import { ErrorNotice } from "../../components/ErrorNotice";
import { courseCategories } from "../../roadmap/labels";
import { CourseSyllabus } from "./CourseSyllabus";
import type { CourseCandidate, PlanCandidate, Program } from "./model";

/**
 * 원하는 것을 적거나 고르면 과목·비교과를 골라 주는 칸.
 * 서버가 먼저 규칙으로 후보를 추린 뒤 짧은 목록만 AI에 한 번 보낸다. 'AI 없이 바로 찾기'는 규칙 순서만 쓴다.
 */
type AdviceCourse = CourseCandidate & { credits: number; category: string | null; otherTrack: boolean; evaluation: string | null };
type Pick = { type: "course"; reason: string; course: AdviceCourse; program: null } | { type: "program"; reason: string; program: Program; course: null };
export type Advice = {
  mode: "ai" | "cached" | "rules";
  summary: string;
  notice: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
  remainingToday: number;
  candidates: number;
  evaluationNote: string | null;
  picks: Pick[];
};

const conditions = {
  easy: "평가 부담이 적은 과목",
  no_exam: "시험 비중이 낮은 과목",
  light_work: "과제·발표가 적은 과목",
  presentation: "발표를 키우는 과목",
  writing: "글쓰기를 키우는 과목",
  research: "자료 조사를 키우는 과목",
  collaboration: "협업을 키우는 과목",
  portfolio: "포트폴리오를 만드는 과목",
};
type Goal = keyof typeof conditions;
const areas = { any: "전체", major: "전공", general: "교양·일반선택", program: "비교과" };
type Area = keyof typeof areas;
const modes: Record<Advice["mode"], string> = { ai: "AI가 고른 결과", cached: "저장해 둔 AI 결과", rules: "AI 없이 고른 결과" };
const MAX_GOALS = 5;

type Props = {
  client: ApiClient;
  studentId: string;
  isChosen(kind: PlanCandidate["kind"], id: string): boolean;
  onToggle(item: PlanCandidate): void;
  onStale?(): void;
};

export function AdviceBox({ client, studentId, isChosen, onToggle, onStale }: Props) {
  const [text, setText] = useState("");
  const [goals, setGoals] = useState<Goal[]>([]);
  const [focus, setFocus] = useState<Area>("any");
  const [busy, setBusy] = useState<"ai" | "rules" | null>(null);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [error, setError] = useState<unknown>(null);
  const ready = text.trim().length >= 2 || goals.length > 0;

  const ask = async (useAi: boolean) => {
    if (busy || !ready) return;
    setBusy(useAi ? "ai" : "rules");
    setError(null);
    try {
      const answer = await client.request<Advice>("/advice", {
        method: "POST",
        body: { studentId, text: text.trim(), goals, focus, useAi },
        timeoutMs: 75000,
      });
      setAdvice(answer);
    } catch (reason) {
      setError(reason);
      if (isApiError(reason, STUDENT_CHANGED)) onStale?.();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="quiz-card quiz-stack advice" aria-labelledby="advice-title">
      <h3 id="advice-title">어떤 과목이나 활동을 찾고 있나요?</h3>
      <form
        className="quiz-stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void ask(true);
        }}
      >
        <label htmlFor="advice-text" className="sr-only">
          원하는 것 적기
        </label>
        <textarea
          id="advice-text"
          rows={3}
          maxLength={300}
          value={text}
          disabled={busy !== null}
          placeholder="예: 데이터 분석 역량을 키우고 싶은데 시험 비중은 낮았으면 좋겠어요"
          onChange={(e) => setText(e.target.value)}
        />
        <fieldset>
          <legend>적기 어려우면 골라도 됩니다 (최대 {MAX_GOALS}개)</legend>
          <div className="choice-chips">
            {(Object.keys(conditions) as Goal[]).map((goal) => (
              <label key={goal}>
                <input
                  type="checkbox"
                  checked={goals.includes(goal)}
                  disabled={busy !== null || (!goals.includes(goal) && goals.length >= MAX_GOALS)}
                  onChange={() => setGoals((list) => (list.includes(goal) ? list.filter((g) => g !== goal) : [...list, goal]))}
                />
                <span>{conditions[goal]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>찾을 범위</legend>
          <div className="choice-chips">
            {(Object.keys(areas) as Area[]).map((area) => (
              <label key={area}>
                <input type="radio" name="advice-area" checked={focus === area} disabled={busy !== null} onChange={() => setFocus(area)} />
                <span>{areas[area]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="quiz-actions">
          <button type="submit" className="primary" disabled={!ready || busy !== null}>
            {busy === "ai" ? "AI가 고르는 중…" : "AI에게 추천받기"}
          </button>
          <button type="button" disabled={!ready || busy !== null} onClick={() => void ask(false)}>
            {busy === "rules" ? "찾는 중…" : "AI 없이 바로 찾기"}
          </button>
        </div>
        <p className="hint">
          AI에는 적은 내용과 추려 낸 과목 이름·평가 비율만 한 번 보냅니다. 학번·성적·이수내역은 보내지 않습니다. 같은 질문은 저장한 답을 다시 써서 토큰을 쓰지 않습니다.
        </p>
      </form>
      {error !== null && <ErrorNotice title="추천을 받지 못했습니다" error={error} />}
      {advice && (
        <div className="quiz-stack" data-testid="advice-result" data-mode={advice.mode}>
          <p role="status" className="advice-summary">
            <span className="tag">{modes[advice.mode]}</span> {advice.summary}
          </p>
          {advice.notice && <p className="notice">{advice.notice}</p>}
          {advice.picks.length > 0 && (
            <ol className="advice-list">
              {advice.picks.map((item) => (item.type === "course" ? (
                <CourseRow key={item.course.id} client={client} studentId={studentId} course={item.course} reason={item.reason}
                  chosen={isChosen(item.course.kind, item.course.id)} onToggle={onToggle} />
              ) : (
                <li key={item.program.id}>
                  <div>
                    <h4>{item.program.title}</h4>
                    <p className="facts-line">비교과 · {item.program.organizer} · 신청 대상과 기간은 공고에서 확인</p>
                    <p>{item.reason}</p>
                    {item.program.source.url && (
                      <a href={item.program.source.url} target="_blank" rel="noreferrer">
                        공고 보기 (새 탭)
                      </a>
                    )}
                  </div>
                  <ChooseButton title={item.program.title} chosen={isChosen("program", item.program.id)}
                    onClick={() => onToggle({ kind: "program", id: item.program.id, title: item.program.title, sourceKind: item.program.source.kind, reason: item.reason, source: item.program.source })} />
                </li>
              )))}
            </ol>
          )}
          {advice.evaluationNote && advice.picks.length > 0 && <p className="hint">{advice.evaluationNote}</p>}
          <p className="hint">
            후보 {advice.candidates}개에서 골랐습니다. 이미 들었거나 계획한 과목은 뺐습니다. 과목은 2026-2 시간표 기준이라 다음 학기 개설은 따로 확인해야 합니다.
            {advice.mode === "ai" && ` 오늘 AI를 ${advice.remainingToday}번 더 쓸 수 있습니다.`}
          </p>
        </div>
      )}
    </section>
  );
}

function ChooseButton({ title, chosen, onClick }: { title: string; chosen: boolean; onClick(): void }) {
  return (
    <button type="button" className={chosen ? undefined : "primary"} aria-pressed={chosen} aria-label={`${title} 담기`} onClick={onClick}>
      {chosen ? "담음" : "담기"}
    </button>
  );
}

function CourseRow({ client, studentId, course, reason, chosen, onToggle }: {
  client: ApiClient; studentId: string; course: AdviceCourse; reason: string; chosen: boolean; onToggle(item: PlanCandidate): void;
}) {
  const category = course.category ? (courseCategories[course.category] ?? course.category) : course.otherTrack ? "다른 트랙 전공" : "이수구분 확인 필요";
  return (
    <li>
      <div>
        <h4>{course.title}</h4>
        <p className="facts-line">
          {category} · {course.credits}학점 · {course.courseId}
        </p>
        <p>{reason}</p>
        {course.evaluation && <p className="facts-line">평가 비율: {course.evaluation}</p>}
        {course.otherTrack && <p className="facts-line">내 트랙이 아닌 전공이라 학점 인정 구분을 확인하세요.</p>}
        <CourseSyllabus client={client} studentId={studentId} courseId={course.courseId} term={course.term} />
      </div>
      <ChooseButton title={course.title} chosen={chosen}
        onClick={() => onToggle({ kind: course.kind, id: course.id, title: course.title, courseId: course.courseId, sourceKind: course.source.kind,
          offeredTerm: course.term, offering: course.offering, reason, source: course.source })} />
    </li>
  );
}
