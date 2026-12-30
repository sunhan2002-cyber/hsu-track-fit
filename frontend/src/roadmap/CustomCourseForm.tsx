import { useState, type FormEvent } from "react";
import { isApiError, STUDENT_CHANGED } from "../api/client";
import { ErrorNotice } from "../components/ErrorNotice";
import { useSession } from "../session/SessionProvider";
import { categoryText } from "./categories";
import { courseCategories, credits as creditText, isTrackless } from "./labels";
import type { Course, CustomCourseDraft, ParsedCourses, Track } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

/**
 * 과목 직접 입력: 문장으로 적기 → 칸으로 나누기(필요할 때만 AI) → 설문으로 확인 → 내 과목으로 저장하고 편집본에 넣기.
 * 글에 없던 값은 AI가 채우지 않으므로 빈칸을 학생에게 묻는다. 로드맵 저장은 화면 아래 저장 막대에서 따로 한다.
 */
type Props = {
  studentId: string;
  tracks: readonly Track[];
  /** 이미 만든 내 과목. */
  own: readonly Course[];
  terms: string[];
  /** 처음 골라 둘 학기. */
  term: string;
  disabled: boolean;
  problem(courseId: string, term: string): string | null;
  /** 과목을 만들거나 고쳤을 때. 목록에 반영한다. */
  onSaved(course: Course): void;
  onDeleted(courseId: string): void;
  onAdd(courseId: string, term: string): void;
};

const SOURCES: Record<ParsedCourses["source"], string> = {
  rules: "적은 글에서 바로 읽어 AI를 쓰지 않았습니다.",
  ai: "AI가 칸을 나눴습니다.",
  cached: "전에 같은 글로 받은 답을 다시 썼습니다. AI를 새로 부르지 않았습니다.",
};
const EMPTY: CustomCourseDraft = { title: "", professor: null, section: null, credits: null, category: null, trackSlot: null, term: null, filled: [], matches: [] };
/** 글 없이 빈 설문부터 적을 때. */
const BLANK: ParsedCourses = { source: "rules", notice: null, usage: null, remainingToday: 0, drafts: [EMPTY] };
const LIMIT = 300;

