import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { SaveDock, type PendingChange } from "../components/SaveDock";
import { UnsavedGuard } from "../components/UnsavedGuard";
import { usePlan, useReloadPlan } from "../plan/PlanProvider";
import { useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useAction } from "../session/useAction";
import { useGuardedSave } from "../session/useGuardedSave";
import { customDetail } from "./categories";
import { CheckDetails } from "./CheckSection";
import { GraduationSection } from "./GraduationSection";
import {
  addActivity,
  addItem,
  applyFix,
  changes,
  editItem,
  findSame,
  fromRoadmap,
  isDirty,
  putCourse,
  rebase,
  removeItem,
  restoreItem,
  toActivities,
  toCheckItems,
  toPayload,
  toVersion,
  undoEdit,
  type Draft,
  type DraftItem,
  type ItemSlot,
} from "./draft";
import { activityKindLabel, activityName, brief, credits, formatKst } from "./labels";
import { CustomCourseForm } from "./CustomCourseForm";
import { PastTerms } from "./PastTerms";
import { AddActivityForm, AddAfterForm, AddItemForm } from "./PlanForms";
import { PlanPicker } from "./PlanPicker";
import { ActivityRow, AfterRow, CourseRow, OfferingText, TermCard, type Change } from "./PlanRows";
import { ProblemsSection, showProblems } from "./Problems";
import type { Catalog, Course, Roadmap } from "./roadmapApi";
import { lastOffered } from "./offering";
import { DragLayer, Grip, type Grabbed, type GrabPoint } from "./TermDrag";
import { isAfter, isTerm, planTermError, termCode, termName, termSuggestions } from "./terms";
import { usePlanCheck } from "./usePlanCheck";
import { useRoadmapApi } from "./useRoadmapApi";
import { VersionHistory } from "./VersionHistory";

/**
 * 로드맵 편집 컨테이너 (W1R2-GH-03 / W1-FIX-GH-02 / W2-GH-02).
 * - 추가·수정·삭제는 편집본에만 반영하고, 학생이 변경 내용을 확인한 뒤 저장한다. 끌어다 놓은 것도 같다.
 * - 새로 넣거나 고친 학기는 2027-1부터만 받는다. 개설 여부는 과목 자료로 볼 때마다 다시 판단한다.
 * - 계획 문제는 편집본으로 바로 점검하고, 고른 수정안은 편집본에만 옮긴다. 예전 저장본으로 되돌릴 때도 같다.
 * - 계획은 여러 안으로 둘 수 있다. 어느 안인지는 주소(?plan=)에 두고, 편집본을 다른 안으로 저장할 수도 있다.
 * - 저장은 전체 items + expectedVersion. 409면 서버 최신본을 보여 주고 학생이 다시 적용하게 한다(자동 덮어쓰기 없음).
 * - 저장·불러오기에 실패해도 편집본은 그대로 둔다.
 */
export function RoadmapWorkspace({ student }: { student: Student }) {
  const roadmapApi = useRoadmapApi();
  const data = useSessionResource(async (signal) => {
    const [catalog, roadmaps] = await Promise.all([roadmapApi.catalog(signal), roadmapApi.list(signal)]);
    return { catalog, roadmaps };
  });

  if (data.status === "idle" || data.status === "loading") return <p role="status">로드맵을 불러오는 중…</p>;
  if (data.status === "error") {
    return <ErrorNotice title="로드맵을 불러오지 못했습니다" error={data.error} onRetry={data.reload} />;
  }
  const { catalog, roadmaps } = data.value;
  if (roadmaps.length === 0) {
    return (
      <>
        <NoRoadmap student={student} onCreated={data.reload} />
        <GraduationSection student={student} roadmap={null} />
      </>
    );
  }
  return <Plans initial={roadmaps} loaded={catalog} student={student} />;
}

