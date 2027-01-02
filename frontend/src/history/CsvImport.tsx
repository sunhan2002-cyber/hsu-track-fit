import { HistoryImportGuide } from "./HistoryImportGuide";
import { api, type ApiClient } from "../api/client";
import { useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { courseCategories } from "../roadmap/labels";
import { CourseFields } from "./HistoryForms";
import { checkRows, CsvFileError, csvColumns, csvSample, decodeCsv, parseHistoryCsv, type CsvFile, type CsvRow, type RowCheck } from "./csv";
import { courseKey, historyStatuses, labelOf, parseCourse, type CourseForm, type CourseValue } from "./records";

type Preview = Omit<CsvFile, "rows"> & { name: string; warnings?: string[] };
/** 고른 행. 판정이 바뀌면(예: 그 사이 같은 이력이 생김) 다시 고르게 하려고 고를 때의 판정을 함께 둔다. */
type Selection = Record<number, RowCheck["kind"]>;

const selectable = (kind: RowCheck["kind"]) => kind === "new" || kind === "update" || kind === "choose";

/**
 * 과목 이력 미리보기. CSV는 브라우저, 엑셀·PDF는 일시적 서버 파서로 읽는다.
 * 고른 행만 편집본으로 넘긴다. 미리보기 API는 저장하지 않으며 취소하면 편집본도 그대로다.
 */
export function CsvImport({
  studentId,
  existing,
  disabled,
  onApply,
  syntheticOnly = false,
  client = api,
}: {
  studentId: string;
  syntheticOnly?: boolean;
  client?: ApiClient;
  /** 지금 편집본의 과목 이력(삭제 예정 제외). 중복 확인에 쓴다. */
  existing: readonly CourseValue[];
  disabled: boolean;
  onApply(values: CourseValue[]): void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [selection, setSelection] = useState<Selection>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reading = useRef(0);
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const hintId = useId();

  const close = (message: string | null) => {
    reading.current += 1;
    setPreview(null);
    setRows([]);
    setSelection({});
    setError(null);
    setNotice(message);
    setBusy(false);
  };

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    close(null);
    const turn = reading.current;
    setBusy(true);
    try {
      if (file.size > 10 * 1024 * 1024) throw new CsvFileError("파일은 10MB 이하로 올려 주세요.");
      let parsedFile: CsvFile & {warnings?: string[]};
      if (/\.csv$/i.test(file.name)) {
        const { text, encoding } = decodeCsv(new Uint8Array(await file.arrayBuffer()));
        parsedFile = parseHistoryCsv(text, studentId, encoding);
      } else {
        const body = new FormData(); body.append("studentId",studentId); body.append("file",file);
        parsedFile = await client.request<CsvFile & {warnings: string[]}>("/history/import-preview", {method:"POST",body,timeoutMs:60000});
      }
      if (turn !== reading.current) return; // 읽는 사이 다른 파일을 골랐다
      const { rows: parsed, ...rest } = parsedFile;
      setPreview({ ...rest, name: file.name });
      setRows(parsed);
      const checks = checkRows(parsed, existing);
      setSelection(Object.fromEntries(parsed.flatMap((row, i) => (checks[i].kind === "new" ? [[row.line, "new" as const]] : []))));
    } catch (e) {
      if (turn !== reading.current) return;
      setError(e instanceof Error ? e.message : "파일을 읽지 못했습니다. 다시 골라 주세요.");
    } finally {
      if (turn === reading.current) setBusy(false);
      input.value = ""; // 같은 파일을 고쳐서 다시 고를 수 있게 한다
    }
  };

  const checks = checkRows(rows, existing);
  const isSelected = (index: number) => selectable(checks[index].kind) && selection[rows[index].line] === checks[index].kind;
  const chosen = rows.flatMap((_, index) => (isSelected(index) ? [checks[index].value!] : []));
  const count = (...kinds: RowCheck["kind"][]) => checks.filter((check) => kinds.includes(check.kind)).length;

  const toggle = (index: number) => {
    const { kind, value } = checks[index];
    const next = { ...selection };
    if (isSelected(index)) delete next[rows[index].line];
    else {
      // 값이 서로 다른 같은 과목·학기는 하나만 고를 수 있다.
      rows.forEach((row, at) => {
        const other = checks[at].value;
        if (other && value && courseKey(other) === courseKey(value)) delete next[row.line];
      });
      next[rows[index].line] = kind;
    }
    setSelection(next);
  };

  const fix = (index: number, form: CourseForm) => {
    const nextRows = rows.map((row, at) => (at === index ? { ...row, form, shifted: false } : row));
    setRows(nextRows);
    const { kind } = checkRows(nextRows, existing)[index];
    if (kind === "new") setSelection((current) => ({ ...current, [rows[index].line]: kind }));
  };

  return (
    <section aria-labelledby="csv-heading" id="history-csv-import">
      <h2 id="csv-heading">파일로 과목 이력 가져오기</h2>
      <HistoryImportGuide disabled={disabled || busy} onChooseFile={()=>fileInput.current?.click()} />
      <div className="upload-form">
        <div className="field">
          <label htmlFor={inputId}>이력 파일 (엑셀·PDF·CSV)</label>
          <input ref={fileInput} id={inputId} type="file" accept=".xlsx,.xls,.pdf,.csv" onChange={choose} disabled={disabled || busy} aria-describedby={hintId} />
        </div>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${csvSample}`)}`} download="trackfit-history-sample.csv">
          양식 예시 받기
        </a>
        <p id={hintId} className="hint">
          학교 엑셀·텍스트 PDF는 10MB, CSV는 1MB까지 지원합니다. 엑셀·PDF는 서버에서 일시적으로 분석하며 원본을 저장하거나 AI에 보내지 않습니다. CSV 양식 열: {Object.keys(csvColumns).join(", ")}. {syntheticOnly ? "시연 학생에는 합성 자료만 사용하세요." : "확인 후 저장한 과목 내역만 서버에 남습니다."}
        </p>
        {busy && <p role="status">과목 내역을 읽는 중입니다. 아직 저장하지 않습니다.</p>}
      </div>
      {error && (
        <p className="error-notice" role="alert" data-testid="csv-error">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {preview && (
        <div className="confirm-box" data-testid="csv-preview">
          <h3>미리보기: {preview.name}</h3>
          {preview.warnings?.map((warning)=><p className="hint" key={warning}>{warning}</p>)}
          <p role="status" data-testid="csv-summary">
            전체 {rows.length}행 · 가져올 수 있음 {count("new", "update", "choose")}행 · 고쳐야 함 {count("invalid")}행 · 가져올 것 없음{" "}
            {count("same", "repeat")}행. 아직 저장된 이력은 바뀌지 않았습니다.
          </p>
          {preview.encoding === "CP949" && <p className="hint">CP949(엑셀 기본) 인코딩으로 읽었습니다. 글자가 깨져 보이면 취소하세요.</p>}
          {preview.ignoredColumns.length > 0 && (
            <p className="hint" data-testid="csv-ignored">
              쓰지 않는 열은 읽지 않았고 보내지도 않습니다: {preview.ignoredColumns.join(", ")}
            </p>
          )}
          <table className="row-table" data-testid="csv-rows">
            <thead>
              <tr>
                <th scope="col">선택</th>
                <th scope="col">과목</th>
                <th scope="col">줄</th>
                <th scope="col">학기</th>
                <th scope="col">학점</th>
                <th scope="col">이수구분·트랙</th>
                <th scope="col">상태</th>
                <th scope="col">확인</th>
                <th scope="col">편집</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <PreviewRow
                  key={row.line}
                  row={row}
                  check={checks[index]}
                  selected={isSelected(index)}
                  disabled={disabled}
                  onToggle={() => toggle(index)}
                  onFix={(form) => fix(index, form)}
                />
              ))}
            </tbody>
          </table>
          <div className="buttons stay">
            <button
              type="button"
              className="primary"
              disabled={disabled || chosen.length === 0}
              onClick={() => {
                onApply(chosen);
                close(null);
              }}
            >
              고른 {chosen.length}행을 편집본에 넣기
            </button>
            <button type="button" onClick={() => close("가져오기를 취소했습니다. 편집본과 저장된 이력은 그대로입니다.")}>
              가져오기 취소
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

const kindLabels: Record<RowCheck["kind"], string> = {
  new: "새 이력",
  update: "기존 이력 변경",
  choose: "하나만 선택",
  same: "이미 있음",
  repeat: "파일 안 중복",
  invalid: "고쳐야 함",
};

type RowProps = { row: CsvRow; check: RowCheck; selected: boolean; disabled: boolean; onToggle(): void; onFix(form: CourseForm): void };

function PreviewRow({ row, check, selected, disabled, onToggle, onFix }: RowProps) {
  const [editing, setEditing] = useState<CourseForm | null>(null);
  const { form } = row;
  const category = form.category ? labelOf(courseCategories, form.category) : "미확인";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    onFix(editing);
    if (!parseCourse(editing).problems) setEditing(null);
  };
  return (
    <>
      <tr data-kind={check.kind} data-line={row.line}>
        <td className="row-pick">
          <input type="checkbox" checked={selected} onChange={onToggle} disabled={disabled || !selectable(check.kind)} aria-label={`${row.line}번째 줄 ${form.title} 선택`} />
        </td>
        <td className="row-name">
          {form.title} ({form.courseCode})
        </td>
        <td data-label="줄">{row.line}</td>
        <td>{form.term}</td>
        <td data-label="학점">{form.credits}</td>
        <td>
          {category}
          {form.trackSlot && ` · ${form.trackSlot}트랙`}
        </td>
        <td>{labelOf(historyStatuses, form.status)}</td>
        <td className="row-note">
          <span className="tag">{kindLabels[check.kind]}</span>
          {check.message && <p className={check.kind === "invalid" ? "field-error" : "subtle"}>{check.message}</p>}
          {check.problems && (
            <ul className="problem-list">
              {Object.values(check.problems).map((problem) => (
                <li key={problem} className="field-error">
                  {problem}
                </li>
              ))}
            </ul>
          )}
        </td>
        <td className="row-edit">
          {!editing && (
            <div className="row-actions">
              <button type="button" onClick={() => setEditing(form)} disabled={disabled} aria-label={`${row.line}번째 줄 고치기`}>
                고치기
              </button>
            </div>
          )}
        </td>
      </tr>
      {editing && (
        <tr>
          <td colSpan={9}>
            <form className="add-item" onSubmit={submit} aria-label={`${row.line}번째 줄 고치기`} noValidate>
              <CourseFields form={editing} problems={check.problems ?? {}} disabled={disabled} onChange={setEditing} />
              <button type="submit" disabled={disabled}>
                고친 값으로 확인
              </button>
              <button type="button" onClick={() => setEditing(null)}>
                닫기
              </button>
            </form>
          </td>
        </tr>
      )}
    </>
  );
}
