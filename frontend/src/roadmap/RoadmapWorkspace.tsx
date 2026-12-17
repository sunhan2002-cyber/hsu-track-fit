import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { isAbortError, isApiError } from "../api/client";
import { ErrorNotice } from "../components/ErrorNotice";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { CheckSection } from "./CheckSection";
import {
  addItem,
  changes,
  fromRoadmap,
  isDirty,
  rebase,
  removeItem,
  restoreItem,
  termSuggestions,
  toPayload,
  type Draft,
  type DraftItem,
} from "./draft";
import { credits, itemStatusLabel, recognitionLabel, SourceBadge } from "./labels";
import type { Catalog, Roadmap } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

/**
 * 로드맵 편집 컨테이너 (W1R2-GH-03 / W1-FIX-GH-02).
 * - 과목·학기 추가와 삭제는 편집본에만 반영하고, 학생이 변경 내용을 확인한 뒤 저장한다.
 * - 저장은 전체 items + expectedVersion. 409면 서버 최신본을 보여 주고 학생이 다시 적용하게 한다(자동 덮어쓰기 없음).
 * - 저장·불러오기에 실패해도 편집본은 그대로 둔다.
 */
export function RoadmapWorkspace({ student }: { student: Student }) {
  const roadmapApi = useRoadmapApi();
  const data = useSessionResource(async (signal) => {
    const [catalog, roadmaps] = await Promise.all([roadmapApi.catalog(signal), roadmapApi.list(signal)]);
    return { catalog, roadmaps };
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (data.status === "idle" || data.status === "loading") return <p role="status">로드맵을 불러오는 중…</p>;
  if (data.status === "error") {
    return <ErrorNotice title="로드맵을 불러오지 못했습니다" error={data.error} onRetry={data.reload} />;
  }
  const { catalog, roadmaps } = data.value;
  if (roadmaps.length === 0) return <NoRoadmap onCreated={data.reload} />;
  const selected = roadmaps.find((r) => r.roadmapId === selectedId) ?? roadmaps[0];

  return (
    <>
      {roadmaps.length > 1 && (
        <label className="roadmap-select">
          로드맵 선택
          <select value={selected.roadmapId} onChange={(e) => setSelectedId(e.target.value)}>
            {roadmaps.map((r) => (
              <option key={r.roadmapId} value={r.roadmapId}>
                {r.roadmapId} · version {r.version}
              </option>
            ))}
          </select>
        </label>
      )}
      <RoadmapEditor key={selected.roadmapId} initial={selected} catalog={catalog} student={student} />
    </>
  );
}

function NoRoadmap({ onCreated }: { onCreated(): void }) {
  const roadmapApi = useRoadmapApi();
  const { epoch, isCurrentEpoch } = useSession();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const create = async () => {
    if (creating) return;
    setCreating(true);
    setError(null);
    const started = epoch;
    try {
      await roadmapApi.create([]);
      if (isCurrentEpoch(started)) onCreated();
    } catch (e) {
      if (!isAbortError(e) && isCurrentEpoch(started)) setError(e);
    } finally {
      setCreating(false);
    }
  };
  return (
    <div className="notice">
      <p>이 학생의 로드맵이 아직 없습니다.</p>
      <button type="button" onClick={create} disabled={creating}>
        {creating ? "만드는 중…" : "빈 로드맵 만들기"}
      </button>
      {error !== null && <ErrorNotice title="로드맵을 만들지 못했습니다" error={error} />}
    </div>
  );
}

type Conflict = { currentVersion: number | null; latest: Roadmap | null; error: unknown };

function conflictVersion(error: unknown): number | null {
  if (!isApiError(error, "VERSION_CONFLICT")) return null;
  const details = error.details as { currentVersion?: unknown } | null;
  return typeof details?.currentVersion === "number" ? details.currentVersion : null;
}

function RoadmapEditor({ initial, catalog, student }: { initial: Roadmap; catalog: Catalog; student: Student }) {
  const roadmapApi = useRoadmapApi();
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState<Draft>(() => fromRoadmap(initial));
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const dirty = isDirty(draft);
  const { added, removed } = changes(draft);
  const locked = saving || conflict !== null;
  const courseById = useMemo(() => new Map(catalog.courses.map((c) => [c.courseId, c])), [catalog]);
  const courseName = (courseId: string) => {
    const course = courseById.get(courseId);
    return course ? `${course.title} (${courseId})` : `${courseId} (목록에 없는 과목)`;
  };

  // 저장하지 않은 편집이 있으면 창을 닫기 전에 브라우저가 묻게 한다.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const loadLatest = async (currentVersion: number | null) => {
    const started = epoch;
    const controller = new AbortController();
    controllerRef.current = controller;
    setConflict({ currentVersion, latest: null, error: null });
    try {
      const latest = await roadmapApi.get(draft.roadmapId, controller.signal);
      if (isCurrentEpoch(started)) setConflict({ currentVersion: latest.version, latest, error: null });
    } catch (error) {
      if (!isAbortError(error) && isCurrentEpoch(started)) setConflict({ currentVersion, latest: null, error });
    }
  };

  const save = async () => {
    if (savingRef.current || !dirty || conflict) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setNotice(null);
    const started = epoch;
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const next = await roadmapApi.update(draft.roadmapId, draft.baseVersion, toPayload(draft), controller.signal);
      if (!isCurrentEpoch(started)) return;
      if (next.studentId !== student.studentId) {
        verifyWithServer();
        return;
      }
      setSaved(next);
      setDraft(fromRoadmap(next));
      setConfirming(false);
      setNotice(`저장했습니다(version ${next.version}). 점검 결과를 새 version 기준으로 다시 불러옵니다.`);
    } catch (error) {
      if (isAbortError(error) || !isCurrentEpoch(started)) return;
      setConfirming(false);
      if (isApiError(error, "VERSION_CONFLICT")) void loadLatest(conflictVersion(error));
      else setSaveError(error);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const applyOnLatest = (latest: Roadmap) => {
    const result = rebase(draft, latest);
    const next = changes(result.draft);
    setSaved(latest);
    setDraft(result.draft);
    setConflict(null);
    setSaveError(null);
    setNotice(
      `서버 version ${latest.version} 위에 내 변경(추가 ${next.added.length}개, 삭제 ${next.removed.length}개)을 다시 올렸습니다. 확인한 뒤 저장하세요.` +
        (result.droppedRemovals > 0 ? ` 서버에서 이미 지워진 항목 ${result.droppedRemovals}개는 삭제 목록에서 뺐습니다.` : "") +
        (result.skippedAdds > 0 ? ` 서버에 이미 있는 과목·학기 ${result.skippedAdds}개는 다시 추가하지 않았습니다.` : ""),
    );
  };

  const discardForLatest = (latest: Roadmap) => {
    setSaved(latest);
    setDraft(fromRoadmap(latest));
    setConflict(null);
    setSaveError(null);
    setNotice(`내 변경을 버리고 서버 최신본(version ${latest.version})을 불러왔습니다.`);
  };

  /** 학생이 편집하면 이전 저장 오류는 지운다. 편집본은 그대로 둔다. */
  const edit = (change: (d: Draft) => Draft) => {
    setSaveError(null);
    setDraft(change);
  };

  const displayItems = [...draft.items].sort((a, b) => a.term.localeCompare(b.term));

  return (
    <div className="roadmap-editor">
      <p className="subtle" data-testid="roadmap-meta" data-version={saved.version}>
        로드맵 <code>{saved.roadmapId}</code> · 저장된 version {saved.version}
        {saved.sourceRoadmapId && <> · 원본 {saved.sourceRoadmapId}</>}
      </p>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <section aria-labelledby="items-heading">
        <h2 id="items-heading">학기별 과목 계획</h2>
        {displayItems.length === 0 ? (
          <p>계획한 과목이 없습니다.</p>
        ) : (
          <table className="data-table roadmap-items" data-testid="roadmap-items">
            <thead>
              <tr>
                <th scope="col">학기</th>
                <th scope="col">과목</th>
                <th scope="col">학점</th>
                <th scope="col">상태</th>
                <th scope="col">인정 (서버)</th>
                <th scope="col">자료</th>
                <th scope="col">편집</th>
              </tr>
            </thead>
            <tbody>
              {displayItems.map((item) => (
                <ItemRow
                  key={item.key}
                  item={item}
                  name={courseName(item.courseId)}
                  credit={courseById.get(item.courseId)?.credits}
                  source={courseById.get(item.courseId)?.sourceStatus}
                  locked={locked}
                  onRemove={() => edit((d) => removeItem(d, item.key))}
                  onRestore={() => edit((d) => restoreItem(d, item.key))}
                />
              ))}
            </tbody>
          </table>
        )}
        <p className="hint">학점 합계와 필수과목 확인은 저장한 뒤 서버 점검 결과로 보여 줍니다.</p>
        <AddItemForm
          catalog={catalog}
          terms={termSuggestions(student.term as string | null | undefined)}
          disabled={locked}
          onAdd={(courseId, term) => edit((d) => addItem(d, courseId, term))}
        />
      </section>

      {conflict && (
        <div className="error-notice" role="alert" data-testid="version-conflict">
          <p className="error-title">다른 곳에서 이 로드맵이 먼저 수정됐습니다</p>
          <p>
            내 편집 기준 version {draft.baseVersion}, 서버 version {conflict.currentVersion ?? "확인 중"}. 내 변경은 저장되지 않았고 화면에
            그대로 남아 있습니다. 자동으로 덮어쓰지 않습니다.
          </p>
          {conflict.latest && (
            <>
              <p>서버 최신본 (version {conflict.latest.version}):</p>
              <ul data-testid="latest-items">
                {conflict.latest.items.length === 0 && <li>계획한 과목 없음</li>}
                {conflict.latest.items.map((item) => (
                  <li key={item.itemId}>
                    {item.term} · {courseName(item.courseId)}
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => applyOnLatest(conflict.latest!)}>
                서버 최신본에 내 변경 다시 적용
              </button>{" "}
              <button type="button" onClick={() => discardForLatest(conflict.latest!)}>
                내 변경 버리고 최신본 보기
              </button>
            </>
          )}
          {conflict.latest === null && conflict.error === null && <p role="status">서버 최신본을 불러오는 중…</p>}
          {conflict.error !== null && (
            <ErrorNotice
              title="서버 최신본을 불러오지 못했습니다"
              error={conflict.error}
              onRetry={() => void loadLatest(conflict.currentVersion)}
            />
          )}
        </div>
      )}

      <section className="save-area" aria-label="저장">
        {!dirty && !conflict && <p>저장할 변경이 없습니다.</p>}
        {dirty && !confirming && !conflict && (
          <p>
            저장하지 않은 변경: 추가 {added.length}개, 삭제 {removed.length}개{" "}
            <button type="button" onClick={() => setConfirming(true)} disabled={locked}>
              변경 확인
            </button>{" "}
            <button type="button" onClick={() => edit(() => fromRoadmap(saved))} disabled={locked}>
              편집 취소
            </button>
          </p>
        )}
        {dirty && confirming && !conflict && (
          <div className="confirm-box" data-testid="confirm-changes">
            <p>아래 변경을 저장할까요? (기준 version {draft.baseVersion})</p>
            <ul>
              {added.map((item) => (
                <li key={item.key}>
                  추가: {item.term} · {courseName(item.courseId)}
                </li>
              ))}
              {removed.map((item) => (
                <li key={item.key}>
                  삭제: {item.term} · {courseName(item.courseId)}
                </li>
              ))}
            </ul>
            <button type="button" onClick={save} disabled={saving}>
              {saving ? "저장하는 중…" : "확인하고 저장"}
            </button>{" "}
            <button type="button" onClick={() => setConfirming(false)} disabled={saving}>
              계속 편집
            </button>
          </div>
        )}
        {saveError !== null && (
          <ErrorNotice title="저장하지 못했습니다. 편집한 내용은 그대로 있습니다" error={saveError} />
        )}
        {saveError !== null && isApiError(saveError) && (saveError.kind === "network" || saveError.kind === "timeout") && (
          <p className="hint">
            저장됐는지 확인하지 못했습니다. 다시 저장하면 서버가 version으로 확인합니다(이미 저장됐다면 version 충돌로 알려 줍니다).
          </p>
        )}
      </section>

      <CheckSection roadmap={saved} catalog={catalog} dirty={dirty} />
    </div>
  );
}

type RowProps = {
  item: DraftItem;
  name: string;
  credit: number | undefined;
  source: string | undefined;
  locked: boolean;
  onRemove(): void;
  onRestore(): void;
};

function ItemRow({ item, name, credit, source, locked, onRemove, onRestore }: RowProps) {
  const state = item.removed ? "removed" : item.itemId ? "saved" : "new";
  return (
    <tr data-state={state} data-course-id={item.courseId}>
      <td data-label="학기">{item.term}</td>
      <td data-label="과목">
        {item.removed ? <del>{name}</del> : name}
        {state === "new" && <span className="tag">새 항목 · 저장 전</span>}
        {state === "removed" && <span className="tag">삭제 예정</span>}
      </td>
      <td data-label="학점">{credit === undefined ? "미확인" : credits(credit)}</td>
      <td data-label="상태">{itemStatusLabel(item.status)}</td>
      <td data-label="인정 (서버)">{recognitionLabel(item.recognitionStatus)}</td>
      <td data-label="자료">
        <SourceBadge status={source} />
      </td>
      <td>
        {item.removed ? (
          <button type="button" onClick={onRestore} disabled={locked} aria-label={`${name} ${item.term} 삭제 취소`}>
            삭제 취소
          </button>
        ) : (
          <button type="button" onClick={onRemove} disabled={locked} aria-label={`${name} ${item.term} 삭제`}>
            삭제
          </button>
        )}
      </td>
    </tr>
  );
}

function AddItemForm({
  catalog,
  terms,
  disabled,
  onAdd,
}: {
  catalog: Catalog;
  terms: string[];
  disabled: boolean;
  onAdd(courseId: string, term: string): void;
}) {
  const [courseId, setCourseId] = useState("");
  const [term, setTerm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!courseId) return setError("과목을 고르세요.");
    if (!term.trim()) return setError("학기를 입력하세요.");
    setError(null);
    onAdd(courseId, term);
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
      <label>
        학기
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          list="term-suggestions"
          placeholder="예: 2027-1"
          disabled={disabled}
          aria-describedby="term-hint"
        />
        <datalist id="term-suggestions">
          {terms.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </label>
      <button type="submit" disabled={disabled}>
        편집본에 추가
      </button>
      <p id="term-hint" className="hint">
        학기는 2027-1, 2027-2 형식입니다. 저장할 때 서버가 확인합니다.
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
