import { useCallback, useMemo, useState, type ReactNode } from "react";
import { isApiError, STUDENT_CHANGED, type ApiClient } from "../../api/client";
import { ErrorNotice } from "../../components/ErrorNotice";
import { SaveDock } from "../../components/SaveDock";
import { usePicks } from "../../plan/PlanProvider";
import { useSession } from "../../session/SessionProvider";
import { expected } from "../../roadmap/labels";
import { useResource } from "../quests/useResource";
import { AiCareers } from "./AiCareers";
import { CandidateRow } from "./CandidateRow";
import { CourseSyllabus } from "./CourseSyllabus";
import { loadDemoRecommendations, programs } from "./data";
import { loadGraduationPanel, type GraduationPanel } from "./graduation";
import { GraduationAreas, RelatedGraduationArea } from "./GraduationAreas";
import {
  evidenceUrl, observedGaps, recommendPrograms, skillLabels, type CourseCandidate, type PlanPreview,
  type Profile, type RecommendationData, type RecommendationLoader, type Skill, type Source,
} from "./model";

const skillNames = (tags: readonly Skill[]) => tags.map((tag) => skillLabels[tag]).join(" · ");
const historyTypes = { course: "수업", activity: "활동", portfolio: "포트폴리오" };
const statuses = { upcoming: "모집 전", open: "모집 중", closed: "모집 마감", ineligible: "대상 불일치", unknown: "신청 일정 또는 대상 확인 필요" };
const offeringLabels = { confirmed: "개설 확인", past: "과거 개설 참고", unverified: "개설 미확인" };
const demoTerm = "2027-1";

function displayOffering(course: CourseCandidate): CourseCandidate["offering"] {
  if ((/^20\d{2}-[12]$/.test(course.term) && course.term < demoTerm) || course.offering === "past") return "past";
  if (course.source.kind === "official" && evidenceUrl(course.source) &&
      course.term === demoTerm && course.offering === "confirmed") return "confirmed";
  return "unverified";
}

export function RecommendationEntry() {
  const { state } = useSession();
  const student = state.status === "active" ? state.student : null;
  const profile = useMemo(() => student ? { ...student, trackIds: student.trackIds ?? [] } : null, [student]);
  return profile && <Recommendations profile={profile} />;
}

/** 저장한 이력으로 고른 기본 추천. 질문과 답(src/ask)과 달리 묻지 않아도 늘 보인다. notice는 과목 추천을 만들지 못한 이유처럼 먼저 알릴 말이다. */
export function Recommendations({ profile, load = loadDemoRecommendations, notice, onConfirmPreview, client, roadmapVersion, refreshRevision, onScopeMismatch }: {
  profile: Profile; load?: RecommendationLoader; notice?: ReactNode; onConfirmPreview?: (preview: PlanPreview) => void;
  client?: ApiClient; roadmapVersion?: number | null; refreshRevision?: number; onScopeMismatch?: () => void;
}) {
  const fetchData = useCallback(async (signal: AbortSignal) => {
    try {
      const data = await load(profile, signal);
      const panel = client && data.basis?.catalogs && data.basis.roadmapVersion !== undefined && !signal.aborted
        ? await loadGraduationPanel(client, data.basis, profile.studentId, signal) : undefined;
      return { data, panel };
    } catch (error) {
      if (!signal.aborted && isApiError(error, STUDENT_CHANGED)) onScopeMismatch?.();
      throw error;
    }
  }, [client, load, profile, refreshRevision, onScopeMismatch]);
  const data = useResource(fetchData);
  return <section className="recommendation" aria-labelledby="recommendation-title">
    <header className="section-head">
      <h2 id="recommendation-title">내 이력으로 고른 기본 추천</h2>
      {/* 실제 계정의 내부 번호는 학생에게 뜻이 없어 적지 않는다. 가상 학생은 지금 누구인지 알 수 있게 적는다. */}
      <p className="sub">{profile.studentId.startsWith("SYN-") && `학생 ${profile.studentId} · `}현재 목표 {profile.goal || "미정"}</p>
    </header>
    {notice}
    {!data.state ? <p role="status">추천 자료를 불러오고 있습니다…</p>
      : !data.state.value ? <ErrorNotice title="추천 자료를 불러오지 못했습니다" error={data.state.error} onRetry={data.retry} />
      : <RecommendationContent client={client} profile={profile} data={data.state.value.data} panel={roadmapVersion !== undefined && data.state.value.data.basis?.roadmapVersion !== undefined && data.state.value.data.basis.roadmapVersion !== roadmapVersion ? { status: "mismatch" } : data.state.value.panel} retry={data.retry} onConfirmPreview={onConfirmPreview} />}
  </section>;
}

