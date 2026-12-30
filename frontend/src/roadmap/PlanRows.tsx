import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { DraftItem } from "./draft";
import { categoryText } from "./categories";
import { activityKindLabel, credits, itemStatusLabel, recognitionLabel, safeSourceUrl, SourceBadge } from "./labels";
import { offeringFor, offeringText } from "./offering";
import type { Course, Track } from "./roadmapApi";
import { planTermError } from "./terms";

/** 계획 학기의 개설 확인 상태. 저장하지 않고 볼 때마다 과목 자료에서 읽는다. */
export function OfferingText({ course, term }: { course: Course | undefined; term: string }) {
  const offering = offeringFor(course, term);
  const url = safeSourceUrl(offering.sourceUrl);
  return (
    <span data-offering={offering.confirmed ? "confirmed" : "unverified"}>
      {offeringText(offering, term)}
      {url && (
        <>
          {" "}
          <a href={url} target="_blank" rel="noreferrer">
            근거
          </a>
        </>
      )}
    </span>
  );
}

export type Change = { term: string; title?: string };

type RowProps = {
  item: DraftItem;
  name: string;
  /** 학기 입력 후보. */
  terms: string[];
  locked: boolean;
  /** 이 값으로 고칠 수 없는 이유(같은 학기에 이미 있음 등). 고칠 수 있으면 null. */
  problem(change: Change): string | null;
  /** 같은 학기에 같은 항목이 또 있는지. */
  repeated: boolean;
  onEdit(change: Change): void;
  onUndo(): void;
  onRemove(): void;
  onRestore(): void;
};

/** 과목 한 줄. */
export function CourseRow({ course, tracks, ...row }: RowProps & { course: Course | undefined; tracks?: readonly Track[] }) {
  const { item, name } = row;
  const category = categoryText(course, tracks);
  return (
    <PlanRow {...row} columns={8}>
      <td data-label="과목">
        {item.removed ? <del>{name}</del> : name}
        {category && <span className="tag">{category}</span>}
        {course?.custom && <span className="tag">직접 입력</span>}
        <StateTags {...row} />
      </td>
      <td data-label="학점">{course === undefined ? "미확인" : credits(course.credits)}</td>
      <td data-label="상태">{itemStatusLabel(item.status)}</td>
      <td data-label="인정 (서버)">{recognitionLabel(item.recognitionStatus)}</td>
      <td data-label="자료">
        {course?.custom ? "직접 입력" : <SourceBadge status={course?.sourceStatus} />}
      </td>
      <td data-label="개설">
        <OfferingText course={course} term={item.term} />
      </td>
    </PlanRow>
  );
}

/** 비교과·교외 활동 한 줄. */
export function ActivityRow(row: RowProps) {
  const { item, name } = row;
  return (
    <PlanRow {...row} columns={4}>
      <td data-label="종류">{activityKindLabel(item.kind)}</td>
      <td data-label="활동">
        {item.removed ? <del>{name}</del> : name}
        <StateTags {...row} />
      </td>
    </PlanRow>
  );
}

const rowState = (item: DraftItem) => {
  if (item.removed) return "removed";
  if (!item.saved) return "new";
  return item.term !== item.saved.term || item.title !== item.saved.title ? "edited" : "saved";
};

function StateTags({ item, repeated }: Pick<RowProps, "item" | "repeated">) {
  const state = rowState(item);
  return (
    <>
      {state === "new" && <span className="tag">새 항목 · 저장 전</span>}
      {state === "removed" && <span className="tag">삭제 예정</span>}
      {state === "edited" && <span className="tag">수정 · 저장 전 ({savedText(item)}에서 바꿈)</span>}
      {repeated && <span className="tag">같은 학기에 또 있음</span>}
    </>
  );
}

/** 바뀐 값만 적는다. 이름이 바뀌었으면 이름도 함께 적는다. */
function savedText(item: DraftItem) {
  if (!item.saved) return "";
  return item.title === item.saved.title ? item.saved.term : `${item.saved.term} · ${item.saved.title}`;
}

function PlanRow({ item, name, terms, locked, problem, onEdit, onUndo, onRemove, onRestore, columns, children }: RowProps & { columns: number; children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const state = rowState(item);
  const label = `${name} ${item.term}`;
  return (
    <>
      <tr data-state={state} data-course-id={item.courseId ?? undefined}>
        <td data-label="학기">{item.term}</td>
        {children}
        <td>
          <div className="row-actions">
            {item.removed ? (
              <button type="button" onClick={onRestore} disabled={locked} aria-label={`${label} 삭제 취소`}>
                삭제 취소
              </button>
            ) : (
              <>
                {/* 이수했거나 신청한 과목의 학기는 계획이 아니므로 여기서 고치지 않는다. */}
                {item.status === "planned" && !editing && (
                  <button type="button" onClick={() => setEditing(true)} disabled={locked} aria-label={`${label} 수정`}>
                    수정
                  </button>
                )}
                {state === "edited" && (
                  <button type="button" onClick={onUndo} disabled={locked} aria-label={`${label} 수정 취소`}>
                    수정 취소
                  </button>
                )}
                <button type="button" onClick={onRemove} disabled={locked} aria-label={`${label} 삭제`}>
                  삭제
                </button>
              </>
            )}
          </div>
        </td>
      </tr>
      {editing && !item.removed && (
        <tr data-state="editing">
          <td colSpan={columns}>
            <EditForm
              label={label}
              term={item.term}
              title={item.title}
              terms={terms}
              disabled={locked}
              problem={problem}
              onApply={(change) => {
                onEdit(change);
                setEditing(false);
              }}
              onClose={() => setEditing(false)}
            />
          </td>
        </tr>
      )}
    </>
  );
}

type EditProps = {
  label: string;
  term: string;
  title: string | null;
  terms: string[];
  disabled: boolean;
  problem(change: Change): string | null;
  onApply(change: Change): void;
  onClose(): void;
};

function EditForm({ label, term, title, terms, disabled, problem, onApply, onClose }: EditProps) {
  const [nextTerm, setNextTerm] = useState(term);
  const [nextTitle, setNextTitle] = useState(title ?? "");
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const change: Change = title === null ? { term: nextTerm.trim() } : { term: nextTerm.trim(), title: nextTitle.trim() };
    const found = (change.title === "" ? "활동 이름을 입력하세요." : null) ?? planTermError(change.term) ?? problem(change);
    if (found) return setError(found);
    onApply(change);
  };
  return (
    <form className="add-item" onSubmit={submit} aria-label={`${label} 수정`}>
      {title !== null && (
        <label>
          활동 이름
          <input value={nextTitle} onChange={(e) => setNextTitle(e.target.value)} disabled={disabled} maxLength={200} />
        </label>
      )}
      <TermInput label="새 학기" value={nextTerm} onChange={setNextTerm} terms={terms} disabled={disabled} />
      <button type="submit" disabled={disabled}>
        편집본에 반영
      </button>
      <button type="button" onClick={onClose}>
        닫기
      </button>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

type TermInputProps = {
  label: string;
  value: string;
  onChange(value: string): void;
  terms: string[];
  disabled: boolean;
  describedBy?: string;
};

export function TermInput({ label, value, onChange, terms, disabled, describedBy }: TermInputProps) {
  const listId = useId();
  return (
    <label>
      {label}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        list={listId}
        placeholder="예: 2027-1"
        disabled={disabled}
        aria-describedby={describedBy}
      />
      <datalist id={listId}>
        {terms.map((term) => (
          <option key={term} value={term} />
        ))}
      </datalist>
    </label>
  );
}
