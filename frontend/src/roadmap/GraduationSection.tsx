import { Fragment, useState } from "react";
import { ErrorNotice } from "../components/ErrorNotice";
import { canEditAcademics } from "../session/academics";
import { useAcademicsKey, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { AcademicsForm } from "./AcademicsForm";
import { safeSourceUrl, SourceBadge } from "./labels";
import type { Graduation, GraduationArea, Roadmap } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

const statusLabels: Record<string, string> = { met: "충족", missing: "부족", needs_review: "확인 필요" };
const exceptionLabels: Record<string, string> = { standard: "예외 없음", approved_substitution: "대체인정 승인" };
const units: Record<string, string> = { credits: "학점", points: "pt", course: "과목", evidence: "건" };
const amount = (value: number | null, metric: string | null) => (value === null ? "확인 필요" : `${value}${units[metric ?? ""] ?? ""}`);

const NO_CHOICES: NonNullable<Graduation["trackChoices"]> = [];

/** 숫자가 하나도 확인되지 않은 영역. 같은 말('확인 필요')을 칸마다 되풀이하지 않고 판정 하나로 보여 준다. */
const unknown = ({ minimum, confirmed, remaining, projected, projectedRemaining }: GraduationArea) =>
  [minimum, confirmed, remaining, projected, projectedRemaining].every((value) => value === null);

/**
 * 졸업 점검 (W2-GH-02). 판정과 숫자는 서버(선한 졸업 도메인)가 정하고, 화면은 이유·출처와 함께 그대로 보여 준다.
 * 확인되지 않은 숫자를 0이나 충족으로 바꾸지 않는다. 이 기능이 없는 서버에서는 아무것도 보여 주지 않는다.
 */
export function GraduationSection({ student, roadmap }: { student: Student; roadmap: Roadmap | null }) {
  const roadmapApi = useRoadmapApi();
  const result = useSessionResource((signal) => roadmapApi.graduation(roadmap?.roadmapId ?? null, signal), [roadmap?.roadmapId, roadmap?.version, useAcademicsKey()]);
  // 다시 점검하는 동안에도 적던 양식과 저장 알림이 사라지지 않게 마지막 선택지를 둔다.
  const [choices, setChoices] = useState<Graduation["trackChoices"] | null>(null);
  const latest = result.status === "ready" ? (result.value?.trackChoices ?? NO_CHOICES) : choices;
  if (latest !== choices) setChoices(latest);
  if (result.status === "ready" && result.value === null) return null;
  return (
    <section aria-labelledby="graduation-heading">
      <h2 id="graduation-heading">졸업 점검</h2>
      {(result.status === "idle" || result.status === "loading") && <p role="status">졸업 요건을 점검하는 중…</p>}
      {result.status === "error" && <ErrorNotice title="졸업 요건을 점검하지 못했습니다" error={result.error} onRetry={result.reload} />}
      {latest && canEditAcademics(student) && <AcademicsForm student={student} choices={latest} />}
      {result.status === "ready" && result.value && <GraduationView graduation={result.value} student={student} />}
    </section>
  );
}

function GraduationView({ graduation, student }: { graduation: Graduation; student: Student }) {
  const { basis, areas, missingRequirements, pendingRecognitionCourseCodes } = graduation;
  return (
    <div data-testid="graduation" data-status={graduation.status}>
      <p className="hint">
        이력 저장본 {basis.historyVersion}
        {basis.roadmapVersion === null ? "만으로 점검했습니다(로드맵 없음)." : `과 로드맵 저장본 ${basis.roadmapVersion} 기준입니다.`} 점검에 쓴 학적: {profileText(student)}.
        {areas.some((area) => area.sourceStatus === "synthetic") && " '합성' 규칙은 시연용이며 실제 졸업 요건이 아닙니다."}
      </p>
      {graduation.status === "modeled_requirements_met" && (
        <p data-testid="graduation-modeled">계산한 항목을 모두 충족했습니다. 여기서 계산하지 않는 요건이 있어 졸업 가능 여부는 학과에 확인해야 합니다.</p>
      )}
      {missingRequirements.length > 0 && (
        <p data-testid="missing-required">
          아직 이수하지도 계획하지도 않은 필수 과목:{" "}
          <strong>{missingRequirements.map((need) => `${need.courseTitle ?? need.courseCode} (${need.courseCode})`).join(", ")}</strong>
          {missingRequirements.some((need) => need.sourceStatus === "needs_review") && ". 공식 교육과정과 최근 시간표의 전공필수로 찾은 것이라, 모두 들어야 하는지와 내 학번의 지정 과목인지는 학과 이수표에서 확인하세요."}
        </p>
      )}
      {pendingRecognitionCourseCodes.length > 0 && <p>인정 여부가 확인되지 않아 확정에 넣지 않은 과목: {pendingRecognitionCourseCodes.join(", ")}</p>}
      <table className="row-table">
        <thead>
          <tr>
            <th scope="col">영역</th>
            <th scope="col">판정</th>
            <th scope="col">기준</th>
            <th scope="col">확정</th>
            <th scope="col">확정 잔여</th>
            <th scope="col">계획 포함 예상</th>
            <th scope="col">예상 잔여</th>
            <th scope="col">이유·출처</th>
          </tr>
        </thead>
        <tbody>
          {areas.map((area) => (
            <tr key={area.areaId} data-area={area.areaId} data-status={area.status} data-unknown={unknown(area)}>
              <td className="row-name">{area.label}</td>
              <td className="row-edit">
                <strong>{statusLabels[area.status] ?? area.status}</strong>
              </td>
              <td data-label="기준">{amount(area.minimum, area.metric)}</td>
              <td data-label="확정">{amount(area.confirmed, area.metric)}</td>
              <td data-label="확정 잔여">{amount(area.remaining, area.metric)}</td>
              <td data-label="계획 포함 예상">{amount(area.projected, area.metric)}</td>
              <td data-label="예상 잔여">{amount(area.projectedRemaining, area.metric)}</td>
              <td className="row-note">
                {area.reason}
                <RuleSource area={area} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RuleSource({ area }: { area: GraduationArea }) {
  const links = area.sources.map(safeSourceUrl).filter((url) => url !== null);
  return (
    <p className="subtle">
      출처: <SourceBadge status={area.sourceStatus} /> {area.ruleId ? <code>{area.ruleId}</code> : "적용할 규칙을 아직 정하지 못했습니다."}
      {links.map((url) => (
        <Fragment key={url}>
          {" "}
          <a href={url} target="_blank" rel="noreferrer">
            공식 안내 열기
          </a>
        </Fragment>
      ))}
    </p>
  );
}

/** 판정이 '확인 필요'인 까닭을 학생이 알 수 있게, 규칙을 고르는 데 쓰는 학적 값과 비어 있는 값을 적는다. */
function profileText({ cohortYear, admissionType, exceptionStatus, graduationMonth }: Student): string {
  const month = typeof graduationMonth === "number" ? String(graduationMonth) : null;
  return [
    cohortYear === null ? "입학연도 미확인" : `${cohortYear}학번`,
    { freshman: "신입", transfer: "편입" }[String(admissionType)] ?? "신입·편입 구분 미확인",
    typeof exceptionStatus === "string" ? (exceptionLabels[exceptionStatus] ?? `예외 ${exceptionStatus}`) : "대체인정 등 예외 여부 미확인",
    month ? `졸업 예정 ${month.slice(0, 4)}-${month.slice(4)}` : "졸업 예정 미확인",
  ].join(", ");
}
