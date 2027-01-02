import { historyStatuses } from "../../history/records";
import { courseCategories, credits } from "../../roadmap/labels";
import { curriculumText } from "../../roadmap/offering";
import { termName } from "../../roadmap/terms";
import { CandidateRow } from "./CandidateRow";
import { evidenceUrl, offeringLabels, skillLabels, type CourseCandidate, type PlanCandidate, type Program, type Skill, type Source } from "./model";

/** 역량을 준비했다고, 또는 계획에 있다고 본 근거. 서버가 내 이력과 대표 계획에서 찾는다. */
type NeedEvidence = { kind: "course" | "activity"; title: string; term: string | null; state: "completed" | "registered" | "planned" };
type FillCourse = Pick<CourseCandidate, "id" | "courseId" | "title" | "kind" | "offering"> & {
  /** 시간표에 나온 학기. 교육과정에만 있는 과목이면 null. */
  term: string | null;
  category: string | null;
  credits: number;
  curriculumTerms: string[];
  source: Source | null;
};
type Need = { ability: string; state: "ready" | "planned" | "missing"; evidence: readonly NeedEvidence[]; courses: readonly FillCourse[]; programs: readonly Program[] };
export type Career = {
  id: string; title: string; description: string; reason: string; evidenceIds: readonly string[]; skills: readonly Skill[]; nextStep: string;
  needs: readonly Need[]; portfolio: string;
  /** 이 직무를 공식 진로로 적은 트랙. slot은 내 트랙일 때만 있다. */
  tracks: readonly { name: string; slot: number | null; jobs: readonly string[]; introUrl: string }[];
};
export type CareerSource = { id: string; kind: "goal" | "interest" | "course" | "activity"; text: string };
export type Picking = { items: readonly PlanCandidate[]; toggle(item: PlanCandidate): void };

const kinds = { goal: "목표", interest: "관심 분야", course: "수강·이수 입력", activity: "활동 입력" };
const levels = { demonstrated: "활용 경험", "needs-practice": "추가 연습 필요" };
const groups = [["ready", "준비한 역량"], ["planned", "배우는 중이거나 계획한 역량"], ["missing", "부족한 경험"]] as const;

/** AI에 보낸 글 그대로에서 영문 값만 화면의 말로 바꾼 것. */
const sourceText = ({ kind, text }: CareerSource) =>
  kind === "course" ? text.replace(/ · (\w+)$/, (all, status: string) => (historyStatuses[status] ? ` · ${historyStatuses[status]}` : all))
    : text.replace(/ (\w+) (demonstrated|needs-practice)$/, (all, skill: string, level: keyof typeof levels) => (skill in skillLabels ? ` · ${skillLabels[skill as Skill]} ${levels[level]}` : all));

const evidenceText = ({ kind, title, term, state }: NeedEvidence) =>
  `${title}(${[term && termName(term), state === "planned" ? "계획" : state === "registered" ? "수강 중" : kind === "course" ? "이수" : "활동"].filter(Boolean).join(" ")})`;

const courseLine = (course: FillCourse) =>
  [(course.category && courseCategories[course.category]) ?? "전공", credits(course.credits),
    curriculumText(course) ?? [course.term, offeringLabels[course.offering]].filter(Boolean).join(" ")].join(" · ");

