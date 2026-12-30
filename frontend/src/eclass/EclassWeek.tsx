import { useState, type FormEvent } from "react";
import { studentChanged } from "../api/client";
import { ErrorNotice } from "../components/ErrorNotice";
import { formatKst, safeSourceUrl } from "../roadmap/labels";
import { useSession, useSessionResource } from "../session/SessionProvider";

type Kind = "video" | "assignment" | "quiz";
type ItemState = "done" | "missed" | "unchecked" | "week" | "later" | "undated";
export type EclassItem = {
  kind: Kind; courseId: string; courseTitle: string; label: string; title: string; url: string;
  opensAt: string | null; dueAt: string | null; dueText: string | null; done: boolean | null; state: ItemState;
  requiredTime: string | null; watchedTime: string | null;
};
export type EclassCourse = {
  courseId: string; title: string; week: { label: string; start: string; end: string } | null; missing: string[];
  attendance: { week: number; attended: boolean | null; endsAt: string | null }[];
};
export type EclassView = {
  asOf: string; weekStart: string; weekEnd: string; courses: EclassCourse[]; items: EclassItem[];
  communityCourses: number; skippedCourses: number;
};
type Saved = { studentId: string; status: "not_imported"; checkedAt: null } | (EclassView & { studentId: string; status: "ready"; checkedAt: string });

const KINDS: Record<Kind, string> = { video: "강의 영상", assignment: "과제", quiz: "퀴즈" };
const PARTS: Record<string, string> = { content: "강의 영상·주차", attendance: "온라인 출결", assignment: "과제", quiz: "퀴즈" };
const DAY = 86_400_000;
const dayFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short" });
const timeFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const day = (value: string | number) => dayFormat.format(new Date(value));
const clock = (value: string) => `${day(value)} ${timeFormat.format(new Date(value))}`;
/** 한국 날짜로 며칠 남았는지. 기기 시계가 아니라 서버가 준 기준 시각을 쓴다. */
const kstDay = (value: string) => Math.floor((Date.parse(value) + 9 * 3_600_000) / DAY);

function remaining(dueAt: string, asOf: string) {
  const days = kstDay(dueAt) - kstDay(asOf);
  if (Date.parse(dueAt) < Date.parse(asOf)) return "마감 지남";
  return days === 0 ? "오늘 마감" : days === 1 ? "내일 마감" : `D-${days}`;
}

function statusOf(item: EclassItem) {
  if (item.done === null) return item.kind === "video" ? "출석 미확인" : item.kind === "quiz" ? "응시 미확인" : "제출 미확인";
  if (item.kind === "video") return item.done ? "출석" : item.watchedTime ? `${item.watchedTime} 시청${item.requiredTime ? ` / ${item.requiredTime} 필요` : ""}` : "안 봄";
  return item.kind === "quiz" ? (item.done ? "응시함" : item.state === "missed" ? "응시 안 함" : "응시 전") : item.done ? "제출함" : "미제출";
}

/** e-Class에서 불러온 이번 주 강의 영상·과제·퀴즈·수업 주차·온라인 출결. 로드맵이 없어도 보인다. */
export function EclassWeek() {
  const { api } = useSession();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const data = useSessionResource(async (signal, student) => {
    const saved = await api.request<Saved>("/eclass", { signal });
    if (saved.studentId !== student.studentId) throw studentChanged();
    return saved;
  });
  if (data.status === "idle" || data.status === "loading") return <p role="status">e-Class 할 일을 불러오는 중…</p>;
  if (data.status === "error") return <ErrorNotice title="저장한 e-Class 할 일을 불러오지 못했습니다" error={data.error} onRetry={data.reload} />;
  const saved = data.value;
  const ready = saved.status === "ready";

  async function forget() {
    setError(null);
    try {
      await api.request("/eclass", { method: "DELETE" });
      setNotice("저장한 e-Class 목록을 지웠습니다.");
      data.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "지우지 못했습니다.");
    }
  }

  return (
    <section className="eclass" aria-labelledby="eclass-title" data-testid="eclass">
      <div className="my-heading">
        <h2 id="eclass-title">
          이번 주 e-Class
          {ready && <small>{day(saved.weekStart)} – {day(Date.parse(saved.weekEnd) - 1)}</small>}
        </h2>
        {ready && !open && <button type="button" onClick={() => { setNotice(""); setOpen(true); }}>다시 조회</button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {ready && Date.parse(saved.checkedAt) < Date.parse(saved.weekStart) && (
        <p className="notice" role="status">이번 주에 조회한 목록이 아닙니다. 새로 올라온 영상·과제가 빠졌을 수 있으니 다시 조회하세요.</p>
      )}
      {(open || !ready) && (
        <EclassImport
          studentId={saved.studentId}
          onCancel={ready ? () => setOpen(false) : undefined}
          onSaved={() => { setOpen(false); setNotice("e-Class 할 일을 저장했습니다."); data.reload(); }}
        />
      )}
      {ready && !open && (
        <>
          <EclassLists view={saved} />
          <p className="hint">
            {formatKst(saved.checkedAt)}에 조회한 내용입니다. 그 뒤에 보거나 제출한 것은 다시 조회해야 반영됩니다.{" "}
            <button type="button" className="link-button" onClick={() => void forget()}>저장한 목록 지우기</button>
          </p>
        </>
      )}
    </section>
  );
}

