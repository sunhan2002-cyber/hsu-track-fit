import { useId, useState, type FormEvent, type ReactNode, type Ref } from "react";
import { isEdited, type DraftItem } from "./draft";
import { categoryText, customDetail } from "./categories";
import { activityKindLabel, brief, credits, expected, itemStatusLabel, recognitionLabel, safeSourceUrl, SourceBadge } from "./labels";
import { offeringFor, offeringText } from "./offering";
import type { Course, SchoolSystems, Track } from "./roadmapApi";
import { SystemFacts } from "./SystemFacts";
import { Grip, type GrabPoint } from "./TermDrag";
import { AFTER_YEARS, isAfter, planTermError, termCode, termName } from "./terms";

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

/** 한 학기의 과목 카드. 학점은 담아 둔 과목을 더한 값이고, 졸업 인정은 저장한 뒤 서버 점검으로 확인한다. */
export function TermCard({ term, amount, over, target, empty, disabled, onAdd, children }: {
  term: string;
  amount: string;
  /** 점검에서 학점 상한을 넘은 학기인지. */
  over: boolean;
  /** 끌고 있는 것이 이 카드 위에 있는지. */
  target: boolean;
  /** 담은 과목이 하나도 없는지. */
  empty: boolean;
  disabled: boolean;
  /** 이 학기에 과목을 더 넣을 때. 계획할 수 없는 지난 학기면 넘기지 않는다. */
  onAdd?(): void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="term" aria-labelledby={id} data-term={term} data-drop={term} data-target={target}>
      <header>
        <h3 id={id}>{termName(term)}</h3>
        <span data-over={over}>{over ? `${amount} · 상한을 넘었어요` : amount}</span>
      </header>
      {empty && <p className="sub">아직 정한 과목이 없어요.</p>}
      <ul>{children}</ul>
      {onAdd && (
        <button type="button" className="bare" disabled={disabled} onClick={onAdd} aria-label={`${termName(term)} 과목 추가`}>
          과목 추가
        </button>
      )}
    </section>
  );
}

export type Change = { term: string; title?: string; points?: number | null };

type RowProps = {
  item: DraftItem;
  /** 단추 이름에 쓰는 이름. 과목은 과목코드까지 적는다. */
  name: string;
  /** 학기 입력 후보. */
  terms: string[];
  locked: boolean;
  /** 이 값으로 고칠 수 없는 이유(같은 학기에 이미 있음 등). 고칠 수 있으면 null. */
  problem(change: Change): string | null;
  /** 같은 학기에 같은 항목이 또 있는지. */
  repeated: boolean;
  /** 점검에서 교육과정이나 개설 규칙과 다른 학기로 나온 과목인지. */
  offTerm?: boolean;
  /** 로드맵 현황에서 듣지 못했다고 표시한 과목인지. 그 학기의 학점에 세지 않는다. */
  missed?: boolean;
  onEdit(change: Change): void;
  onUndo(): void;
  onRemove(): void;
  onRestore(): void;
  /** 잡아 끌기 시작했을 때. 학기로 옮기지 않는 줄이면 넘기지 않는다. */
  onGrab?(point: GrabPoint, onPress: () => void): void;
};

/** 과목 한 줄. */
export function CourseRow({ course, tracks, ...row }: RowProps & { course: Course | undefined; tracks?: readonly Track[] }) {
  const { item } = row;
  const facts = [
    course?.custom ? "직접 입력" : item.courseId,
    course ? credits(course.credits) : "목록에 없는 과목",
    categoryText(course, tracks),
    customDetail(course),
    item.status !== "planned" && itemStatusLabel(item.status),
    (item.recognitionStatus === "approved" || item.recognitionStatus === "rejected") && recognitionLabel(item.recognitionStatus),
    // 아직 듣지 않은 계획은 모두 확인 전이라 적지 않고, 이미 들은 과목만 알린다.
    item.status === "completed" && item.recognitionStatus === "needs_review" && "인정 확인 전",
  ].filter(Boolean);
  return (
    <PlanRow {...row} title={course?.title ?? item.courseId!}>
      {facts.join(" · ")} · <OfferingText course={course} term={item.term} />
      {/* 개설이 미확인이라고 이미 적은 과목에는 같은 뜻의 '미확인' 표시를 다시 붙이지 않는다. */}
      {!course?.custom && course?.sourceStatus !== "verified" && !(course?.sourceStatus === "needs_review" && !offeringFor(course, item.term).confirmed) && <> <SourceBadge status={course?.sourceStatus} /></>}
    </PlanRow>
  );
}

