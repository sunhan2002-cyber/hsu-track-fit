import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { SaveDock } from "../components/SaveDock";
import { UnsavedGuard } from "../components/UnsavedGuard";
import { skillLabels } from "../features/recommendations/model";
import { useReloadPlan } from "../plan/PlanProvider";
import { courseCategories, recognitionLabel, safeSourceUrl } from "../roadmap/labels";
import { useConfirmScope, useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useGuardedSave } from "../session/useGuardedSave";
import { SchoolRecordsImport } from "./SchoolRecordsImport";
import { CsvImport } from "./CsvImport";
import { createHistoryApi, type History, type HistoryChange } from "./historyApi";
import {
  entryState,
  fromHistory,
  historyChanges,
  putEntry,
  rebaseHistory,
  removeEntry,
  resetEntry,
  toChange,
  type Entry,
  type HistoryDraft,
} from "./historyDraft";
import { ActivityEntryForm, CourseEntryForm } from "./HistoryForms";
import {
  activityForm,
  activityKey,
  activityTypes,
  courseDiff,
  courseForm,
  courseKey,
  historyStatuses,
  interestsProblem,
  parseInterests,
  skillLevels,
  type ActivityValue,
  type CourseValue,
} from "./records";

/**
 * 내 이력 (W2-GH-01): 직접 입력과 CSV 가져오기를 같은 편집본에 모으고, 학생이 확인한 뒤 한 번에 저장한다.
 * 서버에 이력 기능이 없으면(재겸 W2-JG-02 병합 전) 저장하는 척하지 않고 그 사실을 알린다.
 */
export function HistoryWorkspace({ student }: { student: Student }) {
  const { api } = useSession();
  const historyApi = useMemo(() => createHistoryApi(api, student.studentId), [api, student.studentId]);
  const data = useSessionResource((signal) => historyApi.get(signal));
  if (data.status === "idle" || data.status === "loading") return <p role="status">이력을 불러오는 중…</p>;
  if (data.status === "error") return <ErrorNotice title="이력을 불러오지 못했습니다" error={data.error} onRetry={data.reload} />;
  const empty: History = { studentId: student.studentId, version: 0, goal: null, interests: [], courses: [], activities: [] };
  return (
    <HistoryEditor
      student={student}
      initial={data.value ?? empty}
      supported={data.value !== null}
      load={async (signal) => (await historyApi.get(signal)) ?? empty}
      send={historyApi.save}
    />
  );
}

type EditorProps = {
  student: Student;
  initial: History;
  /** 서버가 이력 저장을 지원하는지. */
  supported: boolean;
  load(signal: AbortSignal): Promise<History>;
  send(change: HistoryChange, signal: AbortSignal): Promise<History>;
};

