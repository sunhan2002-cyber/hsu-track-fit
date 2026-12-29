import { useId, useState, type FormEvent } from "react";
import { activityKinds, credits } from "./labels";
import { TermInput } from "./PlanRows";
import type { Catalog } from "./roadmapApi";
import { FIRST_PLAN_TERM, planTermError } from "./terms";

type CommonProps = { terms: string[]; disabled: boolean };

/** 과목 추가. 잘못된 학기와 같은 학기 중복은 편집본에 넣기 전에 막는다. */
export function AddItemForm({
  catalog,
  terms,
  disabled,
  problem,
  onAdd,
}: CommonProps & {
  catalog: Catalog;
  problem(courseId: string, term: string): string | null;
  onAdd(courseId: string, term: string): void;
}) {
  const [courseId, setCourseId] = useState("");
  const [term, setTerm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = (courseId ? null : "과목을 고르세요.") ?? planTermError(term) ?? problem(courseId, term.trim());
    setError(found);
    if (found) return;
    onAdd(courseId, term.trim());
    setCourseId("");
  };
  return (
    <form className="add-item" onSubmit={submit} aria-label="과목 추가">
      <label>
        과목
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} disabled={disabled}>
          <option value="">과목 선택</option>
          {catalog.courses.map((course) => (
            <option key={course.courseId} value={course.courseId}>
              {course.title} ({course.courseId}) · {credits(course.credits)}
              {course.sourceStatus === "synthetic" ? " · 합성" : course.sourceStatus === "needs_review" ? " · 미확인" : ""}
              {course.applicabilityStatus === "needs_review" ? " · 적용 미확인" : ""}
            </option>
          ))}
        </select>
      </label>
      <TermInput label="학기" value={term} onChange={setTerm} terms={terms} disabled={disabled} describedBy={hintId} />
      <button type="submit" disabled={disabled}>
        편집본에 추가
      </button>
      <p id={hintId} className="hint">
        {FIRST_PLAN_TERM}부터 1학기는 2027-1, 2학기는 2027-2처럼 적습니다. 개설 여부는 그 학기 공식 시간표가 나와야 확정됩니다.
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
  onAdd(kind: string, title: string, term: string): void;
}) {
  const [kind, setKind] = useState("program");
  const [title, setTitle] = useState("");
  const [term, setTerm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = title.trim();
    const found = (name ? null : "활동 이름을 입력하세요.") ?? planTermError(term) ?? problem(kind, name, term.trim());
    setError(found);
    if (found) return;
    onAdd(kind, name, term.trim());
    setTitle("");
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
      <button type="submit" disabled={disabled}>
        편집본에 활동 추가
      </button>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