function RecommendationContent({ client, profile, data, panel, retry, onConfirmPreview }: {
  profile: Profile; data: RecommendationData; onConfirmPreview?: (preview: PlanPreview) => void;
  client?: ApiClient; panel?: GraduationPanel; retry: () => void;
}) {
  const [exploration, setExploration] = useState<Skill[]>([]);
  const { items: selected, goal, has, toggle, setGoal, clear } = usePicks();
  const wanted = [...observedGaps(data.observed)];
  const effectiveGoal = goal ?? profile.goal;
  const chosen = selected.length > 0 || goal !== undefined;
  const visiblePrograms = recommendPrograms(data.programs ?? programs, profile, [], data.observed, exploration, Date.now());

  return <>
    {data.kind === "synthetic" && !data.basis && <p className="notice" role="note">교과 추천은 합성 표본입니다. 공식 비교과는 출처를 제공하며 신청 일정은 확인이 필요합니다.</p>}
    {data.historyNotice && <p className="sub" role="note">{data.historyNotice}</p>}
    {!!data.observed.length && <details><summary>추천에 쓴 활동 {data.observed.length}개{wanted.length > 0 && ` · 더 연습하고 싶은 역량: ${skillNames(wanted)}`}</summary>
      <ul>{data.observed.map((item, index) => <li key={index}>
        {historyTypes[item.type]} · {item.label} · {skillLabels[item.tag]} · {item.level === "demonstrated" ? "활용 경험" : "추가 연습 필요"}
      </li>)}</ul></details>}
    {(["major", "general"] as const).map((kind) => {
      const courses = data.courses.filter((course) => course.kind === kind);
      return <section key={kind} aria-labelledby={`pick-${kind}`}>
        <h3 id={`pick-${kind}`}>{kind === "major" ? "전공 추천" : "교양·일반선택 추천"}</h3>
        {!courses.length && <p role="status">조건에 맞는 교과 후보가 없습니다.</p>}
        <FirstFew label={kind === "major" ? "전공" : "교양·일반선택"} items={courses.map((course) => <CandidateRow key={course.id}
          title={course.title} line={`${course.courseId} · ${course.term} · ${course.source.kind === "synthetic" ? "합성 · " : ""}${offeringLabels[displayOffering(course)]}`}
          chosen={has(kind, course.id)} onToggle={() => toggle({
            kind, id: course.id, title: course.title, courseId: course.courseId, sourceKind: course.source.kind,
            offeredTerm: course.term, offering: displayOffering(course),
          })}>
          <p>{course.reason}</p>
          <ReflectionNotes notes={course.notes} />
          <Evidence source={course.source} tags={course.tags}>
            <RelatedGraduationArea ruleId={course.ruleId} panel={panel} />
            {client && <CourseSyllabus client={client} studentId={profile.studentId} courseId={course.courseId} term={course.term} />}
          </Evidence>
        </CandidateRow>)} />
      </section>;
    })}

    <section aria-labelledby="pick-program">
      <h3 id="pick-program">비교과 추천</h3>
      {data.programNotice && <p className="sub">{data.programNotice}</p>}
      {!visiblePrograms.length && <p role="status">조건에 맞는 비교과 후보가 없습니다.</p>}
      <FirstFew label="비교과" items={visiblePrograms.map(({ program, status, estimated, related, score }) => <CandidateRow key={program.id}
        title={program.title} line={<>{program.organizer} · {program.source.kind === "synthetic" ? "합성 시연" : "공식 안내"} · {statuses[status]}{program.application && <>
          {" · "}<time dateTime={program.application.opensAt}>{formatDate(program.application.opensAt)}</time>
          {" ~ "}<time dateTime={program.application.closesAt}>{formatDate(program.application.closesAt)}</time></>}{program.points && ` · ${expected(program.points)}`}</>}
        disabled={status === "closed" || status === "ineligible"} chosen={has("program", program.id)}
        onToggle={() => toggle({ kind: "program", id: program.id, title: program.title, sourceKind: program.source.kind })}>
        {estimated.length > 0 && <p>이력에서 추정 · {skillNames(estimated)}</p>}
        {related.length > 0 && <p>관심·트랙·목표와 연결 · {skillNames(related)}</p>}
        {program.matchReason && <p>{program.matchReason}</p>}
        {!score && !program.matchReason && <p>개인화 근거가 부족합니다.</p>}
        <Evidence source={program.source} tags={program.tags}>
          <p>대상 · {program.eligibility === "all" ? "전체" : program.eligibility === "unknown" ? "공고에서 확인" : program.eligibility.trackIds.join(", ")}</p>
        </Evidence>
      </CandidateRow>)} />
    </section>

    <AiCareers key={`${profile.studentId}:${data.basis?.historyVersion ?? "unknown"}`} client={client} studentId={profile.studentId} historyVersion={data.basis?.historyVersion} selectedTitle={goal} onSkills={setExploration} onStale={retry} onSelect={(title) => setGoal(title === goal ? undefined : title)} />

    <details className="graduation-summary" open={panel?.status !== "ready"}><summary><h3>졸업 잔여 요약</h3>{panel?.status === "ready" && <span> {countAreas(panel.areas)}</span>}</summary>
      {panel ? <GraduationAreas panel={panel} retry={retry} /> : data.graduation === null ? <p>졸업 잔여 자료를 확인할 수 없습니다.</p>
        : data.graduation.length === 0 ? <p>표시할 잔여 영역이 없습니다.</p> : <ul>{data.graduation.map((rule) => <li key={rule.ruleId}>
          <strong>{rule.area}</strong> · {rule.status} · {rule.remainingCredits === null ? "잔여 수량 미제공" : `잔여 ${rule.remainingCredits}학점`}
          <p>{rule.explanation}</p>{rule.source && <Evidence source={rule.source} />}
        </li>)}</ul>}
    </details>

    <SaveDock>
      <p className="dock-note">{!onConfirmPreview ? "로드맵이 있어야 담은 후보를 넣을 수 있습니다."
        : chosen ? `담은 항목 ${selected.length}개${goal ? ` · 목표 ${goal}` : ""}`
        : "마음에 드는 과목이나 비교과를 담으면 여기에서 로드맵에 넣을 수 있습니다."}</p>
      <div className="dock-actions">
        <button type="button" className="primary" disabled={!chosen || !onConfirmPreview}
          onClick={() => onConfirmPreview?.({ studentId: profile.studentId, term: demoTerm, goal: effectiveGoal, items: selected })}>
          {selected.length ? `${selected.length}개 로드맵에 넣기` : "로드맵에 넣기"}</button>
        {chosen && <button type="button" onClick={clear}>모두 빼기</button>}
      </div>
    </SaveDock>
  </>;
}

