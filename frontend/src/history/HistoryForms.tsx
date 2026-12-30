import { useId, useState, type FormEvent, type ReactNode } from "react";
import { skillLabels } from "../features/recommendations/model";
import { courseCategories } from "../roadmap/labels";
import {
  activityTypes,
  emptyActivity,
  emptyCourse,
  historyStatuses,
  isCode,
  parseActivity,
  parseCourse,
  skillLevels,
  type ActivityForm,
  type ActivityValue,
  type CourseForm,
  type CourseValue,
  type Parsed,
  type Problems,
} from "./records";

type FieldProps = { id: string; "aria-invalid": boolean | undefined; "aria-describedby": string | undefined };

/** 이름표·입력 칸·오류 문구 한 묶음. 오류는 이름표 밖에 두어 칸 이름이 바뀌지 않게 한다. */
function Field({ label, problem, children }: { label: string; problem: string | undefined; children(props: FieldProps): ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-invalid": problem ? true : undefined, "aria-describedby": problem ? `${id}-problem` : undefined })}
      {problem && (
        <span id={`${id}-problem`} className="field-error">
          {problem}
        </span>
      )}
    </div>
  );
}

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));

type FieldsProps<Form> = { form: Form; problems: Problems<Form>; disabled: boolean; onChange(next: Form): void };

/** 과목 입력 칸. 직접 입력·저장 이력 수정·CSV 오류 행 고치기가 함께 쓴다. */
export function CourseFields({ form, problems, disabled, onChange }: FieldsProps<CourseForm>) {
  const text = (name: keyof CourseForm, label: string, placeholder?: string, size?: number) => (
    <Field label={label} problem={problems[name]}>
      {(props) => (
        <input {...props} value={form[name]} onChange={(e) => onChange({ ...form, [name]: e.target.value })} placeholder={placeholder} size={size} disabled={disabled} />
      )}
    </Field>
  );
  const select = (name: "category" | "trackSlot" | "status", label: string, labels: Record<string, string>, blank?: string) => (
    <Field label={label} problem={problems[name]}>
      {(props) => (
        <select {...props} value={form[name]} onChange={(e) => onChange({ ...form, [name]: e.target.value })} disabled={disabled}>
          {blank !== undefined && <option value="">{blank}</option>}
          {/* 파일에서 온 알 수 없는 값은 지우지 않고 그대로 보여 주어 무엇을 고쳐야 하는지 알게 한다. */}
          {form[name] && !isCode(labels, form[name]) && <option value={form[name]}>{form[name]} (알 수 없는 값)</option>}
          {options(labels)}
        </select>
      )}
    </Field>
  );
  return (
    <>
      {text("term", "학기", "예: 2026-1 / 2026-S / 2026-W", 12)}
      {text("courseCode", "과목코드", undefined, 14)}
      {text("title", "과목명")}
      {text("credits", "학점", "예: 3", 5)}
      {select("category", "이수구분", courseCategories, "미확인")}
      {select("trackSlot", "트랙", { "1": "1트랙", "2": "2트랙" }, "없음·미확인")}
      {select("status", "상태", historyStatuses, form.status === "" ? "선택" : undefined)}
    </>
  );
}

function ActivityFields({ form, problems, disabled, onChange }: FieldsProps<ActivityForm>) {
  const set = (name: keyof ActivityForm) => (e: { target: { value: string } }) => onChange({ ...form, [name]: e.target.value });
  return (
    <>
      <Field label="종류" problem={problems.type}>
        {(props) => (
          <select {...props} value={form.type} onChange={set("type")} disabled={disabled}>
            {options(activityTypes)}
          </select>
        )}
      </Field>
      <Field label="이름" problem={problems.title}>
        {(props) => <input {...props} value={form.title} onChange={set("title")} disabled={disabled} />}
      </Field>
      <Field label="학기 (선택)" problem={problems.term}>
        {(props) => <input {...props} value={form.term} onChange={set("term")} placeholder="예: 2026-1" size={8} disabled={disabled} />}
      </Field>
      <Field label="링크 (선택)" problem={problems.url}>
        {(props) => <input {...props} type="url" value={form.url} onChange={set("url")} placeholder="https://" disabled={disabled} />}
      </Field>
      <Field label="요약 (선택)" problem={problems.summary}>
        {(props) => <textarea {...props} value={form.summary} onChange={set("summary")} rows={2} disabled={disabled} />}
      </Field>
      <Field label="관련 역량 (선택)" problem={problems.skill}>
        {(props) => (
          <select {...props} value={form.skill} onChange={set("skill")} disabled={disabled}>
            <option value="">추천에 쓰지 않음</option>
            {options(skillLabels)}
          </select>
        )}
      </Field>
      {form.skill && (
        <Field label="역량 수준" problem={problems.level}>
          {(props) => (
            <select {...props} value={form.level} onChange={set("level")} disabled={disabled}>
              {options(skillLevels)}
            </select>
          )}
        </Field>
      )}
    </>
  );
}

type EntryFormProps<Value, Form> = {
  label: string;
  submitText: string;
  /** 고칠 때의 처음 값. 새로 적을 때는 넣지 않는다. */
  initial?: Form;
  disabled: boolean;
  /** 이 값을 넣을 수 없는 이유(이미 있음 등). 없으면 null. */
  problem(value: Value): string | null;
  onSubmit(value: Value): void;
  onClose?(): void;
};

function EntryForm<Value, Form>({
  label,
  submitText,
  initial,
  disabled,
  problem,
  onSubmit,
  onClose,
  parse,
  reset,
  fields: Fields,
}: EntryFormProps<Value, Form> & {
  parse(form: Form): Parsed<Value, Form>;
  /** 새로 넣은 뒤의 빈 양식. 이어서 적기 쉽게 학기 같은 값은 남긴다. */
  reset(form: Form): Form;
  fields(props: FieldsProps<Form>): ReactNode;
} & { initial: Form }) {
  const [form, setForm] = useState(initial);
  const [problems, setProblems] = useState<Problems<Form>>({});
  const [message, setMessage] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parse(form);
    setProblems(parsed.problems ?? {});
    if (parsed.problems) return setMessage("표시된 칸을 고쳐 주세요.");
    const found = problem(parsed.value as Value);
    setMessage(found);
    if (found) return;
    onSubmit(parsed.value as Value);
    setForm(reset(form));
  };
  return (
    <form className="add-item" onSubmit={submit} aria-label={label} noValidate>
      <Fields form={form} problems={problems} disabled={disabled} onChange={setForm} />
      <button type="submit" disabled={disabled}>
        {submitText}
      </button>
      {onClose && (
        <button type="button" onClick={onClose}>
          닫기
        </button>
      )}
      {message && (
        <p className="field-error" role="alert">
          {message}
        </p>
      )}
    </form>
  );
}

export function CourseEntryForm(props: EntryFormProps<CourseValue, CourseForm>) {
  return (
    <EntryForm
      {...props}
      initial={props.initial ?? emptyCourse}
      parse={parseCourse}
      reset={(form) => ({ ...emptyCourse, term: form.term, status: form.status })}
      fields={CourseFields}
    />
  );
}

export function ActivityEntryForm(props: EntryFormProps<ActivityValue, ActivityForm>) {
  return (
    <EntryForm
      {...props}
      initial={props.initial ?? emptyActivity}
      parse={parseActivity}
      reset={(form) => ({ ...emptyActivity, type: form.type })}
      fields={ActivityFields}
    />
  );
}
