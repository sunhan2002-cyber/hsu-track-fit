import { careerMatches } from "./careerMatching";
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { isApiError, STUDENT_CHANGED, type ApiClient } from "../../api/client";
import { ErrorNotice } from "../../components/ErrorNotice";
import { useSession } from "../../session/SessionProvider";
import { useResource } from "../quests/useResource";
import { careers, loadDemoRecommendations, programs } from "./data";
import {
  evidenceUrl, observedGaps, recommendPrograms, skillLabels, type CourseCandidate, type HistorySignal, type PlanCandidate, type PlanPreview,
  type Profile, type RecommendationData, type RecommendationLoader, type Skill, type Source,
} from "./model";
import { loadGraduationPanel, type GraduationPanel } from "./graduation";
import { GraduationAreas, RelatedGraduationArea } from "./GraduationAreas";
import { CourseSyllabus } from "./CourseSyllabus";
import "./recommendations.css";

const skills = Object.keys(skillLabels) as Skill[];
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

export function Recommendations({ profile, load = loadDemoRecommendations, onConfirmPreview, client, roadmapVersion, refreshRevision, onScopeMismatch }: {
  profile: Profile; load?: RecommendationLoader; onConfirmPreview?: (preview: PlanPreview) => void;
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
  return <section className="recommendation quiz-stack" aria-label="학습·진로 추천">
    <header><h2>학습·진로 추천</h2><p>학생 {profile.studentId} · 현재 목표 {profile.goal || "미정"}</p></header>
    {!data.state ? <p role="status">추천 자료를 불러오고 있습니다…</p>
      : !data.state.value ? <ErrorNotice title="추천 자료를 불러오지 못했습니다" error={data.state.error} onRetry={data.retry} />
      : <RecommendationContent client={client} profile={profile} data={data.state.value.data} panel={roadmapVersion !== undefined && data.state.value.data.basis?.roadmapVersion !== undefined && data.state.value.data.basis.roadmapVersion !== roadmapVersion ? { status: "mismatch" } : data.state.value.panel} retry={data.retry} onConfirmPreview={onConfirmPreview} />}
  </section>;
}

function RecommendationContent({ client, profile, data, panel, retry, onConfirmPreview }: {
  profile: Profile; data: RecommendationData; onConfirmPreview?: (preview: PlanPreview) => void;
  client?: ApiClient; panel?: GraduationPanel; retry: () => void;
}) {
  const [direct, setDirect] = useState<Skill[]>([]);
  const [history, setHistory] = useState<HistorySignal[]>([]);
  const [interest, setInterest] = useState("");
  const [filter, setFilter] = useState<Skill | "">("");
  const [selected, setSelected] = useState<PlanCandidate[]>([]);
  const [goal, setGoal] = useState<string>();
  const [preview, setPreview] = useState<PlanPreview>();
  const [confirmed, setConfirmed] = useState(false);
  const combinedHistory = [...data.observed, ...history];
  const inferred = [...observedGaps(combinedHistory)].filter((tag) => !direct.includes(tag));
  const effectiveGoal = goal ?? profile.goal;
  const roles = careerMatches(profile, data, interest, goal);
  const exploration = roles.filter((role) => role.reasons.length).flatMap((role) => role.tags);
  const visiblePrograms = recommendPrograms(programs, profile, direct, combinedHistory, exploration, Date.now())
    .filter(({ program }) => !filter || program.tags.includes(filter));
  const visibleCourses = data.courses.filter((course) => !filter || course.tags.includes(filter));

  function invalidatePreview() {
    setPreview(undefined);
    setConfirmed(false);
  }
  function toggle(item: PlanCandidate) {
    invalidatePreview();
    setSelected((previous) => previous.some((choice) => choice.id === item.id && choice.kind === item.kind)
      ? previous.filter((choice) => choice.id !== item.id || choice.kind !== item.kind)
      : [...previous, item]);
  }
  function isChosen(kind: PlanCandidate["kind"], id: string) {
    return selected.some((item) => item.id === id && item.kind === kind);
  }

  return <>
    {data.kind === "synthetic" && !data.basis && <p className="quiz-notice">교과 추천은 합성 표본입니다. 공식 비교과는 출처를 제공하며 신청 일정은 확인이 필요합니다.</p>}
    <section className="quiz-card quiz-stack">
      <h3>보완할 역량</h3>
      <fieldset><legend>내가 보완하고 싶은 역량</legend>
        <div className="recommendation-tags">{skills.map((tag) => <label key={tag}>
          <input type="checkbox" checked={direct.includes(tag)} onChange={() =>
            setDirect((previous) => previous.includes(tag) ? previous.filter((item) => item !== tag) : [...previous, tag])} />
          {skillLabels[tag]}</label>)}</div>
      </fieldset>
      <p>직접 입력 · {direct.length ? skillNames(direct) : "선택 없음"}</p>
      <p>이력 기반 추정 · {inferred.length ? skillNames(inferred) : "보완을 추정할 근거가 부족합니다."}</p>
      <details><summary>이력 요약 추가</summary>
        <HistoryForm onAdd={(item) => setHistory((items) => items.some((old) => old.label === item.label &&
          old.tag === item.tag && old.type === item.type && old.level === item.level) ? items : [...items, item])} />
      </details>
      {!!combinedHistory.length && <ul>{combinedHistory.map((item, index) => <li key={index}>
        {historyTypes[item.type]} · {item.label} · {skillLabels[item.tag]} · {item.level === "demonstrated" ? "활용 경험" : "추가 연습 필요"}
      </li>)}</ul>}
    </section>

    <section className="quiz-card quiz-stack">
      <h3>진로 후보</h3>
      <p className="hint">저장한 목표·관심 분야·활동과 연결한 탐색 후보입니다. 채용 적합성이나 취업을 보장하지 않습니다.</p>
      {(data.careerContext?.goal || data.careerContext?.interests.length) ? <p>반영한 관심·목표 · {[data.careerContext.goal,...data.careerContext.interests].filter(Boolean).join(" · ")}</p> : null}
      {!roles.length && <p role="status">입력한 관심 분야에 연결된 진로 후보가 아직 없습니다. 관련 없는 직무로 대체하지 않습니다. 관심 분야를 구체화하거나 다른 분야를 탐색해보세요.</p>}
      <label>관심 분야<select value={interest} onChange={(event) => setInterest(event.target.value)}>
        <option value="">아직 없음</option>
        {[...new Set(careers.map(role=>role.interest))].map(value=><option key={value}>{value}</option>)}
      </select></label>
      <div className="recommendation-grid">{roles.map((role) => <article key={role.id} className="quiz-card quiz-stack">
        <h4>{role.title}</h4><p>{role.reason}</p>
        <p>{role.reasons.join(" · ") || "개인화 근거가 부족해 탐색 후보로 표시합니다."}</p>
        <button type="button" aria-pressed={goal === role.title} onClick={() => {
          invalidatePreview();
          setGoal((value) => value === role.title ? undefined : role.title);
        }}>{role.title} 목표 후보 선택</button>
      </article>)}</div>
      {goal && <p role="status">미리보기 목표 · {goal}</p>}
    </section>

    {data.historyNotice && <p className="notice" role="note">{data.historyNotice}</p>}
    <label className="quiz-picker">교양·비교과 역량 필터<select value={filter} onChange={(event) => setFilter(event.target.value as Skill | "")}>
      <option value="">모든 역량</option>
      {skills.map((tag) => <option key={tag} value={tag}>{skillLabels[tag]}</option>)}
    </select></label>

    {(["major", "general"] as const).map((kind) => {
      const courses = visibleCourses.filter((course) => course.kind === kind);
      return <section className="quiz-card quiz-stack" key={kind}>
        <h3>{kind === "major" ? "전공 추천" : "교양 추천"}</h3>
        {!courses.length && <p role="status">조건에 맞는 교과 후보가 없습니다.</p>}
        <div className="recommendation-grid">{courses.map((course) => <article className="quiz-card quiz-stack" key={course.id}>
          <h4>{course.title}</h4><p>과목코드 {course.courseId}</p><p>{course.term} · {course.source.kind === "synthetic" ? "합성 · " : ""}{offeringLabels[displayOffering(course)]}</p>
          <p>{course.reason}</p><p>{skillNames(course.tags)}</p><Evidence source={course.source} />
          <RelatedGraduationArea ruleId={course.ruleId} panel={panel} />
          {client && <CourseSyllabus client={client} studentId={profile.studentId} courseId={course.courseId} term={course.term} />}
          <button type="button" aria-pressed={isChosen(kind, course.id)} onClick={() => toggle({
            kind, id: course.id, title: course.title, courseId: course.courseId, sourceKind: course.source.kind,
            offeredTerm: course.term, offering: displayOffering(course),
          })}>{course.title} 선택</button>
        </article>)}</div>
      </section>;
    })}

    <section className="quiz-card quiz-stack">
      <h3>비교과 추천</h3>
      {!visiblePrograms.length && <p role="status">조건에 맞는 비교과 후보가 없습니다.</p>}
      <div className="recommendation-grid">{visiblePrograms.map(({ program, status, input, estimated, related, score }) =>
        <article className="quiz-card quiz-stack" key={program.id}>
          <h4>{program.title}</h4><p>{program.organizer} · {program.source.kind === "synthetic" ? "합성 시연" : "공식 안내"}</p>
          <p>{statuses[status]}{program.application && <> · <time dateTime={program.application.opensAt}>{formatDate(program.application.opensAt)}</time>
            {" ~ "}<time dateTime={program.application.closesAt}>{formatDate(program.application.closesAt)}</time></>}</p>
          <p>대상 · {program.eligibility === "all" ? "전체" : program.eligibility === "unknown" ? "공고에서 확인" : program.eligibility.trackIds.join(", ")}</p>
          <p>{skillNames(program.tags)}</p>
          {input.length > 0 && <p>직접 입력과 일치 · {skillNames(input)}</p>}
          {estimated.length > 0 && <p>이력에서 추정 · {skillNames(estimated)}</p>}
          {related.length > 0 && <p>관심·트랙·목표와 연결 · {skillNames(related)}</p>}
          {!score && <p>개인화 근거가 부족합니다.</p>}
          <Evidence source={program.source} />
          <button type="button" aria-pressed={isChosen("program", program.id)} disabled={status === "closed" || status === "ineligible"}
            onClick={() => toggle({ kind: "program", id: program.id, title: program.title, sourceKind: program.source.kind })}>{program.title} 탐색 후보 선택</button>
        </article>)}</div>
    </section>

    <section className="quiz-card quiz-stack"><h3>졸업 잔여 요약</h3>
      {panel ? <GraduationAreas panel={panel} retry={retry} /> : data.graduation === null ? <p>졸업 잔여 자료를 확인할 수 없습니다.</p>
        : data.graduation.length === 0 ? <p>표시할 잔여 영역이 없습니다.</p> : <ul>{data.graduation.map((rule) => <li key={rule.ruleId}>
          <strong>{rule.area}</strong> · {rule.status} · {rule.remainingCredits === null ? "잔여 수량 미제공" : `잔여 ${rule.remainingCredits}학점`}
          <p>{rule.explanation}</p>{rule.source && <Evidence source={rule.source} />}
        </li>)}</ul>}
    </section>

    <section className="quiz-card quiz-stack" aria-label="계획 미리보기">
      <h3>계획 미리보기</h3>
      <button type="button" disabled={!selected.length && !goal} onClick={() => {
        setPreview({ studentId: profile.studentId, term: demoTerm, goal: effectiveGoal, items: selected });
        setConfirmed(false);
      }}>선택 항목 미리보기</button>
      {preview && <>
        <p>{preview.term} 계획 후보 · 목표 {preview.goal || "미정"}</p>
        <ul>{preview.items.map((item) => <li key={`${item.kind}:${item.id}`}>{item.title}
          {item.offering === "past" && " · 과거 개설 참고"}
          {item.offering === "unverified" && " · 개설 미확인"}
          {item.sourceKind === "synthetic" && " · 합성 표본"}</li>)}</ul>
        <div className="quiz-actions">
          <button type="button" disabled={confirmed} onClick={() => {
            onConfirmPreview?.(preview);
            setConfirmed(true);
          }}>미리보기 확인</button>
          <button type="button" onClick={invalidatePreview}>미리보기 닫기</button>
        </div>
        {confirmed && <p role="status">{onConfirmPreview ? "확인한 후보를 계획 화면에 전달했습니다." : "이 화면에서 미리보기를 확인했습니다. 서버 로드맵에는 저장되지 않았습니다."}</p>}
      </>}
    </section>
  </>;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" }).format(new Date(value));
}

function Evidence({ source }: { source: Source }) {
  const url = evidenceUrl(source);
  return <details><summary>근거 보기</summary>
    <p>{source.label} · 확인 {source.checkedOn}</p>
    {url && <a href={url} target="_blank" rel="noreferrer">출처 열기 (새 탭)</a>}
  </details>;
}

function HistoryForm({ onAdd }: { onAdd: (history: HistorySignal) => void }) {
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const label = String(data.get("note") ?? "").trim();
    if (!label) return;
    onAdd({ label, type: data.get("kind") as HistorySignal["type"], tag: data.get("skill") as Skill,
      level: data.get("level") as HistorySignal["level"] });
    form.reset();
  }
  return <form className="quiz-stack" onSubmit={add}>
    <label>이력 유형<select name="kind">{Object.entries(historyTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label>활동 요약<input name="note" required maxLength={100} /></label>
    <label>관련 역량<select name="skill">{skills.map((tag) => <option key={tag} value={tag}>{skillLabels[tag]}</option>)}</select></label>
    <label>이력에서 확인한 내용<select name="level"><option value="needs-practice">추가 연습 필요</option>
      <option value="demonstrated">활용 경험</option></select></label>
    <button type="submit">요약 추가</button>
  </form>;
}