const areaLabels = { missing: "부족", needs_review: "확인 필요", met: "충족" } as const;
const countAreas = (areas: readonly { status: string }[]) => Object.entries(areaLabels)
  .map(([status, label]) => [label, areas.filter((area) => area.status === status).length] as const)
  .filter(([, count]) => count > 0).map(([label, count]) => `${label} ${count}개`).join(", ") || "표시할 영역 없음";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" }).format(new Date(value));
}

function Evidence({ source, tags = [], children }: { source: Source; tags?: readonly Skill[]; children?: ReactNode }) {
  const url = evidenceUrl(source);
  return <details><summary>근거 보기</summary>
    <p>{source.label} · 확인 {source.checkedOn}</p>
    {tags.length > 0 && <p>관련 역량 · {skillNames(tags)}</p>}
    {url && <p><a href={url} target="_blank" rel="noreferrer">출처 열기 (새 탭)</a></p>}
    {children}
  </details>;
}

/** 학기 돌아보기에 남긴 소감 가운데 이 과목의 순서를 바꾼 것. */
function ReflectionNotes({ notes = [] }: { notes?: CourseCandidate["notes"] }) {
  const of = (effect: "up" | "down") => notes.filter((note) => note.effect === effect).map((note) => note.text).join(" · ");
  return <>
    {of("up") && <p className="sub">소감과 맞는 점 · {of("up")}</p>}
    {of("down") && <p className="sub">소감과 다른 점 · {of("down")}</p>}
  </>;
}

/** 긴 목록은 앞의 몇 개만 보여 준다. 순서가 추천 순서라 앞쪽이 먼저 볼 후보다. */
function FirstFew({ label, items, count = 4 }: { label: string; items: ReactNode[]; count?: number }) {
  const [all, setAll] = useState(false);
  return <>
    <div className="pick-list">{all ? items : items.slice(0, count)}</div>
    {items.length > count && <button type="button" className="more-button" aria-expanded={all} onClick={() => setAll((open) => !open)}>
      {all ? `${label} 접기` : `${label} ${items.length - count}개 더 보기`}</button>}
  </>;
}