export function CustomCourseForm({ studentId, tracks, own, terms, term, disabled, problem, onSaved, onDeleted, onAdd }: Props) {
  const api = useRoadmapApi();
  const { verifyWithServer } = useSession();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [parsed, setParsed] = useState<ParsedCourses | null>(null);
  /** 지금 확인하는 과목. 순서가 바뀌면 설문을 새로 그린다. */
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState<Course | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fail = (reason: unknown) => {
    setError(reason);
    if (isApiError(reason, STUDENT_CHANGED)) verifyWithServer();
  };
  const reset = () => {
    setParsed(null);
    setStep(0);
    setEditing(null);
  };
  const parse = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || text.trim().length < 2) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    reset();
    try {
      setParsed(await api.parseCourses(studentId, text.trim()));
    } catch (reason) {
      fail(reason);
    } finally {
      setBusy(false);
    }
  };
  const drafts = parsed?.drafts.length ? parsed.drafts : [EMPTY];
  const draft = parsed && step < drafts.length ? drafts[step] : null;
  const next = (message: string) => {
    setNotice(message);
    setEditing(null);
    if (parsed && step + 1 < drafts.length) return setStep(step + 1);
    reset();
    setText("");
  };
  const save = async (value: CourseValue, chosen: string) => {
    setBusy(true);
    setError(null);
    try {
      const course = await api.saveCustomCourse(studentId, value, editing?.courseId);
      onSaved(course);
      if (editing) return next(`'${course.title}'을(를) 고쳤습니다.`);
      onAdd(course.courseId, chosen);
      next(`${chosen}에 '${course.title}'을(를) 넣었습니다. 화면 아래 저장하기를 눌러야 로드맵에 저장됩니다.`);
    } catch (reason) {
      fail(reason);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (course: Course) => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteCustomCourse(course.courseId);
      onDeleted(course.courseId);
      if (editing?.courseId === course.courseId) setEditing(null);
      setNotice(`'${course.title}'을(를) 내 과목에서 지웠습니다.`);
    } catch (reason) {
      fail(reason);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="custom-course" data-testid="custom-course">
      <form className="custom-write" onSubmit={parse} aria-label="과목 직접 입력">
        <label htmlFor="custom-text">듣고 싶은 과목을 편하게 적으세요</label>
        <textarea
          id="custom-text"
          rows={3}
          maxLength={LIMIT}
          value={text}
          disabled={disabled || busy}
          placeholder={"예: 2027-1에 데이터베이스 듣고 싶어요. 김하나 교수님 02분반, 3학점 전공선택\n여러 과목은 줄을 바꿔 적으면 됩니다."}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="quiz-actions">
          <button type="submit" className="primary" disabled={disabled || busy || text.trim().length < 2}>
            {busy && !draft && !editing ? "칸을 나누는 중…" : "AI로 칸 채우기"}
          </button>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => {
              reset();
              setNotice(null);
              setError(null);
              setParsed(BLANK);
            }}
          >
            빈 칸에 직접 쓰기
          </button>
        </div>
        <p className="hint">과목명·교수명·분반·학점·이수구분을 AI가 칸으로 나누고, 적지 않은 값은 아래 설문으로 물어봅니다. 학번이나 성적은 보내지 않습니다.</p>
      </form>

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {error !== null && <ErrorNotice title="직접 입력을 끝내지 못했습니다" error={error} />}

      {parsed && draft && !editing && (
        <>
          {parsed !== BLANK && (
            <p className="hint" data-testid="custom-source" data-source={parsed.source}>
              {parsed.notice ?? SOURCES[parsed.source]}
              {parsed.source === "ai" && ` 오늘 AI를 ${parsed.remainingToday}번 더 쓸 수 있습니다.`}
              {drafts.length > 1 && ` ${drafts.length}과목 중 ${step + 1}번째입니다.`}
            </p>
          )}
          <CourseSurvey
            key={`${step}:${draft.title}`}
            draft={draft}
            tracks={tracks}
            terms={terms}
            term={draft.term ?? term}
            busy={busy || disabled}
            submitText="이 과목을 로드맵에 넣기"
            onSubmit={(value, chosen) => void save(value, chosen)}
            onUse={(match, chosen) => {
              const stop = problem(match.courseId, chosen);
              if (stop) return stop;
              onAdd(match.courseId, chosen);
              next(`${chosen}에 '${match.title}'을(를) 넣었습니다. 화면 아래 저장하기를 눌러야 로드맵에 저장됩니다.`);
              return null;
            }}
            onClose={() => (step + 1 < drafts.length ? setStep(step + 1) : reset())}
            closeText={step + 1 < drafts.length ? "이 과목 건너뛰기" : "닫기"}
          />
        </>
      )}

      {editing && (
        <CourseSurvey
          key={editing.courseId}
          draft={{ ...EMPTY, title: editing.title, credits: editing.credits, ...editing.custom }}
          tracks={tracks}
          busy={busy || disabled}
          submitText="고친 내용 저장"
          onSubmit={(value) => void save(value, "")}
          onClose={() => setEditing(null)}
          closeText="닫기"
        />
      )}

      {own.length > 0 && (
        <details className="own-courses">
          <summary>내가 만든 과목 {own.length}개</summary>
          <ul>
            {own.map((course) => (
              <li key={course.courseId}>
                <span>
                  <b>{course.title}</b>
                  <small>{[creditText(course.credits), categoryText(course, tracks) ?? "이수구분 모름", customDetail(course)].filter(Boolean).join(" · ")}</small>
                </span>
                <button type="button" disabled={disabled || busy} aria-label={`${course.title} 고치기`} onClick={() => setEditing(course)}>
                  고치기
                </button>
                <button type="button" disabled={disabled || busy} aria-label={`${course.title} 내 과목에서 지우기`} onClick={() => void remove(course)}>
                  지우기
                </button>
              </li>
            ))}
          </ul>
          <p className="hint">로드맵에 다시 넣을 때는 '목록에서 찾기'에서 과목 이름을 검색하세요.</p>
        </details>
      )}
    </div>
  );
}

/** 직접 적은 과목의 교수·분반. 적지 않았으면 null. */
export const customDetail = (course: Course | undefined) =>
  [course?.custom?.professor && `${course.custom.professor} 교수`, course?.custom?.section && `${course.custom.section}분반`].filter(Boolean).join(" · ") || null;

type CourseValue = { title: string; professor: string | null; section: string | null; credits: number; category: string | null; trackSlot: 1 | 2 | null };
type SurveyProps = {
  draft: CustomCourseDraft;
  tracks: readonly Track[];
  terms?: string[];
  term?: string;
  busy: boolean;
  submitText: string;
  closeText: string;
  onSubmit(value: CourseValue, term: string): void;
  /** 앱에 있는 과목을 그대로 쓸 때. 넣을 수 없으면 이유를 돌려준다. */
  onUse?(match: CustomCourseDraft["matches"][number], term: string): string | null;
  onClose(): void;
};
const CREDITS = [1, 2, 3];
const DONT_KNOW = "unknown";