/** 비교과·학사제도·교외 활동 한 줄. 학교 목록에 있는 제도에는 그 안내를 접어 둔다. */
export function ActivityRow({ systems, busy, ...row }: RowProps & {
  systems?: SchoolSystems;
  /** 그 학기에 담은 과목이 있는지. 휴학처럼 과목을 들을 수 없는 제도와 어긋나면 알린다. */
  busy: boolean;
}) {
  const { kind, term, title, points, removed } = row.item;
  const system = systems?.systems.find(({ name }) => name === title);
  return (
    <PlanRow {...row} title={title!} more={system && (
      <>
        {system.noCourses && busy && !removed && <span className="tag">이 학기에 담은 과목이 있음</span>}
        <details>
          <summary>대상과 신청 보기</summary>
          <SystemFacts system={system} checkedOn={systems!.checkedOn} />
        </details>
      </>
    )}>
      {[termName(term), activityKindLabel(kind), expected(points)].filter(Boolean).join(" · ")}
    </PlanRow>
  );
}

/** 졸업 후 계획 한 줄. 적은 글을 그대로 보여 준다. */
export function AfterRow(row: RowProps) {
  return (
    <PlanRow {...row} title={row.item.title!}>
      {termName(row.item.term)}
    </PlanRow>
  );
}

const rowState = (item: DraftItem) => {
  if (item.removed) return "removed";
  if (!item.saved) return "new";
  return isEdited(item) ? "edited" : "saved";
};

/** 저장된 값에서 무엇이 바뀌었는지 짧게 알린다. */
function StateTags({ item, repeated, offTerm, missed }: Pick<RowProps, "item" | "repeated" | "offTerm" | "missed">) {
  const state = rowState(item);
  return (
    <>
      {state === "new" && <span className="tag">새 항목 · 저장 전</span>}
      {state === "removed" && <span className="tag">삭제 예정</span>}
      {state === "edited" && <span className="tag">수정 · 저장 전 ({savedText(item)}에서 바꿈)</span>}
      {repeated && <span className="tag">같은 학기에 또 있음</span>}
      {offTerm && <span className="tag">열리는 학기 확인 필요</span>}
      {missed && <span className="tag">듣지 못함 · 학점에서 뺌</span>}
    </>
  );
}

/** 저장된 학기. 이름이나 예정 포인트가 바뀌었으면 그것도 함께 적는다. */
function savedText({ saved, title, points }: DraftItem) {
  if (!saved) return "";
  return [termCode(saved.term), title !== saved.title && saved.title && brief(saved.title), points !== saved.points && (expected(saved.points) ?? "예정 포인트 없음")].filter(Boolean).join(" · ");
}

