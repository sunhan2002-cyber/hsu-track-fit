import { courseCategories } from "../roadmap/labels";
import { courseDiff, courseKey, historyStatuses, isCode, parseCourse, type CourseForm, type CourseValue, type Problems } from "./records";

/**
 * 이력 CSV 1종 해석 (W2-GH-01, 양식은 재겸 W2-JG-02와 합의 전 제안).
 * 파일은 브라우저에서만 읽는다. 원본·모르는 열은 서버로 보내지 않고, 모르는 열은 이름만 알려 준다.
 */
export const csvColumns = { 학기: "term", 과목코드: "courseCode", 과목명: "title", 학점: "credits", 이수구분: "category", 트랙: "trackSlot", 상태: "status" } as const;
const STUDENT_COLUMN = "학생ID";
export const csvSample = [
  Object.keys(csvColumns).join(","),
  "2026-1,SYN-HIST-101,합성 교양 글쓰기,3,필수교양,,이수",
  "2026-1,SYN-HIST-201,합성 전공 기초,3,전공기초,1,이수",
  "2026-2,SYN-HIST-202,합성 전공 실습,2,,,수강 중",
].join("\r\n");

export const MAX_CSV_BYTES = 1024 * 1024;
export const MAX_CSV_ROWS = 500;

/** 파일 전체를 쓸 수 없는 문제. 행 단위 오류는 미리보기에서 고친다. */
export class CsvFileError extends Error {}

export type CsvRow = {
  /** 원본 파일의 줄 번호. */
  line: number;
  form: CourseForm;
  /** 열 개수가 달라 값이 밀렸을 수 있다. 학생이 고쳐서 확인해야 한다. */
  shifted: boolean;
};
export type CsvFile = { rows: CsvRow[]; ignoredColumns: string[]; encoding: "UTF-8" | "CP949" };

/** UTF-8이 아니면 한글 Windows·엑셀 기본값인 CP949로 읽는다. 둘 다 아니면 손상된 파일로 본다. */
export function decodeCsv(bytes: Uint8Array): { text: string; encoding: CsvFile["encoding"] } {
  if (bytes.byteLength > MAX_CSV_BYTES) throw new CsvFileError("파일이 1MB보다 큽니다. 이력 CSV가 맞는지 확인하세요.");
  for (const [label, encoding] of [["utf-8", "UTF-8"], ["euc-kr", "CP949"]] as const) {
    try {
      const text = new TextDecoder(label, { fatal: true }).decode(bytes);
      if (!text.includes("\0")) return { text, encoding };
    } catch {
      // 다음 인코딩으로 읽어 본다.
    }
  }
  throw new CsvFileError("CSV로 읽을 수 없는 파일입니다. 엑셀에서 'CSV UTF-8' 형식으로 다시 저장해 주세요.");
}

/** 따옴표·쉼표·줄바꿈이 들어간 값을 처리한다. 각 행은 시작한 줄 번호를 함께 갖는다. */
function splitRows(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim())) rows.push({ line: start, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === "\n") line += 1;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else if (char === "\n") {
      endRow();
      start = line;
    } else if (char !== "\r") cell += char;
  }
  if (quoted) throw new CsvFileError(`${start}번째 줄의 큰따옴표가 닫히지 않아 읽을 수 없습니다.`);
  endRow();
  return rows;
}

const codeOf = (labels: Record<string, string>, aliases: Record<string, string>, value: string) => {
  const text = value.replace(/\s/g, "");
  const found = Object.entries(labels).find(([, label]) => label.replace(/\s/g, "") === text)?.[0];
  return found ?? (isCode(aliases, text) ? aliases[text] : value.trim());
};
const categoryAliases = {
  전기: "major_basic", 전필: "major_required", 전선: "major_elective", 교필: "liberal_required", 교양필수: "liberal_required",
  선필교: "liberal_distribution", 일교: "liberal_elective", 교선: "liberal_elective", 교양선택: "liberal_elective", 일선: "free_elective",
};
const statusAliases = { 신청: "registered", 수강: "registered" };