function HistoryEditor({ student, initial, supported, load, send }: EditorProps) {
  const { api } = useSession();
  // 추천에서 고른 진로 후보와 진로 검사의 관심 분야는 칸에 채워 두기만 한다. 저장은 학생이 확인한 뒤에 한다.
  const given = useLocation().state as { goal?: string; interests?: string[] } | null;
  const navigate = useNavigate();
  const [candidate] = useState(() => ({
    ...(given?.goal !== undefined && { goal: given.goal }),
    ...(given?.interests && { interests: [...new Set([...initial.interests, ...given.interests])] }),
  }));
  const goalInput = useRef<HTMLInputElement>(null);
  const interestInput = useRef<HTMLInputElement>(null);
  const reloadPlan = useReloadPlan();
  useEffect(() => {
    if (!candidate.goal && !candidate.interests) return;
    // 새로고침해도 다시 채워지지 않게, 받은 후보는 주소 상태에서 지운다. 채워 둔 칸은 바로 보이게 초점을 옮긴다.
    void navigate(".", { replace: true, state: null });
    (candidate.interests ? interestInput : goalInput).current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => ({ ...fromHistory(initial), ...candidate }));
  const [interestText, setInterestText] = useState(() => draft.interests.join(", "));
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const guard = useGuardedSave<History>(student.studentId, load);
  const confirmScope = useConfirmScope();
  const { saving, conflict } = guard;
  const changed = historyChanges(draft, saved);
  const locked = saving || conflict !== null;
  const interestProblem = interestsProblem(draft.interests);
  const count = { courses: saved.courses.length, activities: saved.activities.length };
  useHeadline(
    count.courses && count.activities
      ? `과목 ${count.courses}개와 활동 ${count.activities}개가 저장돼 있어요`
      : count.courses || count.activities
        ? `${count.courses ? `과목 ${count.courses}개가` : `활동 ${count.activities}개가`} 저장돼 있어요`
        : "들은 과목부터 불러올까요?",
  );

  const edit = (change: (d: HistoryDraft) => HistoryDraft) => {
    guard.clearError();
    setNotice(null);
    setDraft(change);
  };
  const replace = (history: History, next: HistoryDraft, message: string) => {
    setSaved(history);
    setDraft(next);
    setInterestText(next.interests.join(", "));
    setConfirming(false);
    setNotice(message);
  };
  const save = () => {
    if (!changed.dirty) return;
    void guard.save(
      async (signal) => {
        await confirmScope(signal); // 같은 학생이어도 새로 시작한 세션이면 이전 화면의 입력을 저장하지 않는다
        return send(toChange(draft), signal);
      },
      (next) => {
        replace(next, fromHistory(next), `이력을 저장했습니다(저장본 ${next.version}).`);
        reloadPlan();
      },
      () => setConfirming(false),
    );
  };
  const applyOnLatest = (latest: History) => {
    const { draft: next, dropped, skipped } = rebaseHistory(draft, saved, latest);
    guard.clearConflict();
    replace(
      latest,
      next,
      `서버 저장본 ${latest.version} 위에 내 변경을 다시 올렸습니다. 확인한 뒤 저장하세요.` +
        (dropped > 0 ? ` 서버에서 이미 지워진 이력 ${dropped}개의 수정·삭제는 뺐습니다.` : "") +
        (skipped > 0 ? ` 서버에 이미 있는 이력 ${skipped}개는 다시 넣지 않았습니다.` : ""),
    );
  };

  const courses = draft.courses.filter((entry) => !entry.removed);
  const courseProblem = (value: CourseValue, exceptKey?: string) => {
    const same = courses.find((entry) => entry.key !== exceptKey && courseKey(entry.value) === courseKey(value));
    return same ? `이미 있는 이력입니다: ${courseText(same.value)}. 아래 표에서 고치세요.` : null;
  };
  const activityProblem = (value: ActivityValue, exceptKey?: string) =>
    draft.activities.some((entry) => !entry.removed && entry.key !== exceptKey && activityKey(entry.value) === activityKey(value))
      ? "같은 종류·이름·학기의 활동이 이미 있습니다."
      : null;
  /** CSV에서 고른 행. 같은 과목·학기가 이미 있으면 그 이력을 고치고, 없으면 새로 넣는다. */
  const importCourses = (values: CourseValue[]) => {
    edit((d) => ({
      ...d,
      courses: values.reduce((entries, value) => {
        const same = entries.find((entry) => !entry.removed && courseKey(entry.value) === courseKey(value));
        return putEntry(entries, value, same?.key);
      }, d.courses),
    }));
    setNotice(`파일에서 고른 ${values.length}행을 편집본에 넣었습니다. 아직 저장하지 않았으니 '내 계획'에서 저장하기를 누르세요.`);
  };

  return (
    <div className="history-editor" data-testid="history" data-version={saved.version}>
      {!supported && (
        <p className="notice" data-testid="history-unsupported">
          이 서버에는 이력을 저장하는 기능이 아직 없습니다. 입력과 CSV 미리보기는 해 볼 수 있지만 저장되지 않으며, 이력 없이도 추천과 로드맵은 바로 시작할 수
          있습니다.
        </p>
      )}
      <UnsavedGuard dirty={changed.dirty} />

      <SchoolRecordsImport
        key={`school-${student.studentId}`}
        studentId={student.studentId}
        version={saved.version}
        disabled={locked || changed.dirty}
        onSaved={() => {
          reloadPlan();
          void load(new AbortController().signal).then((next) => replace(next, fromHistory(next), "학교 성적·비교과를 저장했습니다."));
        }}
      />

      <section aria-labelledby="goal-heading">
        <h2 id="goal-heading">관심·목표 (선택)</h2>
        <div className="add-item">
          <label>
            목표 직무
            <input ref={goalInput} value={draft.goal} onChange={(e) => edit((d) => ({ ...d, goal: e.target.value }))} disabled={locked} maxLength={200} aria-describedby="goal-hint" />
          </label>
          <label>
            관심 분야 (쉼표로 구분)
            <input
              ref={interestInput}
              value={interestText}
              onChange={(e) => {
                setInterestText(e.target.value);
                edit((d) => ({ ...d, interests: parseInterests(e.target.value) }));
              }}
              disabled={locked}
              maxLength={300}
              aria-invalid={interestProblem !== null}
              aria-describedby={interestProblem ? "interest-problem" : undefined}
            />
          </label>
          {interestProblem && (
            <p id="interest-problem" className="field-error">
              {interestProblem}
            </p>
          )}
          <p id="goal-hint" className="hint">
            비워 두면 {student.goal ? `가상 학생의 기본 목표(${student.goal})로` : "목표 미정으로"} 시작합니다.
          </p>
        </div>
      </section>

      <CsvImport key={student.studentId} client={api} studentId={student.studentId} existing={courses.map((entry) => entry.value)} disabled={locked} syntheticOnly={student.isSynthetic} onApply={importCourses} />

      <section aria-labelledby="courses-heading">
        <h2 id="courses-heading">수강·이수 과목</h2>
        {draft.courses.length === 0 ? (
          <p>적은 과목이 없습니다.</p>
        ) : (
          <table className="row-table" data-testid="history-courses">
            <thead>
              <tr>
                <th scope="col">과목</th>
                <th scope="col">학기</th>
                <th scope="col">학점</th>
                <th scope="col">이수구분·트랙</th>
                <th scope="col">상태</th>
                <th scope="col">인정 (서버)</th>
                <th scope="col">편집</th>
              </tr>
            </thead>
            <tbody>
              {[...draft.courses]
                .sort((a, b) => a.value.term.localeCompare(b.value.term))
                .map((entry) => (
                  <EntryRow
                    key={entry.key}
                    entry={entry}
                    name={`${entry.value.title} ${entry.value.term}`}
                    columns={7}
                    locked={locked}
                    onRemove={() => edit((d) => ({ ...d, courses: removeEntry(d.courses, entry.key) }))}
                    onReset={() => edit((d) => ({ ...d, courses: resetEntry(d.courses, entry.key) }))}
                    form={(label, close) => (
                      <CourseEntryForm
                        label={label}
                        submitText="편집본에 반영"
                        initial={courseForm(entry.value)}
                        disabled={locked}
                        problem={(value) => courseProblem(value, entry.key)}
                        onSubmit={(value) => {
                          edit((d) => ({ ...d, courses: putEntry(d.courses, value, entry.key) }));
                          close();
                        }}
                        onClose={close}
                      />
                    )}
                    cells={(tags) => (
                      <>
                        <td className="row-name">
                          {entry.value.title} ({entry.value.courseCode}){tags}
                        </td>
                        <td>{entry.value.term}</td>
                        <td>{entry.value.credits}학점</td>
                        <td>{categoryText(entry.value)}</td>
                        <td>{historyStatuses[entry.value.status] ?? entry.value.status}</td>
                        <td>{recognitionLabel(entry.recognitionStatus)}</td>
                      </>
                    )}
                  />
                ))}
            </tbody>
          </table>
        )}
        <CourseEntryForm
          label="과목 이력 추가"
          submitText="과목 이력에 추가"
          disabled={locked}
          problem={(value) => courseProblem(value)}
          onSubmit={(value) => edit((d) => ({ ...d, courses: putEntry(d.courses, value) }))}
        />
      </section>

      <section aria-labelledby="history-activities-heading">
        <h2 id="history-activities-heading">활동·자격증·포트폴리오 (선택)</h2>
        {draft.activities.length === 0 ? (
          <p>적은 활동이 없습니다. 비워 두어도 시작할 수 있습니다.</p>
        ) : (
          <table className="row-table" data-testid="history-activities">
            <thead>
              <tr>
                <th scope="col">이름</th>
                <th scope="col">종류</th>
                <th scope="col">학기</th>
                <th scope="col">링크·요약</th>
                <th scope="col">추천에 쓸 역량</th>
                <th scope="col">편집</th>
              </tr>
            </thead>
            <tbody>
              {draft.activities.map((entry) => (
                <EntryRow
                  key={entry.key}
                  entry={entry}
                  name={entry.value.title}
                  columns={6}
                  locked={locked}
                  onRemove={() => edit((d) => ({ ...d, activities: removeEntry(d.activities, entry.key) }))}
                  onReset={() => edit((d) => ({ ...d, activities: resetEntry(d.activities, entry.key) }))}
                  form={(label, close) => (
                    <ActivityEntryForm
                      label={label}
                      submitText="편집본에 반영"
                      initial={activityForm(entry.value)}
                      disabled={locked}
                      problem={(value) => activityProblem(value, entry.key)}
                      onSubmit={(value) => {
                        edit((d) => ({ ...d, activities: putEntry(d.activities, value, entry.key) }));
                        close();
                      }}
                      onClose={close}
                    />
                  )}
                  cells={(tags) => <ActivityCells value={entry.value} tags={tags} />}
                />
              ))}
            </tbody>
          </table>
        )}
        <ActivityEntryForm
          label="활동 이력 추가"
          submitText="활동 이력에 추가"
          disabled={locked}
          problem={(value) => activityProblem(value)}
          onSubmit={(value) => edit((d) => ({ ...d, activities: putEntry(d.activities, value) }))}
        />
        <p className="hint">역량은 직접 고른 것만 반영합니다. 활동 이름은 관련 주제를 찾는 데 쓰고, AI 진로 추천을 누르면 이름과 요약을 AI에 보냅니다.</p>
      </section>

      <p>
        <Link to={paths.recommendations}>{supported ? "저장한 이력으로 추천 보기" : "이력 없이 추천 보기"}</Link>
        {changed.dirty && " — 저장하지 않은 변경은 추천에 쓰이지 않습니다."}
      </p>

      <SaveDock>
        {notice && (
          <p className="save-notice" role="status">
            {notice}
          </p>
        )}
        {conflict && (
          <div className="error-notice" role="alert" data-testid="history-conflict">
            <p className="error-title">다른 곳에서 이력이 먼저 수정됐습니다</p>
            <p>
              내 편집 기준 저장본 {draft.baseVersion}, 서버 저장본 {conflict.currentVersion ?? "확인 중"}. 내 변경은 저장되지 않았고 화면에 그대로 남아 있습니다.
            </p>
            {conflict.latest && (
              <>
                <p>
                  서버 최신본: 과목 {conflict.latest.courses.length}개, 활동 {conflict.latest.activities.length}개, 목표 {conflict.latest.goal ?? "미정"}
                </p>
                <button type="button" onClick={() => applyOnLatest(conflict.latest!)}>
                  서버 최신본에 내 변경 다시 적용
                </button>{" "}
                <button
                  type="button"
                  onClick={() => {
                    const latest = conflict.latest!;
                    guard.clearConflict();
                    replace(latest, fromHistory(latest), `내 변경을 버리고 서버 최신본(저장본 ${latest.version})을 불러왔습니다.`);
                  }}
                >
                  내 변경 버리고 최신본 보기
                </button>
              </>
            )}
            {conflict.latest === null && conflict.error === null && <p role="status">서버 최신본을 불러오는 중…</p>}
            {conflict.error !== null && <ErrorNotice title="서버 최신본을 불러오지 못했습니다" error={conflict.error} onRetry={guard.retryLatest} />}
          </div>
        )}

        <section className="save-area" aria-label="이력 저장">
          {!changed.dirty && !conflict && (
            <p>
              <span>저장할 변경이 없습니다.</span>{" "}
              {supported && (
                <button type="button" className="primary" disabled>
                  저장하기
                </button>
              )}
            </p>
          )}
          {changed.dirty && !supported && <p>적은 내용은 이 화면에만 있습니다. 이 서버에서는 저장할 수 없어 화면을 벗어나면 사라집니다.</p>}
          {changed.dirty && supported && !confirming && !conflict && (
            <p>
              <span>저장하지 않은 변경이 있습니다.</span>{" "}
              <button type="button" onClick={() => replace(saved, fromHistory(saved), "편집을 취소하고 저장된 이력으로 되돌렸습니다.")} disabled={locked}>
                편집 취소
              </button>{" "}
              <button type="button" className="primary" onClick={() => setConfirming(true)} disabled={locked || interestProblem !== null}>
                저장하기
              </button>
            </p>
          )}
          {changed.dirty && supported && confirming && !conflict && (
            <div className="confirm-box" data-testid="confirm-history">
              <p>아래 변경을 저장할까요? (기준 저장본 {draft.baseVersion})</p>
              <ul>
                {changed.goal && (
                  <li>
                    목표: {saved.goal ?? "적지 않음"} → {draft.goal.trim() || "적지 않음"}
                  </li>
                )}
                {changed.interests && (
                  <li>
                    관심 분야: {saved.interests.join(", ") || "없음"} → {draft.interests.join(", ") || "없음"}
                  </li>
                )}
                {changed.courses.added.map((entry) => (
                  <li key={entry.key}>과목 추가: {courseText(entry.value)}</li>
                ))}
                {changed.courses.edited.map((entry) => (
                  <li key={entry.key}>
                    과목 수정: {entry.saved!.title} — {courseDiff(entry.saved!, entry.value).join(", ")}
                  </li>
                ))}
                {changed.courses.removed.map((entry) => (
                  <li key={entry.key}>과목 삭제: {courseText(entry.value)}</li>
                ))}
                {changed.activities.added.map((entry) => (
                  <li key={entry.key}>활동 추가: {activityText(entry.value)}</li>
                ))}
                {changed.activities.edited.map((entry) => (
                  <li key={entry.key}>
                    활동 수정: {activityText(entry.saved!)} → {activityText(entry.value)}
                  </li>
                ))}
                {changed.activities.removed.map((entry) => (
                  <li key={entry.key}>활동 삭제: {activityText(entry.value)}</li>
                ))}
              </ul>
              <button type="button" className="primary" onClick={save} disabled={saving || interestProblem !== null}>
                {saving ? "저장하는 중…" : "확인하고 저장"}
              </button>{" "}
              <button type="button" onClick={() => setConfirming(false)} disabled={saving}>
                계속 편집
              </button>
            </div>
          )}
          {guard.error !== null && <ErrorNotice title="이력을 저장하지 못했습니다. 적은 내용은 그대로 있습니다" error={guard.error} />}
          {guard.unsure && <p className="hint">저장됐는지 확인하지 못했습니다. 다시 저장하면 서버가 저장본 번호로 확인합니다.</p>}
        </section>
      </SaveDock>
    </div>
  );
}

const categoryText = ({ category, trackSlot }: CourseValue) =>
  `${category ? (courseCategories[category] ?? category) : "미확인"}${trackSlot ? ` · ${trackSlot}트랙` : ""}`;
const courseText = (course: CourseValue) =>
  `${course.term} · ${course.title} (${course.courseCode}) · ${course.credits}학점 · ${categoryText(course)} · ${historyStatuses[course.status] ?? course.status}`;
const activityText = (activity: ActivityValue) =>
  [
    activityTypes[activity.type] ?? activity.type,
    activity.title,
    activity.term,
    activity.url,
    activity.summary,
    activity.skill && `${skillLabels[activity.skill]}(${skillLevels[activity.level ?? "demonstrated"]})`,
  ]
    .filter(Boolean)
    .join(" · ");

function ActivityCells({ value, tags }: { value: ActivityValue; tags: ReactNode }) {
  const url = safeSourceUrl(value.url);
  return (
    <>
      <td className="row-name">
        {value.title}
        {tags}
      </td>
      <td>{activityTypes[value.type] ?? value.type}</td>
      <td data-label="학기">{value.term ?? "적지 않음"}</td>
      <td data-label={url || value.summary ? undefined : "링크·요약"}>
        {url && (
          <a href={url} target="_blank" rel="noreferrer">
            링크 열기
          </a>
        )}
        {url && value.summary && " · "}
        {value.summary}
        {!url && !value.summary && "없음"}
      </td>
      <td data-label="추천에 쓸 역량">
        {value.skill ? `${skillLabels[value.skill]} · ${skillLevels[value.level ?? "demonstrated"]}` : "쓰지 않음"}
      </td>
    </>
  );
}

type EntryRowProps<Value> = {
  entry: Entry<Value>;
  name: string;
  columns: number;
  locked: boolean;
  cells(tags: ReactNode): ReactNode;
  form(label: string, close: () => void): ReactNode;
  onRemove(): void;
  onReset(): void;
};

/** 이력 한 줄과, 열면 그 아래에 나오는 수정 양식. */
function EntryRow<Value>({ entry, name, columns, locked, cells, form, onRemove, onReset }: EntryRowProps<Value>) {
  const [editing, setEditing] = useState(false);
  const state = entryState(entry);
  const tag = { new: "새 이력 · 저장 전", edited: "수정 · 저장 전", removed: "삭제 예정", saved: null }[state];
  return (
    <>
      <tr data-state={state}>
        {cells(tag && <> <span className="tag">{tag}</span></>)}
        <td className="row-edit">
          <div className="row-actions">
            {state !== "removed" && !editing && (
              <button type="button" onClick={() => setEditing(true)} disabled={locked} aria-label={`${name} 수정`}>
                수정
              </button>
            )}
            {(state === "removed" || state === "edited") && (
              <button type="button" onClick={onReset} disabled={locked} aria-label={`${name} ${state === "removed" ? "삭제" : "수정"} 취소`}>
                {state === "removed" ? "삭제 취소" : "수정 취소"}
              </button>
            )}
            {state !== "removed" && (
              <button type="button" onClick={onRemove} disabled={locked} aria-label={`${name} 삭제`}>
                삭제
              </button>
            )}
          </div>
        </td>
      </tr>
      {editing && state !== "removed" && (
        <tr>
          <td colSpan={columns}>{form(`${name} 수정`, () => setEditing(false))}</td>
        </tr>
      )}
    </>
  );
}