/** 직업 카드. 상태와 채울 것은 서버가 저장된 이력과 계획으로 정하고, AI가 쓴 말은 그렇다고 밝힌다. */
export function CareerCard({ career, sources, madeOn, checkedOn, chosen, onSelect, picks }: {
  career: Career; sources: readonly CareerSource[]; madeOn: string | null; checkedOn: string; chosen: boolean; onSelect(): void; picks: Picking;
}) {
  const fills = career.needs.flatMap((need) => [...need.courses, ...need.programs]);
  const filled = [...new Map(fills.map((fill) => [fill.id, fill])).values()].filter((fill) => fill.source);
  return (
    <CandidateRow title={career.title} line={career.description} labels={["목표로 담기", "목표로 담았어요"]} chosen={chosen} onToggle={onSelect}>
      <p>{career.reason}</p>
      {career.needs.length > 0 && (
        <div className="needs">
          {groups.map(([state, label]) => {
            const needs = career.needs.filter((need) => need.state === state);
            return needs.length > 0 && (
              <section key={state} data-need={state}>
                <h5>{label} <small>{needs.length}개</small></h5>
                <ul>{needs.map((need) => <NeedRow key={need.ability} need={need} career={career.title} picks={picks} />)}</ul>
              </section>
            );
          })}
        </div>
      )}
      <dl className="career-facts">
        {career.portfolio && <div><dt>포트폴리오 예시</dt><dd>{career.portfolio}</dd></div>}
        <div><dt>다음 탐색</dt><dd>{career.nextStep}</dd></div>
        <div><dt>관련 트랙</dt><dd>{career.tracks.map((track) => `${track.name}${track.slot ? "(내 트랙)" : ""}`).join(", ") || "학교 트랙 안내에 같은 이름의 진로가 없습니다."}</dd></div>
      </dl>
      <details>
        <summary>근거와 출처</summary>
        <ul>
          {sources.filter((source) => career.evidenceIds.includes(source.id)).map((source) => <li key={source.id}>{kinds[source.kind]} · {sourceText(source)}</li>)}
          {career.tracks.map((track) => <li key={track.name}>{track.name} 안내의 진로 · {track.jobs.join(", ")} · 확인 {checkedOn} <a href={track.introUrl} target="_blank" rel="noreferrer">안내 열기 (새 탭)</a></li>)}
          {filled.map((fill) => <li key={fill.id}>{fill.title} · {fill.source!.label} · 확인 {fill.source!.checkedOn}
            {evidenceUrl(fill.source!) && <> <a href={evidenceUrl(fill.source!)} target="_blank" rel="noreferrer">출처 열기 (새 탭)</a></>}</li>)}
        </ul>
        <p>직무 설명과 필요한 역량, 포트폴리오 예시는 AI가 {madeOn && `${madeOn}에 `}쓴 제안입니다. 마친 과목이나 활동이 있어도 역량을 갖췄다는 증명은 아니며, 취업을 보장하지 않습니다.</p>
      </details>
    </CandidateRow>
  );
}

function NeedRow({ need, career, picks }: { need: Need; career: string; picks: Picking }) {
  const reason = `'${career}'에 필요한 역량 '${need.ability}'의 부족한 경험을 채우려고 담았습니다.`;
  const fills: [PlanCandidate, string][] = [
    ...need.courses.map((course): [PlanCandidate, string] => [{
      kind: course.kind, id: course.id, title: course.title, courseId: course.courseId, sourceKind: course.source?.kind, offeredTerm: course.term ?? undefined,
      offering: course.offering, reason, source: course.source ?? undefined,
    }, courseLine(course)]),
    ...need.programs.map((program): [PlanCandidate, string] => [
      { kind: "program", id: program.id, title: program.title, sourceKind: program.source.kind, reason, source: program.source }, `비교과 · ${program.organizer}`]),
  ];
  const note = need.evidence.map(evidenceText).join(", ") || (fills.length === 0 && "내 트랙의 과목과 지금 신청하는 비교과에서는 채울 것을 찾지 못했습니다.");
  return (
    <li>
      <b>{need.ability}</b>
      {note && <small>{note}</small>}
      {fills.length > 0 && (
        <ul>{fills.map(([candidate, line]) => {
          // 같은 과목을 위의 추천 목록에서 이미 담았으면 그것을 뺀다.
          const picked = picks.items.find((item) => (candidate.courseId ? item.courseId === candidate.courseId : item.kind === candidate.kind && item.id === candidate.id));
          return <li key={candidate.id}>
            <span>{candidate.title}<small>{line}</small></span>
            <button type="button" aria-pressed={picked !== undefined} aria-label={`${candidate.title} ${picked ? "담았어요" : "담기"}`} onClick={() => picks.toggle(picked ?? candidate)}>{picked ? "담았어요" : "담기"}</button>
          </li>;
        })}</ul>
      )}
    </li>
  );
}
