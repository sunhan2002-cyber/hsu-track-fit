import { Link } from "react-router";
import { paths } from "../app/paths";
import { CompareTable, type CompareRow } from "../components/CompareTable";
import { courseCategories } from "../roadmap/labels";
import { Remaining } from "../tracks/CompareCombos";
import { CheckList } from "../tracks/FindCombos";
import { comboStatus } from "../tracks/tracksApi";
import type { TrackOption } from "./reviewApi";

const told = ({ mood }: TrackOption) => mood.good.length + mood.bad.length > 0;
const rowsOf = (options: readonly TrackOption[]): CompareRow<TrackOption>[] => [
  ["남은 전공 학점", (option) => (
    <Remaining combo={option}>
      <p className="sub">
        제2트랙에서 들은 학점 {option.completed}
        {option.required.length > 0 && ` · 남은 전공필수 ${option.required.length}과목`}
      </p>
    </Remaining>
  )],
  ...(options.some(told) ? [["소감", (option) => <Mood option={option} />] satisfies CompareRow<TrackOption>] : []),
  ["먼저 볼 과목", (option) => <Next option={option} />],
  ["관심과 맞는 점", ({ reasons }) => (reasons.length > 0 ? reasons.map(({ label, text }) => <p key={label}><span className="sub">{label}</span> {text}</p>) : <span className="sub">목표와 관심에 바로 이어지는 항목 없음</span>)],
  ["선택 조건", ({ isCurrent, status, checks }) => (
    <>
      <p data-status={status}>{isCurrent ? "지금 쓰는 조합" : comboStatus[status]}</p>
      {checks.length > 0 && <CheckList checks={checks} />}
    </>
  )],
];

/** 지금 조합을 이어 가는 안과 제2트랙만 바꾸는 안. 어느 쪽을 고르라고 하지 않는다. */
export function TrackOptions({ options }: { options: readonly TrackOption[] | null }) {
  if (options === null) {
    return (
      <section aria-labelledby="review-options">
        <h2 id="review-options">트랙 이어 가기와 바꾸기</h2>
        <p className="empty-box">
          아직 두 트랙을 정하지 않아 비교할 조합이 없습니다. <Link to={paths.tracks}>트랙 조합</Link>에서 먼저 찾아보세요.
        </p>
      </section>
    );
  }
  const others = options.filter((option) => !option.isCurrent);
  const query = new URLSearchParams(others.map(({ combo }) => ["combo", combo]));
  return (
    <section aria-labelledby="review-options">
      <h2 id="review-options">트랙 이어 가기와 바꾸기</h2>
      <p className="sub">
        {others.length > 0
          ? "지금 제2트랙을 이어 갈 때와 바꿀 때를 나란히 놓았습니다. 목표와 관심, 소감에 가깝거나 이미 들은 과목이 있는 트랙을 골랐습니다."
          : "목표와 관심, 소감, 들은 과목에 가까운 다른 제2트랙은 찾지 못했습니다."}
      </p>
      <CompareTable
        testId="review-options"
        rows={rowsOf(options)}
        columns={options.map((option) => ({
          id: option.combo,
          label: option.secondary.name + (option.isCurrent ? " (지금)" : ""),
          value: option,
          head: (
            <>
              <span>{option.secondary.name}</span>
              {option.isCurrent && <span className="tag">지금 조합</span>}
            </>
          ),
        }))}
      />
      <Link className="button" to={others.length > 0 ? `${paths.tracks}?${query}` : paths.tracks}>
        {others.length > 0 ? "트랙 조합에서 자세히 비교" : "다른 트랙 조합 찾아보기"}
      </Link>
      <p className="hint">바꾸라고 권하는 것이 아닙니다. 트랙을 바꾸려면 학교가 정한 기간에 따로 신청해야 하며, 여기의 비교는 선발 결과를 뜻하지 않습니다.</p>
    </section>
  );
}

function Mood({ option }: { option: TrackOption }) {
  const { mood } = option;
  if (!told(option)) return <span className="sub">이 트랙 과목의 소감 없음</span>;
  return (
    <>
      {mood.good.length > 0 && <p><span className="sub">잘 맞음</span> {mood.good.join(", ")}</p>}
      {mood.bad.length > 0 && <p><span className="sub">맞지 않음</span> {mood.bad.join(", ")}</p>}
    </>
  );
}

function Next({ option: { next } }: { option: TrackOption }) {
  if (next.length === 0) return <span className="sub">공개된 자료 없음</span>;
  return (
    <ul className="ranks">
      {next.map(({ title, category, notes }) => (
        <li key={title}>
          <b>{title}</b> <span>{courseCategories[category] ?? category}</span>
          {notes.length > 0 && <small>{notes.join(" · ")}</small>}
        </li>
      ))}
    </ul>
  );
}
