import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { categoryText, kindsOf, MINE, UNKNOWN, type TrackScope } from "./categories";
import { activityKinds, courseCategories, credits } from "./labels";
import { curriculumText } from "./offering";
import { PointsInput, pointsOf, TermInput } from "./PlanRows";
import type { Catalog } from "./roadmapApi";
import { FIRST_PLAN_TERM, planTermError } from "./terms";

type CommonProps = { terms: string[]; disabled: boolean };

const plain = (text: string) => text.toLocaleLowerCase().replace(/\s/g, "");

/** 과목 추가. 잘못된 학기와 같은 학기 중복은 편집본에 넣기 전에 막는다. */
export function AddItemForm({
  catalog,
  terms,
  disabled,
  initialTerm = "",
  focused = false,
  problem,
  onAdd,
  onWriteOwn,
}: CommonProps & {
  catalog: Catalog;
  /** 학기 카드에서 열었을 때의 학기. */
  initialTerm?: string;
  /** 열자마자 과목 검색 칸으로 옮길지. */
  focused?: boolean;
  problem(courseId: string, term: string): string | null;
  onAdd(courseId: string, term: string): void;
  /** 목록에 없는 과목을 직접 적는 칸으로 옮긴다. */
  onWriteOwn?(): void;
}) {
  const tracks = catalog.tracks ?? [];
  const mine = tracks.filter((track) => track.slot);
  const [courseId, setCourseId] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [scope, setScope] = useState<TrackScope>(mine.length > 0 ? MINE : "");
  const [term, setTerm] = useState(initialTerm);
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focused) return;
    search.current?.focus({ preventScroll: true });
    search.current?.scrollIntoView?.({ block: "center" });
  }, [focused]);

  const wanted = plain(query);
  const found = catalog.courses
    .filter((course) => plain(`${course.title} ${course.courseId}`).includes(wanted))
    .map((course) => ({ course, kinds: kindsOf(course, scope, tracks) }));
  const inScope = found.filter(({ kinds }) => kinds.length > 0);
  const matches = inScope.filter(({ kinds }) => !category || kinds.includes(category)).map(({ course }) => course);
  const elsewhere = scope === "" ? 0 : found.filter(({ course }) => {
    const kinds = kindsOf(course, "", tracks);
    return !category || kinds.includes(category);
  }).length - matches.length;
  const choose = (change: () => void) => {
    change();
    setCourseId("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const stop = (courseId ? null : "과목을 고르세요.") ?? planTermError(term) ?? problem(courseId, term.trim());
    setError(stop);
    if (stop) return;
    onAdd(courseId, term.trim());
    setCourseId("");
  };
  return (
    <form className="add-item" onSubmit={submit} aria-label="과목 추가">
      <div className="course-discovery">
        <label>
          과목 검색
          <input ref={search} type="search" value={query} disabled={disabled} placeholder="과목명 또는 과목코드" onChange={(e) => choose(() => setQuery(e.target.value))} />
        </label>
        <label>
          이수구분
          <select value={category} disabled={disabled} onChange={(e) => choose(() => setCategory(e.target.value))}>
            <option value="">전체 이수구분</option>
            {Object.entries({ ...courseCategories, [UNKNOWN]: "이수구분 확인 필요" }).map(([id, label]) => (
              <option key={id} value={id}>
                {label} ({inScope.filter(({ kinds }) => kinds.includes(id)).length})
              </option>
            ))}
          </select>
        </label>
        {tracks.length > 0 && (
          <label>
            전공 트랙
            <select value={scope} disabled={disabled} onChange={(e) => choose(() => setScope(e.target.value))}>
              {mine.length > 0 && <option value={MINE}>내 트랙 ({mine.map((track) => track.name).join(", ")})</option>}
              <option value="">모든 트랙</option>
              {tracks.map((track) => (
                <option key={track.code} value={track.code}>
                  {track.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p role="status">
        검색 결과 {matches.length}개{!matches.length && " · 검색어나 이수구분을 바꿔보세요."}
        {elsewhere > 0 && (
          <>
            {" "}
            <button type="button" className="link-button" disabled={disabled} onClick={() => choose(() => setScope(""))}>
              다른 트랙에 {elsewhere}개 더 있습니다. 모든 트랙 보기
            </button>
          </>
        )}
      </p>
      <label className="course-choice">
        과목
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} disabled={disabled}>
          <option value="">과목 선택</option>
          {matches.map((course) => (
            <option key={course.courseId} value={course.courseId}>
              {course.title} ({course.custom ? "직접 입력" : course.courseId}) · {credits(course.credits)}
              {categoryText(course, tracks) ? ` · ${categoryText(course, tracks)}` : ""}
              {curriculumText(course) ? ` · ${curriculumText(course)}` : ""}
              {course.sourceStatus === "synthetic" ? " · 합성" : ""}
            </option>
          ))}
        </select>
      </label>
      <TermInput label="학기" value={term} onChange={setTerm} terms={terms} disabled={disabled} describedBy={hintId} />
      <button type="submit" className="primary" disabled={disabled}>
        편집본에 추가
      </button>
      <p id={hintId} className="hint">
        {FIRST_PLAN_TERM}부터 1학기는 2027-1, 2학기는 2027-2처럼 적습니다. 과목 목록은 2026-2 시간표와 공식 교육과정을 합친 것이며, 개설 여부는 그 학기 공식 시간표가 나와야 확정됩니다.
        {onWriteOwn && (
          <>
            {" "}
            찾는 과목이 없으면{" "}
            <button type="button" className="link-button" onClick={onWriteOwn}>
              과목을 직접 적으세요.
            </button>
          </>
        )}
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** 비교과·교외 활동 추가. 서버가 활동 저장을 지원할 때만 보여 준다. */
export function AddActivityForm({
  terms,
  disabled,
  problem,
  onAdd,
}: CommonProps & {
  problem(kind: string, title: string, term: string): string | null;
  onAdd(kind: string, title: string, term: string, points: number | null): void;
}) {
  const [kind, setKind] = useState("program");
  const [title, setTitle] = useState("");
  const [term, setTerm] = useState("");
  const [points, setPoints] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = title.trim();
    const found = (name ? null : "활동 이름을 입력하세요.") ?? planTermError(term) ?? problem(kind, name, term.trim());
    setError(found);
    if (found) return;
    onAdd(kind, name, term.trim(), kind === "program" ? pointsOf(points) : null);
    setTitle("");
    setPoints("");
  };
  return (
    <form className="add-item" onSubmit={submit} aria-label="활동 추가">
      <label>
        종류
        <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={disabled}>
          {Object.entries(activityKinds).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        활동 이름
        <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={disabled} maxLength={200} />
      </label>
      <TermInput label="학기" value={term} onChange={setTerm} terms={terms} disabled={disabled} />
      {kind === "program" && <PointsInput value={points} onChange={setPoints} disabled={disabled} />}
      <button type="submit" disabled={disabled}>
        편집본에 활동 추가
      </button>
      {kind === "program" && <p className="hint">예정 포인트에는 학교 공고에 적힌 값을 적습니다. 모르면 비워 두세요. 추천에서 넣은 비교과에는 공고의 값이 들어갑니다.</p>}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