/** 계획안을 고르는 자리와 고른 안의 편집 화면. 목록은 바뀐 것만 갈아 끼워, 고치고 있는 편집본을 지우지 않는다. */
function Plans({ initial, loaded, student }: { initial: readonly Roadmap[]; loaded: Catalog; student: Student }) {
  const [plans, setPlans] = useState(initial);
  // 직접 적은 과목은 만들자마자 목록에 더한다. 모든 안이 함께 쓴다.
  const [courses, setCourses] = useState(loaded.courses);
  const catalog = useMemo<Catalog>(() => ({ ...loaded, courses }), [loaded, courses]);
  const [params, setParams] = useSearchParams();
  const selected = plans.find(({ roadmapId }) => roadmapId === params.get("plan")) ?? plans[0]!;
  return (
    <>
      <PlanPicker
        plans={plans}
        selected={selected}
        nameOf={(courseId) => courses.find((course) => course.courseId === courseId)?.title ?? courseId}
        onChange={(next, open) => {
          setPlans(next);
          if (open) setParams({ plan: open.roadmapId });
        }}
      />
      <RoadmapEditor
        key={selected.roadmapId}
        saved={selected}
        catalog={catalog}
        student={student}
        onCourses={setCourses}
        onSaved={(next) => setPlans((list) => list.map((plan) => (plan.roadmapId === next.roadmapId ? next : plan)))}
        onMade={(next) => {
          setPlans((list) => [...list, next]);
          setParams({ plan: next.roadmapId }, { state: { made: true } });
        }}
      />
    </>
  );
}

function NoRoadmap({ student, onCreated }: { student: Student; onCreated(): void }) {
  useHeadline("첫 계획을 만들어 볼까요?");
  const roadmapApi = useRoadmapApi();
  const reloadPlan = useReloadPlan();
  const { working: creating, error, run } = useAction();
  const create = () =>
    run(() => roadmapApi.create({ studentId: student.studentId }), () => {
      onCreated();
      reloadPlan();
    });
  return (
    <div className="notice">
      <p>빈 로드맵에 듣고 싶은 과목을 하나씩 넣거나, 트랙별 추천 로드맵과 선배의 로드맵을 가져와 고칠 수 있습니다.</p>
      <div className="buttons">
        <button type="button" className="primary" onClick={create} disabled={creating}>
          {creating ? "만드는 중…" : "빈 로드맵 만들기"}
        </button>
        <Link className="button" to={paths.explore}>
          다른 로드맵에서 시작하기
        </Link>
      </div>
      {error !== null && <ErrorNotice title="로드맵을 만들지 못했습니다" error={error} />}
    </div>
  );
}

type EditorProps = {
  /** 서버에 저장된 계획. */
  saved: Roadmap;
  catalog: Catalog;
  student: Student;
  /** 직접 적은 과목을 만들거나 지웠을 때 과목 목록을 바꾼다. */
  onCourses(change: (courses: Course[]) => Course[]): void;
  onSaved(next: Roadmap): void;
  /** 편집본을 다른 안으로 저장했다. 그 안을 연다. */
  onMade(next: Roadmap): void;
};

