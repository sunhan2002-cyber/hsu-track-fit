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
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const categories: Record<string,string> = {major_basic:"전공기초",major_required:"전공필수",major_elective:"전공선택",liberal_required:"필수교양",liberal_elective:"선택교양",unknown:"이수구분 확인 필요"};
  const matches = catalog.courses.filter(c => (!category || (c.category ?? "unknown") === category) &&
    `${c.title} ${c.courseId}`.toLocaleLowerCase().replace(/\s/g,"").includes(query.trim().toLocaleLowerCase().replace(/\s/g,"")));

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
      <div className="course-discovery">
        <label>과목 검색<input type="search" value={query} disabled={disabled} placeholder="과목명 또는 과목코드" onChange={e=>{setQuery(e.target.value);setCourseId("");}}/></label>
        <label>이수구분<select value={category} disabled={disabled} onChange={e=>{setCategory(e.target.value);setCourseId("");}}><option value="">전체 이수구분</option>{Object.entries(categories).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      </div>
      <p role="status">검색 결과 {matches.length}개{!matches.length && " · 검색어나 이수구분을 바꿔보세요."}</p>
      <label>
        과목
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} disabled={disabled}>
          <option value="">과목 선택</option>
          {matches.map((course) => (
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