function PlanRow({ item, name, title, terms, locked, problem, repeated, offTerm, missed, onEdit, onUndo, onRemove, onRestore, onGrab, more, children }: RowProps & { title: string; more?: ReactNode; children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const state = rowState(item);
  const label = `${name} ${termCode(item.term)}`;
  // 이수했거나 신청한 과목의 학기는 계획이 아니므로 여기서 고치지 않는다.
  const movable = item.status === "planned" && !item.removed;
  return (
    <li data-state={state} data-course-id={item.courseId ?? undefined}>
      <div className="row-text">
        <b>
          {movable && onGrab && <Grip locked={locked} onGrab={(point) => onGrab(point, () => setEditing(true))} />}
          {item.removed ? <del>{title}</del> : title}
        </b>
        <small>{children}</small>
        <StateTags item={item} repeated={repeated} offTerm={offTerm} missed={missed} />
        {more}
      </div>
      <div className="row-actions">
        {item.removed ? (
          <button type="button" className="small" onClick={onRestore} disabled={locked} aria-label={`${label} 삭제 취소`}>
            삭제 취소
          </button>
        ) : (
          <>
            {movable && !editing && (
              <button type="button" className="small" onClick={() => setEditing(true)} disabled={locked} aria-label={`${label} 수정`}>
                수정
              </button>
            )}
            {state === "edited" && (
              <button type="button" className="small" onClick={onUndo} disabled={locked} aria-label={`${label} 수정 취소`}>
                수정 취소
              </button>
            )}
            <button type="button" className="small" onClick={onRemove} disabled={locked} aria-label={`${label} 삭제`}>
              삭제
            </button>
          </>
        )}
      </div>
      {editing && !item.removed && (
        <EditForm
          label={label}
          item={item}
          terms={terms}
          disabled={locked}
          problem={problem}
          onApply={(change) => {
            onEdit(change);
            setEditing(false);
          }}
          onClose={() => setEditing(false)}
        />
      )}
    </li>
  );
}

type EditProps = {
  label: string;
  item: DraftItem;
  terms: string[];
  disabled: boolean;
  problem(change: Change): string | null;
  onApply(change: Change): void;
  onClose(): void;
};

function EditForm({ label, item: { kind, term, title, points }, terms, disabled, problem, onApply, onClose }: EditProps) {
  const [nextTerm, setNextTerm] = useState(term);
  const [nextTitle, setNextTitle] = useState(title ?? "");
  const [nextPoints, setNextPoints] = useState(String(points ?? ""));
  const [error, setError] = useState<string | null>(null);
  const after = isAfter(term);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const change: Change = title === null ? { term: nextTerm.trim() } : { term: nextTerm.trim(), title: nextTitle.trim(), points: pointsOf(nextPoints) };
    const found = (change.title === "" ? (after ? "계획을 적으세요." : "활동 이름을 입력하세요.") : null) ?? (after ? null : planTermError(change.term)) ?? problem(change);
    if (found) return setError(found);
    onApply(change);
  };
  return (
    <form className="add-item" onSubmit={submit} aria-label={`${label} 수정`}>
      {title !== null && !after && (
        <label>
          활동 이름
          <input value={nextTitle} onChange={(e) => setNextTitle(e.target.value)} disabled={disabled} maxLength={200} />
        </label>
      )}
      {after ? (
        <AfterFields year={nextTerm} onYear={setNextTerm} text={nextTitle} onText={setNextTitle} disabled={disabled} />
      ) : (
        <TermInput label="새 학기" value={nextTerm} onChange={setNextTerm} terms={terms} disabled={disabled} />
      )}
      {kind === "program" && <PointsInput value={nextPoints} onChange={setNextPoints} disabled={disabled} />}
      <button type="submit" disabled={disabled}>
        편집본에 반영
      </button>
      <button type="button" className="bare" onClick={onClose}>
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

/** 예정 포인트 칸의 값. 비워 두면 모른다는 뜻이다. */
export const pointsOf = (value: string) => (value.trim() === "" ? null : Number(value));

/** 비교과를 마치면 받을 예정 포인트. 범위는 서버와 같다. */
export function PointsInput({ value, onChange, disabled }: { value: string; onChange(value: string): void; disabled: boolean }) {
  return (
    <label>
      예정 포인트 (선택)
      <input type="number" inputMode="numeric" min={1} max={1000} step={1} placeholder="예: 20" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
    </label>
  );
}

/** 졸업 후 계획의 두 칸: 졸업하고 몇 년 차인지와 그때 할 일. */
export function AfterFields({ year, onYear, text, onText, disabled, box }: {
  year: string;
  onYear(value: string): void;
  text: string;
  onText(value: string): void;
  disabled: boolean;
  box?: Ref<HTMLTextAreaElement>;
}) {
  return (
    <>
      <label>
        언제
        <select value={year} onChange={(e) => onYear(e.target.value)} disabled={disabled}>
          {AFTER_YEARS.map((value) => (
            <option key={value} value={value}>
              {termName(value)}
            </option>
          ))}
        </select>
      </label>
      <label className="wide after-text">
        하고 싶은 일
        <textarea ref={box} value={text} onChange={(e) => onText(e.target.value)} disabled={disabled} maxLength={300} placeholder="예: 정보처리기사를 따고 데이터 분석가로 일하기" />
      </label>
    </>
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
