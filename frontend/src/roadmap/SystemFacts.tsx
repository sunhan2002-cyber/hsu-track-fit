import { safeSourceUrl } from "./labels";
import type { SchoolSystem, SchoolSystems } from "./roadmapApi";

/** 학사제도의 대상, 학점, 신청. 학교 안내를 옮긴 사실이며, 이 학생이 신청할 수 있는지는 판정하지 않는다. */
export function SystemFacts({ system: { about, who, amount, apply, url }, checkedOn }: { system: SchoolSystem; checkedOn: SchoolSystems["checkedOn"] }) {
  const link = safeSourceUrl(url);
  return (
    <div className="system-facts">
      <p>{about}</p>
      <dl className="facts">
        <dt>대상</dt>
        <dd>{who}</dd>
        {amount && (
          <>
            <dt>학점·기간</dt>
            <dd>{amount}</dd>
          </>
        )}
        <dt>신청</dt>
        <dd>{apply}</dd>
      </dl>
      <p className="hint">
        {link && (
          <>
            <a href={link} target="_blank" rel="noreferrer">
              학교 안내
            </a>
            를{" "}
          </>
        )}
        {checkedOn}에 확인한 내용입니다. 신청할 수 있는지는 앱이 판정하지 않습니다.
      </p>
    </div>
  );
}