function RoadmapEditor({ saved, catalog, student, onCourses, onSaved, onMade }: EditorProps) {
  const roadmapApi = useRoadmapApi();
  const keepCourse = (course: Course) => onCourses((list) => [course, ...list.filter((c) => c.courseId !== course.courseId)]);
  const writeBox = useRef<HTMLDivElement>(null);
  const write = () => writeBox.current?.querySelector("textarea")?.focus();
  // 상담에서 '과목 직접 적기'로 왔으면 바로 적을 수 있게 한다.
  // 로드맵 현황의 '대안 보기'로 왔으면 점검이 끝나는 대로 문제와 수정안을 보인다.
  const arrived = useLocation().state as { write?: unknown; made?: unknown; problems?: unknown } | null;
  const asked = arrived?.write === true;
  useEffect(() => {
    if (asked) write();
  }, [asked]);
  /** 학기 카드의 '과목 추가'로 연 학기. 누를 때마다 추가 양식을 그 학기로 새로 연다. */
  const [adding, setAdding] = useState({ count: 0, term: "" });
  const missing = usePlan()?.records?.graduation?.missingRequirements ?? [];
  const reloadPlan = useReloadPlan();
  useHeadline(headline(saved));
  const [draft, setDraft] = useState<Draft>(() => fromRoadmap(saved));
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState(arrived?.made === true ? `새 안으로 저장했습니다: ${saved.name}. 원래 계획은 그대로 있습니다.` : null);
  const leaving = useRef(false);
  /** 방금 적용한 수정안과 그 전후의 편집본. 그 뒤에 다른 것을 고치면 되돌리기를 보이지 않는다. */
  const [applied, setApplied] = useState<{ title: string; before: Draft; after: Draft; reason: string } | null>(null);
  /** 저장본 이력에 남길 바꾼 이유. 수정안을 적용하면 그 이름을 적어 두고 학생이 고친다. */
  const [reason, setReason] = useState("");
  const [remainingTerms, setRemainingTerms] = useState<number>();
  /** 잡아 끌고 있는 것과, 지금 그 아래에 있는 학기. */
  const [grabbed, setGrabbed] = useState<Grabbed | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const guard = useGuardedSave<Roadmap>(student.studentId, (signal) => roadmapApi.get(saved.roadmapId, signal));
  const { saving, conflict, error: saveError } = guard;

  const dirty = isDirty(draft);
  const checkItems = toCheckItems(draft);
  const check = usePlanCheck(saved, { remainingTerms, ...(dirty && { items: checkItems, activities: toActivities(draft) }) });
  const toProblems = arrived?.problems === true && check.result !== null;
  useEffect(() => {
    if (toProblems) showProblems();
  }, [toProblems]);
  const changed = changes(draft);
  const locked = saving || conflict !== null;
  const letGo = () => {
    setGrabbed(null);
    setTarget(null);
  };
  // 끄는 도중에 저장을 시작하면 그만둔다.
  if (locked && grabbed) letGo();
  const courseById = useMemo(() => new Map(catalog.courses.map((c) => [c.courseId, c])), [catalog]);
  const courseName = (courseId: string) => {
    const course = courseById.get(courseId);
    if (course?.custom) return [course.title, customDetail(course)].filter(Boolean).join(" · ");
    return course ? `${course.title} (${courseId})` : `${courseId} (목록에 없는 과목)`;
  };
  const itemName = (item: Pick<DraftItem, "courseId" | "title">) => (item.courseId === null ? (item.title ?? "") : courseName(item.courseId));
  /** 저장하기 전에 확인하는 이름. 활동은 예정 포인트까지 적는다. */
  const fullName = (item: Pick<DraftItem, "courseId" | "title" | "points">) => activityName(itemName(item), item.points);
  const shortName = (item: DraftItem) => (item.courseId === null ? brief(itemName(item)) : (courseById.get(item.courseId)?.title ?? item.courseId));

  // 학기별 보기는 주소(?term=)에 두어 새로고침해도 같은 학기를 본다. 보기만 바꾸며 편집본은 그대로 둔다.
  const [params, setParams] = useSearchParams();
  const requestedTerm = params.get("term") ?? "";
  const viewTerm = isTerm(requestedTerm) ? requestedTerm : "";
  const setViewTerm = (term: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (term) next.set("term", term);
        else next.delete("term");
        return next;
      },
      { replace: true },
    );
  const viewTerms = [...new Set([...draft.items.map((item) => item.term).filter((term) => !isAfter(term)), ...(viewTerm ? [viewTerm] : [])])].sort();
  // 학기를 고친 항목은 원래 학기에서도 보이게 해서 갑자기 사라진 것처럼 보이지 않게 한다.
  const inView = (item: DraftItem) => !viewTerm || item.term === viewTerm || item.saved?.term === viewTerm;

  const contents = () => ({ items: toPayload(draft), activities: toActivities(draft), reason: reason.trim() || undefined });
  /** 지금 계획은 두고 편집본으로 다른 안을 만든다. */
  const saveAsNew = () =>
    void guard.save(
      (signal) => roadmapApi.create({ studentId: student.studentId, copyFrom: draft.roadmapId, ...contents() }, signal),
      (next) => {
        leaving.current = true;
        onMade(next);
        reloadPlan();
      },
      () => setConfirming(false),
    );
  const save = () => {
    if (!dirty) return;
    setNotice(null);
    void guard.save(
      (signal) =>
        roadmapApi.update(draft.roadmapId, { expectedVersion: draft.baseVersion, ...contents() }, signal),
      (next) => {
        onSaved(next);
        setDraft(fromRoadmap(next));
        setReason("");
        setConfirming(false);
        setNotice(`저장했습니다(저장본 ${next.version}). 졸업 점검도 새 계획으로 다시 불러왔습니다.`);
        reloadPlan();
      },
      () => setConfirming(false),
    );
  };

  const applyOnLatest = (latest: Roadmap) => {
    const result = rebase(draft, latest);
    const next = changes(result.draft);
    onSaved(latest);
    setDraft(result.draft);
    guard.clearConflict();
    setNotice(
      `서버 저장본 ${latest.version} 위에 내 변경(${countText(next)})을 다시 올렸습니다. 확인한 뒤 저장하세요.` +
        (result.droppedRemovals > 0 ? ` 서버에서 이미 지워진 항목 ${result.droppedRemovals}개는 삭제 목록에서 뺐습니다.` : "") +
        (result.droppedEdits > 0 ? ` 서버에서 지워진 항목 ${result.droppedEdits}개는 수정할 수 없어 뺐습니다.` : "") +
        (result.skippedAdds > 0 ? ` 서버에 이미 있는 과목·학기 ${result.skippedAdds}개는 다시 추가하지 않았습니다.` : ""),
    );
  };

  const discardForLatest = (latest: Roadmap) => {
    onSaved(latest);
    setDraft(fromRoadmap(latest));
    setReason("");
    guard.clearConflict();
    setNotice(`내 변경을 버리고 서버 최신본(저장본 ${latest.version})을 불러왔습니다.`);
  };

  /** 학생이 편집하면 이전 저장 오류는 지운다. 편집본은 그대로 둔다. */
  const edit = (change: (d: Draft) => Draft) => {
    guard.clearError();
    setDraft(change);
  };

  const terms = termSuggestions(student.term);
  const sameTermProblem = (item: ItemSlot, exceptKey?: string) =>
    findSame(draft, item, exceptKey) ? `${termCode(item.term)} 계획에 이미 있습니다: ${itemName(item)}` : null;
  /** 다른 학기를 보고 있었다면, 방금 넣은 항목이 보이도록 그 학기로 옮긴다. */
  const showTerm = (term: string) => {
    if (viewTerm && viewTerm !== term) setViewTerm(term);
  };
  const courseProblem = (courseId: string, term: string) => sameTermProblem({ kind: "course", courseId, title: null, term });
  const addCourse = (courseId: string, term: string) => {
    setNotice(null);
    edit((d) => addItem(d, courseId, term));
    showTerm(term);
  };
  /** 지운 내 과목은 저장하지 않은 계획에서도 뺀다. 남겨 두면 저장할 때 없는 과목이라는 오류가 난다. */
  const forgetCourse = (courseId: string) => {
    onCourses((list) => list.filter((course) => course.courseId !== courseId));
    edit((d) => ({ ...d, items: d.items.filter((item) => item.courseId !== courseId) }));
  };
  // 점검 결과는 반 박자 늦게 온다. 그사이 카드의 표시는 바로 전 계획의 것이다.
  const issues = check.result?.checks.issues ?? [];
  const found = (wanted: string) => new Set(issues.filter(({ code }) => code === wanted).flatMap(({ itemIds }) => itemIds));
  const offTerm = found("OFFERING_MISMATCH");
  const missed = found("COURSE_MISSED");
  /** 한 학기에 담은 학점. 듣지 못한 과목은 세지 않는다. */
  const amountOf = (items: readonly DraftItem[]) => planned(items.filter((item) => !missed.has(item.key)), courseById);
  const over = new Set(issues.filter(({ code }) => code.endsWith("LOAD_EXCEEDED")).map(({ itemIds }) => draft.items.find(({ key }) => key === itemIds[0])?.term));
  /** 끌어다 놓은 학기로 옮긴다. '수정'으로 학기를 바꿀 때와 같은 것을 확인하고, 옮길 수 없으면 까닭을 알린다. */
  const moveTo = (item: DraftItem, term: string) => {
    if (term === item.term) return;
    const problem = planTermError(term) ?? sameTermProblem({ ...item, term }, item.key);
    if (!problem) edit((d) => editItem(d, item.key, { term }));
    setNotice(problem ?? `${shortName(item)} 옮김: ${termName(item.term)}에서 ${termName(term)}로. 저장하기를 눌러야 남습니다.`);
  };
  const rowProps = (item: DraftItem) => ({
    item,
    name: brief(itemName(item)),
    terms,
    locked,
    problem: (change: Change) => sameTermProblem({ ...item, term: change.term, title: change.title ?? item.title }, item.key),
    repeated: !item.removed && findSame(draft, item, item.key) !== undefined,
    offTerm: !item.removed && offTerm.has(item.key),
    missed: !item.removed && missed.has(item.key),
    onEdit: (change: Change) => edit((d) => editItem(d, item.key, change)),
    onUndo: () => edit((d) => undoEdit(d, item.key)),
    onRemove: () => edit((d) => removeItem(d, item.key)),
    onRestore: () => edit((d) => restoreItem(d, item.key)),
    onGrab: isAfter(item.term) ? undefined : (point: GrabPoint, onPress: () => void) => setGrabbed({ ...point, name: shortName(item), onPress, onDrop: (term) => moveTo(item, term) }),
  });
  const visible = draft.items.filter(inView).sort((a, b) => a.term.localeCompare(b.term));
  const visibleCourses = visible.filter((item) => item.courseId !== null);
  const visibleActivities = visible.filter((item) => item.courseId === null && item.kind !== "after");
  const after = draft.items.filter((item) => item.kind === "after").sort((a, b) => a.term.localeCompare(b.term));
  // 계획이 비어 있어도 앞으로의 두 학기는 늘 보여 주어 어디에 넣을지 바로 알게 한다.
  const cards = [...new Set([...(viewTerm ? [viewTerm] : terms.slice(0, 2)), ...visibleCourses.map((item) => item.term)])].sort();
  const open = cards.filter((term) => planTermError(term) === null);
  // 아직 안 넣은 필수 과목. 수정안이 넣으려는 학기의 카드에 두고, 그 학기에 자리를 만들어야 하면 수정안을 보게 한다.
  const fixed = issues.filter(({ code }) => code === "REQUIRED_COURSE_MISSING").flatMap(({ fixes }) => {
    const plan = fixes?.[0]?.changes ?? [];
    return plan.filter(({ op }) => op === "add").map(({ courseId, to }) => ({ courseId, term: to, full: plan.some(({ op, from }) => op === "move" && from === to) }));
  });
  // 점검이 아니라 졸업 규칙만 아는 시연용 필수 과목은 마지막으로 열린 학기와 같은 학기(1·2학기)의 카드에 둔다.
  const ruled = missing.filter(({ courseCode, suggestedTerm }) => suggestedTerm === undefined && !fixed.some(({ courseId }) => courseId === courseCode)).map(({ courseCode }) => {
    const last = lastOffered(courseById.get(courseCode));
    return { courseId: courseCode, term: open.find((term) => last !== null && term.slice(-1) === last.slice(-1)) ?? open[0], full: false };
  });
  const gaps = [...fixed, ...ruled].filter(({ courseId }) => !draft.items.some((item) => !item.removed && item.courseId === courseId));
  const gapName = (courseId: string) => courseById.get(courseId)?.title ?? missing.find(({ courseCode }) => courseCode === courseId)?.courseTitle ?? courseId;
  const putTo = (courseId: string, term: string) => {
    const problem = planTermError(term);
    if (!problem) edit((d) => putCourse(d, courseId, term));
    setNotice(problem ?? `${gapName(courseId)} 넣음: ${termName(term)}. 저장하기를 눌러야 남습니다.`);
  };
  const pending: PendingChange[] = [
    ...changed.added.map((item) => ({ key: item.key, title: shortName(item), note: `${termName(item.term)}에 새로 넣음`, undo: "빼기", onUndo: () => edit((d) => removeItem(d, item.key)) })),
    ...changed.edited.map((item) => ({ key: item.key, title: shortName(item), note: `${termName(item.saved!.term)}에서 고침`, undo: "되돌리기", onUndo: () => edit((d) => undoEdit(d, item.key)) })),
    ...changed.removed.map((item) => ({ key: item.key, title: shortName(item), note: `${termName(item.term)}에서 뺌`, undo: "되돌리기", onUndo: () => edit((d) => restoreItem(d, item.key)) })),
  ];

  return (
    <div className="roadmap-editor">
      <UnsavedGuard dirty={dirty} param="plan" leaving={leaving} />
      {grabbed && (
        <DragLayer
          grabbed={grabbed}
          terms={terms.map((term) => ({ term, amount: amountOf(draft.items.filter((item) => item.courseId !== null && item.term === term)) }))}
          target={target}
          onTarget={setTarget}
          onEnd={letGo}
        />
      )}
      <div ref={writeBox}>
        <CustomCourseForm
          studentId={student.studentId}
          tracks={catalog.tracks ?? []}
          own={catalog.courses.filter((course) => course.custom)}
          terms={terms}
          term={viewTerm && planTermError(viewTerm) === null ? viewTerm : terms[0]}
          disabled={locked}
          problem={courseProblem}
          onSaved={keepCourse}
          onDeleted={forgetCourse}
          onAdd={addCourse}
        />
      </div>

      <section aria-labelledby="items-heading">
        <header className="section-head">
          <h2 id="items-heading">학기별 과목 계획</h2>
          <label className="inline-field">
            학기별 보기
            <select value={viewTerm} onChange={(e) => setViewTerm(e.target.value)}>
              <option value="">전체 학기</option>
              {viewTerms.map((term) => (
                <option key={term} value={term}>
                  {term}
                </option>
              ))}
            </select>
          </label>
        </header>
        {issues.length > 0 && (
          <p className="notice">
            이 계획에서 확인할 문제가 {issues.length}개 있습니다.{" "}
            <button type="button" className="link-button" onClick={showProblems}>
              문제와 수정안 보기
            </button>
          </p>
        )}
        {visibleCourses.some((item) => item.status === "planned") && <p className="sub">과목 이름 앞의 점을 잡아 끌면 다른 학기로 옮겨집니다.</p>}
        <div className="ahead" data-testid="roadmap-items">
          {cards.map((term) => {
            const mine = visibleCourses.filter((item) => item.term === term);
            return (
              <TermCard
                key={term}
                term={term}
                amount={amountOf(mine)}
                over={over.has(term)}
                target={target === term}
                empty={mine.length === 0}
                disabled={locked}
                onAdd={planTermError(term) === null ? () => setAdding(({ count }) => ({ count: count + 1, term })) : undefined}
              >
                {mine.map((item) => (
                  <CourseRow key={item.key} {...rowProps(item)} course={courseById.get(item.courseId!)} tracks={catalog.tracks} />
                ))}
                {gaps
                  .filter((gap) => gap.term === term)
                  .map(({ courseId, full }) => (
                    <li key={courseId} className="gap">
                      <div className="row-text">
                        <b>
                          {courseById.has(courseId) && <Grip locked={locked} onGrab={(point) => setGrabbed({ ...point, name: gapName(courseId), onDrop: (to) => putTo(courseId, to) })} />}
                          {gapName(courseId)}
                        </b>
                        <small>{full ? "필수 과목 · 자리를 만들어야 해요" : "필수 과목 · 아직 안 넣었어요"}</small>
                      </div>
                      {full ? (
                        <button type="button" className="small" onClick={showProblems} aria-label={`${gapName(courseId)} 수정안 보기`}>
                          수정안
                        </button>
                      ) : (
                        courseById.has(courseId) && (
                          <button type="button" className="small" disabled={locked} aria-label={`${gapName(courseId)} ${termName(term)}에 넣기`} onClick={() => edit((d) => putCourse(d, courseId, term))}>
                            넣기
                          </button>
                        )
                      )}
                    </li>
                  ))}
              </TermCard>
            );
          })}
        </div>
        <p className="hint" data-testid="roadmap-meta" data-version={saved.version} data-roadmap={saved.roadmapId}>
          마지막 저장 {formatKst(saved.updatedAt)}. 학점은 담은 과목을 더한 값이고, 졸업 점검의 영역별 학점은 저장한 뒤 다시 계산합니다.
        </p>
      </section>

      <ProblemsSection
        check={check}
        roadmap={saved}
        catalog={catalog}
        items={checkItems}
        dirty={dirty}
        locked={locked}
        applied={applied?.after === draft ? applied.title : null}
        onApply={(fix) => {
          const after = applyFix(draft, fix.changes);
          setNotice(null);
          guard.clearError();
          setApplied({ title: fix.title, before: draft, after, reason });
          setReason([reason, fix.title].filter(Boolean).join(", ").slice(0, 300));
          setDraft(after);
        }}
        onUndo={() => {
          if (!applied) return;
          setDraft(applied.before);
          setReason(applied.reason);
          setApplied(null);
        }}
        onLimit={(maxCredits) => onSaved({ ...saved, maxCredits })}
      />

      <section aria-labelledby="add-heading">
        <header className="section-head">
          <h2 id="add-heading">과목 찾아 넣기</h2>
          <Link className="button small" to={paths.recommendations}>
            추천받기
          </Link>
        </header>
        <AddItemForm
          key={adding.count}
          catalog={catalog}
          terms={terms}
          disabled={locked}
          initialTerm={adding.term}
          focused={adding.count > 0}
          problem={courseProblem}
          onAdd={addCourse}
          onWriteOwn={write}
        />
      </section>

      <PastTerms />

      <section aria-labelledby="activities-heading">
        <h2 id="activities-heading">비교과·학사제도·교외 활동 계획</h2>
        {!draft.supportsActivities ? (
          <p className="notice" data-testid="activities-unsupported">
            이 서버는 아직 비교과·학사제도·교외 활동 계획을 저장하지 못합니다. 저장 기능이 연결되면 이 자리에서 학기별로 추가·수정·삭제할 수 있습니다.
          </p>
        ) : (
          <>
            {visibleActivities.length === 0 ? (
              <p>{viewTerm && `${viewTerm}에 `}계획한 활동이 없습니다. 비워 두어도 됩니다.</p>
            ) : (
              <ul className="plan-rows" data-testid="roadmap-activities">
                {visibleActivities.map((item) => (
                  <ActivityRow key={item.key} {...rowProps(item)} systems={catalog.schoolSystems} busy={draft.items.some((other) => other.courseId !== null && !other.removed && other.term === item.term)} />
                ))}
              </ul>
            )}
            <AddActivityForm
              terms={terms}
              systems={catalog.schoolSystems}
              disabled={locked}
              problem={(kind, title, term) => sameTermProblem({ kind, courseId: null, title, term })}
              onAdd={(kind, title, term, points) => {
                edit((d) => addActivity(d, kind, title, term, points));
                showTerm(term);
              }}
            />
          </>
        )}
      </section>

      {draft.supportsActivities && (
        <section aria-labelledby="after-heading">
          <h2 id="after-heading">졸업 후 5년 계획</h2>
          {after.length === 0 ? (
            <p>취업하고 나서 딸 자격증, 대학원, 이직 준비처럼 졸업하고 5년 안에 하고 싶은 일을 적어 두세요. 비워 두어도 됩니다.</p>
          ) : (
            <ul className="plan-rows after-rows" data-testid="roadmap-after">
              {after.map((item) => (
                <AfterRow key={item.key} {...rowProps(item)} />
              ))}
            </ul>
          )}
          <AddAfterForm
            disabled={locked}
            problem={(title, year) => sameTermProblem({ kind: "after", courseId: null, title, term: year })}
            onAdd={(title, year) => edit((d) => addActivity(d, "after", title, year))}
          />
        </section>
      )}

      <GraduationSection student={student} roadmap={saved} />
      <CheckDetails check={check} roadmap={saved} catalog={catalog} heading="학점과 비교과 준비량" dirty={dirty} onRemainingTerms={setRemainingTerms} />
      <VersionHistory
        roadmap={saved}
        locked={locked || dirty}
        nameOf={(courseId) => courseById.get(courseId)?.title ?? courseId}
        onRestore={(version) => {
          const { draft: next, skipped } = toVersion(saved, version, (courseId) => courseById.has(courseId));
          edit(() => next);
          setReason(`저장본 ${version.version}의 계획으로 되돌림`);
          setNotice(
            `저장본 ${version.version}의 계획을 올렸습니다. 바뀌는 내용을 확인하고 저장하세요.` + (skipped > 0 ? ` 지금은 넣을 수 없는 항목 ${skipped}개는 뺐습니다.` : ""),
          );
        }}
      />

      <SaveDock changes={pending} locked={locked}>
        {notice && (
          <p className="save-notice" role="status">
            {notice}
          </p>
        )}
        {conflict && (
          <div className="error-notice" role="alert" data-testid="version-conflict">
            <p className="error-title">다른 곳에서 이 로드맵이 먼저 수정됐습니다</p>
            <p>
              내 편집 기준 저장본 {draft.baseVersion}, 서버 저장본 {conflict.currentVersion ?? "확인 중"}. 내 변경은 저장되지 않았고 화면에
              그대로 남아 있습니다. 자동으로 덮어쓰지 않습니다.
            </p>
            {conflict.latest && (
              <>
                <p>서버 최신본 (저장본 {conflict.latest.version}):</p>
                <ul data-testid="latest-items">
                  {conflict.latest.items.length === 0 && <li>계획한 과목 없음</li>}
                  {conflict.latest.items.map((item) => (
                    <li key={item.itemId}>
                      {item.term} · {courseName(item.courseId)}
                    </li>
                  ))}
                  {conflict.latest.activities?.map((activity) => (
                    <li key={activity.activityId}>
                      {termCode(activity.term)} · {activityKindLabel(activity.kind)} · {activityName(activity.title, activity.points)}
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
                onRetry={guard.retryLatest}
              />
            )}
          </div>
        )}
        <section className="save-area" aria-label="저장">
          {!dirty && !conflict && (
            <p>
              <span>저장할 변경이 없습니다.</span>{" "}
              <button type="button" className="primary" disabled>
                저장하기
              </button>
            </p>
          )}
          {dirty && !confirming && !conflict && (
            <p>
              <span>저장하지 않은 변경: {countText(changed)}</span>{" "}
              <button
                type="button"
                onClick={() => {
                  edit(() => fromRoadmap(saved));
                  setReason("");
                  setNotice(null);
                }}
                disabled={locked}
              >
                편집 취소
              </button>{" "}
              <button type="button" className="primary" onClick={() => setConfirming(true)} disabled={locked}>
                저장하기
              </button>
            </p>
          )}
          {dirty && confirming && !conflict && (
            <div className="confirm-box" data-testid="confirm-changes">
              <p>아래 변경을 저장할까요? (기준 저장본 {draft.baseVersion})</p>
              <ul>
                {changed.added.map((item) => (
                  <li key={item.key}>
                    추가: {termCode(item.term)} · {fullName(item)}
                    {item.courseId !== null && (
                      <>
                        {" "}
                        — <OfferingText course={courseById.get(item.courseId)} term={item.term} />
                      </>
                    )}
                  </li>
                ))}
                {changed.edited.map((item) => (
                  <li key={item.key}>
                    수정: {termCode(item.saved!.term)} · {fullName({ ...item, ...item.saved })} → {termCode(item.term)} · {fullName(item)}
                    {item.courseId !== null && (
                      <>
                        {" "}
                        — <OfferingText course={courseById.get(item.courseId)} term={item.term} />
                      </>
                    )}
                  </li>
                ))}
                {changed.removed.map((item) => (
                  <li key={item.key}>
                    삭제: {termCode(item.term)} · {itemName(item)}
                  </li>
                ))}
              </ul>
              <label className="save-reason">
                바꾼 이유 (선택)
                <input value={reason} maxLength={300} disabled={saving} placeholder="예: 한 학기 학점을 줄이려고" onChange={(e) => setReason(e.target.value)} />
              </label>
              <button type="button" className="primary" onClick={save} disabled={saving}>
                {saving ? "저장하는 중…" : "확인하고 저장"}
              </button>{" "}
              <button type="button" onClick={saveAsNew} disabled={saving}>
                새 안으로 저장
              </button>{" "}
              <button type="button" onClick={() => setConfirming(false)} disabled={saving}>
                계속 편집
              </button>
              <p className="hint">새 안으로 저장하면 지금 계획은 그대로 두고 바꾼 계획을 따로 만듭니다.</p>
            </div>
          )}
          {saveError !== null && (
            <ErrorNotice title="저장하지 못했습니다. 편집한 내용은 그대로 있습니다" error={saveError} />
          )}
          {guard.unsure && (
            <p className="hint">
              저장됐는지 확인하지 못했습니다. 다시 저장하면 서버가 저장본 번호로 확인합니다(이미 저장됐다면 충돌로 알려 줍니다).
            </p>
          )}
        </section>
      </SaveDock>
    </div>
  );
}

/** 저장된 계획을 한 문장으로. */
function headline({ items }: Roadmap): string {
  const planned = items.filter((item) => item.status === "planned");
  if (planned.length === 0) return "다음 학기에 무엇을 들을까요?";
  return `앞으로 ${new Set(planned.map((item) => item.term)).size}개 학기에 ${planned.length}과목을 담아 두었어요`;
}

/** 한 학기에 담은 과목 수와 학점. 지울 과목과 같은 학기의 중복은 세지 않고, 학점을 모르는 과목은 따로 알린다. */
function planned(items: readonly DraftItem[], courses: ReadonlyMap<string, Course>): string {
  const ids = [...new Set(items.filter((item) => !item.removed).map((item) => item.courseId!))];
  const known = ids.flatMap((id) => courses.get(id) ?? []);
  const unknown = ids.length - known.length;
  return credits(known.reduce((sum, course) => sum + course.credits, 0)) + (unknown > 0 ? ` · 학점 모름 ${unknown}개` : "");
}

const countText = ({ added, edited, removed }: ReturnType<typeof changes>) =>
  `추가 ${added.length}개, ${edited.length > 0 ? `수정 ${edited.length}개, ` : ""}삭제 ${removed.length}개`;
