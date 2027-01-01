import { useId, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { UnsavedGuard } from "../components/UnsavedGuard";
import { historyStatuses, labelOf } from "../history/records";
import { calendarName, compareTerms } from "../history/terms";
import { courseCategories, credits } from "../roadmap/labels";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { EffectSection } from "./EffectSection";
import { courseKey, createReviewApi, feelings, MAX_NOTE, MAX_TOPIC, sides, ways, type Feeling, type ReflectedCourse, type Reflection, type Reflections, type ReviewApi, type Side, type Way } from "./reviewApi";
import { useReflections } from "./useReflections";

/** 적고 있는 주제와 메모. 저장하기 전에 학기를 바꿔 봐도 남는다. */
type Draft = Pick<Reflection, "topic" | "note">;
const FRESH: Omit<Reflection, "feeling"> = { liked: [], disliked: [], topic: "", note: "" };
const isChanged = (draft: Draft, saved: Draft | null) => draft.topic.trim() !== (saved?.topic ?? "") || draft.note.trim() !== (saved?.note ?? "");

/** 학기 돌아보기: 과목마다 소감을 남기고, 이수 결과와 소감으로 추천과 남은 학점이 어떻게 달라졌는지 본다. */
export function ReviewWorkspace({ student }: { student: Student }) {
  const { api } = useSession();
  const reviewApi = useMemo(() => createReviewApi(api, student.studentId), [api, student.studentId]);
  const loaded = useSessionResource((signal) => reviewApi.get(signal));
  if (loaded.status === "error") return <ErrorNotice title="이수한 과목을 불러오지 못했습니다" error={loaded.error} onRetry={loaded.reload} />;
  if (loaded.status !== "ready") return <p role="status">이수한 과목을 불러오는 중…</p>;
  if (loaded.value.courses.length === 0) {
    return (
      <p className="empty-box">
        아직 내 이력에 과목이 없습니다. <Link to={paths.history}>내 이력</Link>에서 학교 자료를 불러오거나 과목을 적으면 소감을 남길 수 있습니다.
      </p>
    );
  }
  return <Review api={reviewApi} loaded={loaded.value} />;
}

/** 성적이 나온 가장 최근 학기. 아직 하나도 없으면 가장 최근 학기다. */
function latestTerm(courses: readonly ReflectedCourse[], terms: readonly string[]) {
  return terms.find((term) => courses.some((course) => course.term === term && (course.status === "completed" || course.status === "failed"))) ?? terms[0]!;
}

function Review({ api, loaded }: { api: ReviewApi; loaded: Reflections }) {
  const { courses, version, unsent, error, change, retry } = useReflections(api, loaded);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [erased, setErased] = useState<{ course: ReflectedCourse; reflection: Reflection } | null>(null);
  const [params, setParams] = useSearchParams();
  const terms = [...new Set(courses.map((course) => course.term))].sort(compareTerms).reverse();
  const asked = params.get("term");
  const term = asked !== null && terms.includes(asked) ? asked : latestTerm(courses, terms);
  const all = courses.filter((course) => course.term === term);
  const mine = all.filter((course) => course.status !== null);
  const left = all.filter((course) => course.status === null && course.reflection);
  const told = mine.filter((course) => course.reflection).length;
  const name = calendarName(term);
  useHeadline(told === 0 ? `${name}는 어땠나요?` : told < mine.length ? `${mine.length}과목 가운데 ${told}과목의 소감을 남겼어요` : `${name} 과목의 소감을 모두 남겼어요`);

  const save = (course: ReflectedCourse, reflection: Reflection | null) => {
    setErased(reflection === null && course.reflection ? { course, reflection: course.reflection } : null);
    change(course, reflection);
  };
  const draft = (course: ReflectedCourse, next: Draft | null) =>
    setDrafts(({ [courseKey(course)]: _, ...rest }) => (next ? { ...rest, [courseKey(course)]: next } : rest));

  return (
    <>
      <UnsavedGuard dirty={courses.some((course) => drafts[courseKey(course)] && isChanged(drafts[courseKey(course)]!, course.reflection)) || (error !== null && unsent > 0)} />
      <section aria-labelledby="review-courses">
        <header className="section-head">
          <h2 id="review-courses">과목 소감</h2>
          {terms.length > 1 && (
            <label className="inline-field">
              학기
              <select value={term} onChange={(event) => setParams({ term: event.target.value }, { replace: true, preventScrollReset: true })}>
                {terms.map((value) => (
                  <option key={value} value={value}>
                    {calendarName(value)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </header>
        <p className="sub">{resultText(mine)}</p>
        {mine.some((course) => course.status === "registered") && (
          <p className="hint">
            수강 중인 과목은 성적이 나온 뒤 <Link to={paths.history}>내 이력</Link>에서 학교 자료를 다시 불러오면 결과가 반영됩니다.
          </p>
        )}
        <ul className="reflections" data-testid="reflections">
          {mine.map((course) => (
            <CourseRow key={courseKey(course)} course={course} draft={drafts[courseKey(course)]} onDraft={(next) => draft(course, next)} onChange={(next) => save(course, next)} />
          ))}
          {left.map((course) => (
            <li key={courseKey(course)} data-course={course.courseCode}>
              <div className="row-text">
                <b>{course.title}</b>
                <small>지금 내 이력에 없는 과목이라 이 소감은 추천에 쓰지 않습니다.</small>
              </div>
              <button type="button" className="small" aria-label={`${course.title} 소감 지우기`} onClick={() => save(course, null)}>
                소감 지우기
              </button>
            </li>
          ))}
        </ul>
        {error !== null && <ErrorNotice title="소감을 저장하지 못했습니다" error={error} onRetry={unsent > 0 ? retry : undefined} retryLabel="다시 저장" />}
        <p role="status" className="sub">
          {error !== null ? "" : unsent > 0 ? "저장하는 중…" : erased ? (
            <>
              {erased.course.title}의 소감을 지웠습니다.{" "}
              {erased.course.status !== null && (
                <button type="button" className="link-button" onClick={() => save(erased.course, erased.reflection)}>
                  되돌리기
                </button>
              )}
            </>
          ) : version > loaded.version ? "소감을 저장했습니다. 달라진 추천은 바로 아래에 있습니다." : ""}
        </p>
        <p className="hint">고르는 대로 저장됩니다. 소감은 나만 볼 수 있고 AI에도 보내지 않습니다.</p>
      </section>
      <EffectSection api={api} term={term} version={version} />
    </>
  );
}

/** 이 학기의 이수 결과 한 줄. */
function resultText(courses: readonly ReflectedCourse[]) {
  const of = (status: string) => courses.filter((course) => course.status === status);
  const done = of("completed");
  const parts = [`이수 ${done.length}과목 ${credits(done.reduce((sum, course) => sum + (course.credits ?? 0), 0))}`];
  if (of("failed").length > 0) parts.push(`미이수 ${of("failed").length}과목`);
  if (of("registered").length > 0) parts.push(`수강 중 ${of("registered").length}과목`);
  return parts.join(" · ");
}

type RowProps = {
  course: ReflectedCourse;
  draft: Draft | undefined;
  onDraft(next: Draft | null): void;
  onChange(next: Reflection | null): void;
};

function CourseRow({ course, draft, onDraft, onChange }: RowProps) {
  const { title, category, status, reflection } = course;
  const set = (patch: Partial<Reflection>) => onChange({ feeling: "neutral", ...FRESH, ...reflection, ...patch });
  return (
    <li data-course={course.courseCode}>
      <div className="row-text">
        <b>{title}</b>
        <small>
          {category ? labelOf(courseCategories, category) : "이수구분 미확인"} · {credits(course.credits ?? 0)}
          {status !== "completed" && ` · ${labelOf(historyStatuses, status!)}`}
        </small>
      </div>
      <div className="filter" role="group" aria-label={`${title} 소감`}>
        {(Object.entries(feelings) as [Feeling, string][]).map(([feeling, label]) => (
          <button key={feeling} type="button" aria-pressed={reflection?.feeling === feeling} onClick={() => reflection?.feeling !== feeling && set({ feeling })}>
            {label}
          </button>
        ))}
      </div>
      {reflection && <Details title={title} reflection={reflection} draft={draft} onDraft={onDraft} onSet={set} onErase={() => onChange(null)} />}
    </li>
  );
}

type DetailsProps = { title: string; reflection: Reflection; draft: Draft | undefined; onDraft(next: Draft | null): void; onSet(patch: Partial<Reflection>): void; onErase(): void };

/** 추천에 쓰는 이유. 접어 두어도 고른 것이 한 줄로 보인다. */
function Details({ title, reflection, draft, onDraft, onSet, onErase }: DetailsProps) {
  const id = useId();
  const { topic, note } = draft ?? reflection;
  const changed = draft !== undefined && isChanged(draft, reflection);
  const write = (patch: Partial<Draft>) => {
    const next = { topic, note, ...patch };
    onDraft(next.topic === reflection.topic && next.note === reflection.note ? null : next);
  };
  const toggle = (side: Side, way: Way) => {
    const other = side === "liked" ? "disliked" : "liked";
    onSet({
      [side]: reflection[side].includes(way) ? reflection[side].filter((one) => one !== way) : [...reflection[side], way],
      [other]: reflection[other].filter((one) => one !== way), // 한 방식은 한쪽에만 둔다
    });
  };
  const told = [
    ...(Object.keys(sides) as Side[]).filter((side) => reflection[side].length > 0).map((side) => `${sides[side]} ${reflection[side].map((way) => ways[way]).join(", ")}`),
    ...(reflection.topic ? [`배우고 싶은 주제 ${reflection.topic}`] : []),
  ].join(" · ");
  return (
    <details>
      <summary>
        <span>
          <span className="sr-only">{title} </span>
          {told || "이유와 더 배우고 싶은 주제 적기"}
        </span>
      </summary>
      <div className="reflection-detail">
        {(Object.entries(sides) as [Side, string][]).map(([side, label]) => (
          <div key={side} role="group" aria-labelledby={`${id}-${side}`}>
            <h3 id={`${id}-${side}`}>{label}</h3>
            <div className="choice-chips">
              {(Object.entries(ways) as [Way, string][]).map(([way, name]) => (
                <label key={way}>
                  <input type="checkbox" checked={reflection[side].includes(way)} onChange={() => toggle(side, way)} />
                  <span>{name}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
        <form
          className="add-item"
          aria-label={`${title} 주제와 메모`}
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (!changed) return;
            onSet({ topic: topic.trim(), note: note.trim() });
            onDraft(null);
          }}
        >
          <label className="wide">
            더 배우고 싶은 주제
            <input value={topic} maxLength={MAX_TOPIC} placeholder="예: 인공지능, 데이터 분석" onChange={(event) => write({ topic: event.target.value })} />
          </label>
          <label className="wide">
            메모 (추천에 쓰지 않아요)
            <textarea value={note} maxLength={MAX_NOTE} rows={2} placeholder="예: 팀 과제가 많았지만 결과물이 남았다" onChange={(event) => write({ note: event.target.value })} />
          </label>
          <button type="submit" className="primary" disabled={!changed}>
            주제와 메모 저장
          </button>
          <button type="button" className="bare" onClick={() => {
            onDraft(null);
            onErase();
          }}>
            소감 지우기
          </button>
        </form>
      </div>
    </details>
  );
}