/** 학번·비밀번호로 한 번 조회 → 미리보기 → 학생이 확인하면 저장. 비밀번호는 조회 요청이 끝나면 화면에서도 지운다. */
function EclassImport({ studentId, onSaved, onCancel }: { studentId: string; onSaved(): void; onCancel?: () => void }) {
  const { api } = useSession();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [preview, setPreview] = useState<(EclassView & { token: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  }
  const look = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      try {
        setPreview(await api.request("/eclass/preview", { method: "POST", body: { username, password }, timeoutMs: 95_000 }));
      } finally {
        setPassword("");
      }
    }, "e-Class 조회에 실패했습니다.");
  };
  const save = () => run(async () => {
    await api.request("/eclass/apply", { method: "POST", body: { studentId, token: preview!.token } });
    onSaved();
  }, "저장하지 못했습니다.");
  const discard = () => run(async () => {
    await api.request(`/eclass/preview/${encodeURIComponent(preview!.token)}`, { method: "DELETE" });
    setPreview(null);
  }, "취소하지 못했습니다.");

  if (preview) {
    return (
      <div className="confirm-box eclass-preview" data-testid="eclass-preview">
        <h3>e-Class 조회 미리보기 · 아직 저장하지 않았습니다</h3>
        <EclassLists view={preview} />
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void save()}>확인 후 저장</button>{" "}
        <button type="button" disabled={busy} onClick={() => void discard()}>저장하지 않기</button>
      </div>
    );
  }
  return (
    <form className="upload-form eclass-form" aria-label="e-Class 조회" onSubmit={look}>
      <p>수강 중인 과목의 강의 영상, 과제, 퀴즈, 온라인 출결을 e-Class에서 읽어 옵니다. 종합정보시스템과 같은 학번·비밀번호를 쓰며, 비밀번호는 이번 조회에만 쓰고 저장하지 않습니다.</p>
      <label>e-Class 학번<input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" maxLength={40} required disabled={busy} /></label>
      <label>e-Class 비밀번호<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" maxLength={128} required disabled={busy} /></label>
      <button type="submit" className="primary" disabled={busy}>{busy ? "조회 중… 최대 1분 30초" : "e-Class 조회"}</button>
      {onCancel && <button type="button" disabled={busy} onClick={onCancel}>닫기</button>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function EclassLists({ view }: { view: EclassView }) {
  const [picked, setPicked] = useState<Kind | null>(null);
  const items = view.items.filter((item) => picked === null || item.kind === picked);
  const of = (...states: ItemState[]) => items.filter((item) => states.includes(item.state));
  const left = (kind: Kind) => view.items.filter((item) => item.kind === kind && item.state === "week").length;
  const broken = view.courses.filter((course) => course.missing.length > 0);
  const past = of("missed", "unchecked").reverse();
  const extra: [string, EclassItem[]][] = [["다음 주 이후 마감", of("later")], ["기한이 적혀 있지 않은 것", of("undated")], ["마감이 지난 것", past], ["끝낸 것", of("done")]];
  return (
    <div className="eclass-lists">
      {broken.length > 0 && (
        <div className="notice" role="status">
          <p>일부 화면을 읽지 못했습니다. 아래 항목은 없는 것이 아니라 확인하지 못한 것입니다.</p>
          <ul>{broken.map((course) => <li key={course.courseId}>{course.title}: {course.missing.map((part) => PARTS[part] ?? part).join(", ")}</li>)}</ul>
        </div>
      )}
      <div className="year-filter" role="group" aria-label="할 일 종류">
        <button type="button" aria-pressed={picked === null} onClick={() => setPicked(null)}>전체 {left("video") + left("assignment") + left("quiz")}</button>
        {(Object.keys(KINDS) as Kind[]).map((kind) => (
          <button key={kind} type="button" aria-pressed={picked === kind} onClick={() => setPicked(kind)}>{KINDS[kind]} {left(kind)}</button>
        ))}
      </div>
      <h3>이번 주까지 할 일</h3>
      {of("week").length > 0 ? <ItemList items={of("week")} asOf={view.asOf} testId="eclass-week" />
        : <p className="empty-box" data-testid="eclass-week-empty">{broken.length > 0 ? "읽은 범위에는 이번 주까지 할 일이 없습니다." : "이번 주까지 할 일이 없습니다."}</p>}
      {extra.filter(([, list]) => list.length > 0).map(([title, list]) => (
        <details key={title}><summary>{title} <b>{list.length}</b></summary><ItemList items={list} asOf={view.asOf} /></details>
      ))}
      <h3>과목별 수업 주차와 온라인 출결</h3>
      {view.courses.length === 0 ? <p className="empty-box">e-Class에 수강 중인 정규 과목이 없습니다.</p> : (
        <ul className="eclass-courses">
          {view.courses.map((course) => <CourseRow key={course.courseId} course={course} asOf={view.asOf} />)}
        </ul>
      )}
      <p className="hint">
        온라인 출결은 강의 영상 기준입니다. 대면 수업의 요일·시간과 전자출결은 아직 불러오지 않으니 종합정보시스템에서 확인하세요.
        {view.communityCourses > 0 && ` 비교과 강좌 ${view.communityCourses}개는 넣지 않았습니다.`}
        {view.skippedCourses > 0 && ` 과목이 많아 ${view.skippedCourses}개는 조회하지 못했습니다.`}
      </p>
    </div>
  );
}

function ItemList({ items, asOf, testId }: { items: EclassItem[]; asOf: string; testId?: string }) {
  return (
    <ul className="eclass-items" data-testid={testId}>
      {items.map((item) => {
        const url = safeSourceUrl(item.url);
        const due = item.dueAt && !item.done ? remaining(item.dueAt, asOf) : null;
        return (
          <li key={item.url} data-kind={item.kind} data-urgent={due === "오늘 마감" || due === "내일 마감" || undefined}>
            <span className="kind">{KINDS[item.kind]}</span>
            <div>
              {url ? <a href={url} target="_blank" rel="noopener noreferrer">{item.title}</a> : <b>{item.title}</b>}
              <small>{item.courseTitle}{item.label && ` · ${item.label}`}</small>
              {item.opensAt && Date.parse(item.opensAt) > Date.parse(asOf) && <small>{clock(item.opensAt)}부터 열림</small>}
            </div>
            <div className="when">
              {due && <strong>{due}</strong>}
              <small>{item.dueAt ? `${clock(item.dueAt)}까지` : item.dueText ?? "기한 없음"}</small>
              <small>{statusOf(item)}</small>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function CourseRow({ course, asOf }: { course: EclassCourse; asOf: string }) {
  const marks = course.attendance.map(({ week, attended, endsAt }) => {
    const open = attended === false && (endsAt === null || Date.parse(endsAt) >= Date.parse(asOf));
    return { week, mark: attended === null ? "미확인" : attended ? "출석" : open ? "아직" : "결석" };
  });
  return (
    <li>
      <div>
        <b>{course.title}</b>
        <small>{course.week ? `이번 주 수업: ${course.week.label} (${day(`${course.week.start}T00:00:00+09:00`)} – ${day(`${course.week.end}T00:00:00+09:00`)})` : "이번 주에 해당하는 수업 주차가 없습니다"}</small>
      </div>
      {marks.length > 0 ? (
        <ol aria-label={`${course.title} 온라인 출결`}>
          {marks.map(({ week, mark }) => <li key={week} data-mark={mark}><span>{week}주</span>{mark}</li>)}
        </ol>
      ) : <small>{course.missing.includes("attendance") ? "온라인 출결을 확인하지 못했습니다" : "온라인 출결 기록 없음"}</small>}
    </li>
  );
}