export function parseHistoryCsv(text: string, studentId: string, encoding: CsvFile["encoding"] = "UTF-8"): CsvFile {
  const [header, ...body] = splitRows(text);
  if (!header) throw new CsvFileError("빈 파일입니다.");
  const names = header.cells.map((name) => name.trim());
  const missing = Object.keys(csvColumns).filter((name) => !names.includes(name));
  if (missing.length > 0) throw new CsvFileError(`첫 줄에 열 이름이 있어야 합니다. 없는 열: ${missing.join(", ")}`);
  const repeated = names.find((name, index) => name && names.indexOf(name) !== index);
  if (repeated) throw new CsvFileError(`열 이름이 두 번 나옵니다: ${repeated}`);
  if (body.length === 0) throw new CsvFileError("열 이름만 있고 이력이 없습니다.");
  if (body.length > MAX_CSV_ROWS) throw new CsvFileError(`한 번에 ${MAX_CSV_ROWS}행까지 가져올 수 있습니다(파일 ${body.length}행).`);

  const owner = names.indexOf(STUDENT_COLUMN);
  if (owner >= 0) {
    const others = body.filter((row) => (row.cells[owner] ?? "").trim() !== studentId).map((row) => row.line);
    // 다른 학생의 ID는 화면에도 적지 않는다.
    if (others.length > 0) throw new CsvFileError(`${STUDENT_COLUMN}가 지금 학생과 다르거나 비어 있어 가져오지 않았습니다(${others.slice(0, 5).join(", ")}번째 줄).`);
  }

  const rows = body.map(({ line, cells }): CsvRow => {
    const read = (name: keyof typeof csvColumns) => (cells[names.indexOf(name)] ?? "").trim();
    return {
      line,
      shifted: cells.slice(names.length).some((value) => value.trim()),
      form: {
        term: read("학기").replace(/^(\d{4})[- /]*(하계|여름|동계|겨울)(?:계절)?(?:학기)?$/, (_,year:string,season:string)=>`${year}-${["하계","여름"].includes(season)?"S":"W"}`),
        courseCode: read("과목코드"),
        title: read("과목명"),
        credits: read("학점"),
        category: read("이수구분") && codeOf(courseCategories, categoryAliases, read("이수구분")),
        trackSlot: read("트랙").replace(/^제?([12])트랙$/, "$1"),
        status: codeOf(historyStatuses, statusAliases, read("상태")),
      },
    };
  });
  return { rows, encoding, ignoredColumns: names.filter((name) => name && name !== STUDENT_COLUMN && !isCode(csvColumns, name)) };
}

export type RowCheck = {
  value: CourseValue | null;
  problems: Problems<CourseForm> | null;
  /**
   * new=새 이력, same=저장된 것과 같음(가져올 것 없음), update=같은 과목·학기의 저장된 값이 다름,
   * repeat=파일 앞쪽 행과 값까지 같음, choose=파일 안에서 같은 과목·학기의 값이 서로 다름, invalid=고쳐야 함.
   */
  kind: "new" | "same" | "update" | "repeat" | "choose" | "invalid";
  message: string | null;
};

/** 각 행을 검사하고 저장된 이력·파일 안의 다른 행과 견준다. 행을 고치거나 이력이 바뀌면 다시 부른다. */
export function checkRows(rows: readonly CsvRow[], existing: readonly CourseValue[]): RowCheck[] {
  const parsed = rows.map((row) => parseCourse(row.form));
  const saved = new Map(existing.map((course) => [courseKey(course), course]));
  return parsed.map(({ value, problems }, index) => {
    if (!value) return { value, problems, kind: "invalid", message: null };
    if (rows[index].shifted) {
      return { value: null, problems: null, kind: "invalid", message: "열이 첫 줄보다 많아 값이 밀렸을 수 있습니다. 값을 확인하고 고쳐 주세요. 쉼표가 든 값은 큰따옴표로 감쌉니다." };
    }
    const key = courseKey(value);
    const twins = parsed.flatMap((other, at) => (at !== index && other.value && !rows[at].shifted && courseKey(other.value) === key ? [{ at, value: other.value }] : []));
    const conflicting = twins.filter((twin) => courseDiff(twin.value, value).length > 0);
    if (conflicting.length > 0) {
      const lines = conflicting.map((twin) => rows[twin.at].line).join(", ");
      return { value, problems, kind: "choose", message: `${lines}번째 줄과 같은 과목·학기인데 값이 다릅니다. 맞는 행 하나만 고르세요.` };
    }
    const first = twins.find((twin) => twin.at < index);
    if (first) return { value, problems, kind: "repeat", message: `${rows[first.at].line}번째 줄과 같은 내용이라 가져오지 않습니다.` };
    const before = saved.get(key);
    if (before) {
      const diff = courseDiff(before, value);
      if (diff.length === 0) return { value, problems, kind: "same", message: "이미 있는 이력과 같아 가져오지 않습니다." };
      return { value, problems, kind: "update", message: `이미 있는 이력을 바꿉니다: ${diff.join(", ")}` };
    }
    const retake = existing.find((course) => course.courseCode.toUpperCase() === value.courseCode.toUpperCase());
    return { value, problems, kind: "new", message: retake ? `다른 학기(${retake.term}) 이력이 있습니다. 재수강이면 그대로 가져오세요.` : null };
  });
}