function CourseSurvey({ draft, tracks, terms, term = "", busy, submitText, closeText, onSubmit, onUse, onClose }: SurveyProps) {
  const mine = tracks.filter((track) => track.slot);
  const [title, setTitle] = useState(draft.title);
  const [professor, setProfessor] = useState(draft.professor ?? "");
  const [section, setSection] = useState(draft.section ?? "");
  const [credits, setCredits] = useState(draft.credits === null ? "" : String(draft.credits));
  const [other, setOther] = useState(draft.credits !== null && !CREDITS.includes(draft.credits));
  const [category, setCategory] = useState(draft.category ?? "");
  const [slot, setSlot] = useState(draft.trackSlot ? String(draft.trackSlot) : "");
  const [chosen, setChosen] = useState(term);
  const [error, setError] = useState<string | null>(null);
  const major = category !== "" && category !== DONT_KNOW && !isTrackless(category);
  const filled = (field: string) => (draft.filled.includes(field) ? " · 앱 과목 자료에서 채움" : "");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = Number(credits);
    const stop =
      (title.trim() ? null : "과목명을 적어 주세요.") ??
      (credits.trim() && amount > 0 && amount <= 30 && Number.isInteger(amount * 2) ? null : "학점을 골라 주세요. 0.5학점 단위로 적을 수 있습니다.") ??
      (category ? null : "이수구분을 골라 주세요. 모르면 '모르겠어요'를 고르세요.") ??
      (/\s/.test(section.trim()) ? "분반은 띄어 쓰지 않습니다. 예: 02, A" : null);
    setError(stop);
    if (stop) return;
    onSubmit(
      {
        title: title.trim(),
        professor: professor.trim().replace(/\s*교수님?$/, "") || null,
        section: section.trim().replace(/분반$/, "") || null,
        credits: amount,
        category: category === DONT_KNOW ? null : category,
        trackSlot: major && slot ? (Number(slot) as 1 | 2) : null,
      },
      chosen,
    );
  };
  const radio = (name: string, value: string, current: string, label: string, onPick: (value: string) => void) => (
    <label key={value}>
      <input type="radio" name={name} value={value} checked={current === value} disabled={busy} onChange={() => onPick(value)} />
      <span>{label}</span>
    </label>
  );
  return (
    <form className="course-survey" onSubmit={submit} aria-label="과목 정보 확인" noValidate>
      <h3>과목 정보를 확인하세요</h3>
      {onUse && draft.matches.length > 0 && (
        <div className="course-matches">
          <p>앱에 등록된 과목이 있습니다. 같은 과목이면 이것을 넣는 편이 졸업 점검에 정확합니다.</p>
          <ul>
            {draft.matches.map((match) => (
              <li key={match.courseId}>
                <span>
                  <b>{match.title}</b> <small>{[match.courseId, creditText(match.credits), match.category && courseCategories[match.category]].filter(Boolean).join(" · ")}</small>
                </span>
                <button type="button" disabled={busy} aria-label={`${match.title} (${match.courseId}) 넣기`} onClick={() => setError(onUse(match, chosen))}>
                  이 과목으로 넣기
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="survey-grid">
        <label className="wide" data-missing={!title.trim() || undefined}>
          <span>과목명 (필수)</span>
          <input value={title} maxLength={200} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <span>교수명</span>
          <input value={professor} maxLength={40} disabled={busy} placeholder="모르면 비워 두세요" onChange={(e) => setProfessor(e.target.value)} />
        </label>
        <label>
          <span>분반</span>
          <input value={section} maxLength={20} disabled={busy} placeholder="모르면 비워 두세요" onChange={(e) => setSection(e.target.value)} />
        </label>
      </div>
      <fieldset data-missing={!credits || undefined}>
        <legend>몇 학점인가요? (필수){filled("credits")}</legend>
        <div className="choice-chips">
          {CREDITS.map((amount) =>
            radio("custom-credits", String(amount), other ? "" : credits, `${amount}학점`, (value) => {
              setOther(false);
              setCredits(value);
            }),
          )}
          {radio("custom-credits", "other", other ? "other" : "", "다른 학점", () => {
            setOther(true);
            setCredits("");
          })}
          {other && <input aria-label="학점 직접 적기" type="number" min="0.5" max="30" step="0.5" value={credits} disabled={busy} onChange={(e) => setCredits(e.target.value)} />}
        </div>
      </fieldset>
      <fieldset data-missing={!category || undefined}>
        <legend>이수구분은 무엇인가요? (필수){filled("category")}</legend>
        <div className="choice-chips">
          {Object.entries({ ...courseCategories, [DONT_KNOW]: "모르겠어요" }).map(([value, label]) => radio("custom-category", value, category, label, setCategory))}
        </div>
      </fieldset>
      {major && mine.length > 0 && (
        <fieldset>
          <legend>어느 트랙 과목인가요?{filled("trackSlot")}</legend>
          <div className="choice-chips">
            {mine.map((track) => radio("custom-track", String(track.slot), slot, `${track.slot}트랙 ${track.name}`, setSlot))}
            {radio("custom-track", "", slot, "모르겠어요", setSlot)}
          </div>
        </fieldset>
      )}
      {terms && (
        <label className="survey-term">
          <span>들을 학기</span>
          <select value={chosen} disabled={busy} onChange={(e) => setChosen(e.target.value)}>
            {[...new Set([...(chosen ? [chosen] : []), ...terms])].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="quiz-actions">
        <button type="submit" className="primary" disabled={busy}>
          {submitText}
        </button>
        <button type="button" disabled={busy} onClick={onClose}>
          {closeText}
        </button>
      </div>
      <p className="hint">직접 적은 과목은 학교 자료로 확인된 과목이 아니어서 졸업 점검에는 '인정 확인 전'으로 나옵니다. 계획 학점에는 들어갑니다.</p>
    </form>
  );
}
