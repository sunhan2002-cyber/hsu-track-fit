import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { isApiError, STUDENT_CHANGED } from "../api/client";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { credits } from "../roadmap/labels";
import { useAcademicsKey, useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { CheckList, TrackSelect } from "./FindCombos";
import { useLatest, type Basket } from "./TracksWorkspace";
import {
  comboName, kindLabels, MAX_COMBOS, stateLabels, type Combo, type Comparison, type CourseState, type Directory, type MovedCourse, type Side, type TracksApi,
} from "./tracksApi";

/** 추천 결과의 '비교 보기'가 여기로 온다. */
export const COMPARE_ID = "compare-heading";
type Props = { student: Student; directory: Directory; tracksApi: TracksApi; basket: Basket };

/** 지금 조합과 담은 조합을 나란히 놓는다. 남은 학점은 졸업 점검과 같은 기준으로 서버가 계산한 값이다. */
export function CompareCombos({ student, directory, tracksApi, basket }: Props) {
  const { held, tracks, canChange } = directory;
  const now = held.map((track) => track.code).join("-");
  const combos = [...(now ? [now] : []), ...basket.chosen];
  const loaded = useSessionResource(async (signal) => (combos.length ? tracksApi.compare(combos, signal) : null), [combos.join(), useAcademicsKey()]);
  const comparison = useLatest(loaded);
  const [asking, setAsking] = useState<Combo | null>(null);
  const [changed, setChanged] = useState<string | null>(null);

  return (
    <section aria-labelledby={COMPARE_ID}>
      <h2 id={COMPARE_ID}>조합 비교</h2>
      <AddCombo directory={directory} basket={basket} />
      {loaded.status === "error" && <ErrorNotice title="조합을 비교하지 못했습니다" error={loaded.error} onRetry={loaded.reload} />}
      {loaded.status === "loading" && !comparison && <p role="status">조합을 비교하는 중…</p>}
      {combos.length === 0 && <p className="empty-box">위에서 찾은 조합이나 직접 고른 조합을 담으면 학점, 필수 과목, 진로를 나란히 비교합니다.</p>}
      {basket.chosen.length > 0 && (
        <ul className="combo-chosen" aria-label="비교에 담은 조합">
          {basket.chosen.map((combo) => {
            const name = comboName(combo.split("-").map((code) => tracks.find((track) => track.code === code)!));
            return (
              <li key={combo}>
                {name}
                <button type="button" className="link-button" aria-label={`${name} 비교에서 빼기`} onClick={() => basket.toggle(combo)}>
                  빼기
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {comparison && combos.length > 0 && loaded.status !== "error" && (
        <>
          <ComboTable comparison={comparison} onUse={canChange ? setAsking : undefined} />
          <Basis comparison={comparison} />
        </>
      )}
      {asking && (
        <ChangeTracks
          key={asking.combo}
          student={student}
          combo={asking}
          first={!now}
          onCancel={() => setAsking(null)}
          onChanged={() => {
            setAsking(null);
            setChanged(comboName(asking.tracks));
            // 바꾸기 전 조합을 비교에 남겨 두어 바로 견주거나 되돌릴 수 있게 한다.
            basket.replace([...(now ? [now] : []), ...basket.chosen.filter((combo) => combo !== asking.combo)]);
          }}
        />
      )}
      {changed && !asking && (
        <p className="save-notice" role="status">
          앱에서 쓰는 트랙을 {changed} 조합으로 바꿨습니다. <Link to={paths.roadmap}>로드맵</Link>의 졸업 점검과 추천이 새 트랙 기준으로 바뀌었습니다. 학교의 트랙 신청은 따로 해야 합니다.
        </p>
      )}
      {comparison && combos.length > 0 && loaded.status !== "error" && <TrackCards combos={comparison.combos} />}
    </section>
  );
}

/** 추천을 거치지 않고 비교할 조합을 직접 고른다. 제1트랙은 지금 트랙으로 채워 두어 제2트랙만 바꿔 보기 쉽다. */
function AddCombo({ directory: { held, tracks }, basket }: Pick<Props, "directory" | "basket">) {
  const [primary, setPrimary] = useState<string | null>(held[0]?.code ?? null);
  const [secondary, setSecondary] = useState<string | null>(null);
  const combo = `${primary}-${secondary}`;
  const problem = !primary || !secondary ? null
    : primary === secondary ? "제1트랙과 제2트랙은 서로 다른 트랙이어야 합니다."
    : basket.has(combo) ? "이미 비교하고 있는 조합입니다."
    : basket.full ? `한 번에 ${MAX_COMBOS}개까지 비교합니다. 담은 조합을 빼고 다시 담아 주세요.`
    : null;
  return (
    <form
      className="add-item"
      aria-label="비교할 조합 직접 고르기"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!primary || !secondary || problem) return;
        basket.toggle(combo);
        setSecondary(null);
      }}
    >
      <p>
        <b>비교할 조합 직접 고르기</b>
      </p>
      <TrackSelect label="제1트랙" empty="고르세요" value={primary} tracks={tracks} onChange={setPrimary} />
      <TrackSelect label="제2트랙" empty="고르세요" value={secondary} tracks={tracks} onChange={setSecondary} />
      <button type="submit" className="primary" disabled={!primary || !secondary || problem !== null}>
        비교에 담기
      </button>
      {problem && <p className="hint" role="status">{problem}</p>}
    </form>
  );
}

const statusText = { open: "따로 붙은 조건 없음", conditional: "확인할 조건 있음", blocked: "고를 수 없는 조합" } as const;
const short = (name: string) => name.replace(/트랙$/, "");
type Row = [label: string, cell: (combo: Combo) => ReactNode];

function ComboTable({ comparison: { combos }, onUse }: { comparison: Comparison; onUse?(combo: Combo): void }) {
  const others = combos.filter((combo) => !combo.isCurrent);
  const rows: Row[] = [["남은 전공 학점", (combo) => <Remaining combo={combo} />]];
  // 지금 조합이 있을 때만 무엇이 달라지는지 견줄 수 있다.
  if (others.some((combo) => combo.remainingChange !== null)) rows.push(["전공에서 빠지는 과목", (combo) => <Moved combo={combo} courses={combo.lost} />]);
  if (others.some((combo) => combo.gained.length > 0)) rows.push(["새로 전공이 되는 과목", (combo) => <Moved combo={combo} courses={combo.gained} />]);
  rows.push(
    ["선택 조건", (combo) => <Conditions combo={combo} />],
    ["필수 과목", ({ tracks }) => tracks.map((side) => <p key={side.code}>{side.name} {requiredText(side)}</p>)],
    ["두 트랙에 모두 있는 과목", ({ overlap }) => <CourseNames courses={overlap} />],
  );
  if (combos.some((combo) => combo.sharedJobs.length > 0)) rows.push(["함께 준비하는 진로", ({ sharedJobs }) => <Names items={sharedJobs} none="없음" />]);
  if (onUse && others.length > 0) {
    rows.push(["내 트랙", (combo) => combo.isCurrent ? "지금 쓰는 조합입니다." : combo.status === "blocked" ? "고를 수 없습니다."
      : <button type="button" className="small" onClick={() => onUse(combo)}>내 트랙으로 쓰기</button>]);
  }
  return (
    <div className="combo-compare">
      <table data-testid="combo-table">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">항목</span>
            </th>
            {combos.map((combo) => (
              <th key={combo.combo} scope="col">
                {combo.tracks.map((side, index) => (
                  <span key={side.code}>
                    <small>제{index + 1}트랙</small> {side.name}
                  </span>
                ))}
                {combo.isCurrent && <span className="tag">지금 조합</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, cell]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {combos.map((combo) => (
                <td key={combo.combo} data-combo={combo.combo} data-label={combo.tracks.map((side) => short(side.name)).join(" + ") + (combo.isCurrent ? " (지금)" : "")}>
                  <div>{cell(combo)}</div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Remaining({ combo: { remaining, afterPlan, remainingChange, isCurrent, tracks } }: { combo: Combo }) {
  return (
    <>
      <p className="combo-left">
        <b>{remaining}</b>학점
      </p>
      {afterPlan !== remaining && <p className="sub">계획까지 마치면 {credits(afterPlan)}</p>}
      {!isCurrent && remainingChange !== null && (
        <p className="sub">{remainingChange === 0 ? "지금 조합과 같음" : `지금 조합보다 ${credits(Math.abs(remainingChange))} ${remainingChange > 0 ? "많음" : "적음"}`}</p>
      )}
      {tracks.map((side) => <TrackMeter key={side.code} side={side} />)}
    </>
  );
}

function TrackMeter({ side: { name, minimum, completed, planned, areas } }: { side: Side }) {
  const width = (value: number) => ({ width: `${Math.min(100, (value / minimum) * 100)}%` });
  return (
    <div className="track-meter">
      <p>
        {name} <b>{completed}</b>/{credits(minimum)}
      </p>
      <div className="meter" role="img" aria-label={`${name} 기준 ${credits(minimum)} 가운데 들은 과목 ${credits(completed)}, 계획한 과목 ${credits(planned)}`}>
        {completed > 0 && <i style={width(completed)} />}
        {planned > 0 && <i data-kind="planned" style={width(planned)} />}
      </div>
      <small>{areas.filter((area) => area.minimum !== null).map((area) => `${area.label} ${area.completed + area.planned}/${area.minimum}`).join(" · ")}</small>
    </div>
  );
}

function Moved({ combo, courses }: { combo: Combo; courses: readonly MovedCourse[] }) {
  if (combo.isCurrent) return <span className="sub">기준</span>;
  return <CourseNames courses={courses.map((course) => ({ ...course, state: course.status }))} />;
}

type NamedCourse = { code: string | null; title: string; state: CourseState };

/** 과목 수와 학점을 먼저 적고 이름은 펼쳐 본다. 세 개까지는 바로 보인다. */
function CourseNames({ courses }: { courses: readonly (NamedCourse & { credits: number | null })[] }) {
  if (courses.length === 0) return <span className="sub">없음</span>;
  const head = `${courses.length}과목 · ${credits(courses.reduce((sum, course) => sum + (course.credits ?? 0), 0))}`;
  return courses.length <= 3 ? (
    <>
      <p>{head}</p>
      <CourseList courses={courses} />
    </>
  ) : (
    <details>
      <summary>{head}</summary>
      <CourseList courses={courses} />
    </details>
  );
}

const CourseList = ({ courses }: { courses: readonly NamedCourse[] }) => (
  <ul className="combo-courses">
    {courses.map((course) => (
      <li key={course.code ?? course.title}>
        {course.title} <small data-state={course.state}>{stateLabels[course.state]}</small>
      </li>
    ))}
  </ul>
);

const requiredText = ({ required }: Side) => {
  const count = (state: CourseState) => required.filter((course) => course.state === state).length;
  if (required.length === 0) return "공개된 자료 없음";
  return `${required.length}과목 중 ${count("completed")}과목 들음${count("planned") > 0 ? `, ${count("planned")}과목 계획` : ""}`;
};

function Conditions({ combo }: { combo: Combo }) {
  const main = combo.checks.filter((check) => check.level !== "info");
  const notes = combo.checks.filter((check) => check.level === "info");
  return (
    <>
      <p data-status={combo.status}>
        <b>{combo.isCurrent ? "지금 쓰는 조합" : statusText[combo.status]}</b>
      </p>
      <p className="sub">{kindLabels[combo.kind]}</p>
      {main.length > 0 && <CheckList checks={main} />}
      {notes.length > 0 && (
        <details>
          <summary>참고 {notes.length}개</summary>
          <CheckList checks={notes} />
        </details>
      )}
    </>
  );
}

/** 앞의 몇 개만 보이고 나머지는 접어 둔다. */
function Names({ items, none = "공개된 자료 없음", limit = 4 }: { items: readonly string[]; none?: string; limit?: number }) {
  const rest = items.slice(limit);
  if (items.length === 0) return <span className="sub">{none}</span>;
  return (
    <>
      <p>{items.slice(0, limit).join(", ")}</p>
      {rest.length > 0 && (
        <details>
          <summary>{rest.length}개 더 보기</summary>
          <p>{rest.join(", ")}</p>
        </details>
      )}
    </>
  );
}

/** 비교하는 조합에 들어 있는 트랙. 여러 조합에 겹쳐 들어 있어도 한 번만 보여 준다. */
function TrackCards({ combos }: { combos: readonly Combo[] }) {
  const sides = [...new Map(combos.flatMap((combo) => combo.tracks).map((side) => [side.code, side])).values()];
  return (
    <section aria-labelledby="compare-tracks">
      <h3 id="compare-tracks">트랙마다 무엇을 배우나요?</h3>
      <div className="area-list track-cards">
        {sides.map((side) => (
          <article key={side.code} data-track={side.code}>
            <h4>{side.name}</h4>
            <small>{side.college}</small>
            <dl>
              <dt>진로</dt>
              <dd><Names items={side.jobs} /></dd>
              <dt>역량</dt>
              <dd><Names items={side.skills} /></dd>
              <dt>자격증</dt>
              <dd><Names items={side.certificates} /></dd>
              <dt>필수 과목</dt>
              <dd>
                {side.required.length === 0 ? <span className="sub">공개된 자료 없음</span> : (
                  <details>
                    <summary>{requiredText(side)}</summary>
                    <CourseList courses={side.required} />
                  </details>
                )}
                {side.curriculum === "none" && <small>학교 누리집에 과목 표가 없어 공개된 과목 이름과 2026-2학기 시간표로 비교했습니다.</small>}
              </dd>
            </dl>
            <SchoolLinks side={side} />
          </article>
        ))}
      </div>
    </section>
  );
}

function SchoolLinks({ side: { name, introUrl, curriculumUrl, certificationUrl } }: { side: Side }) {
  const links = [["소개", introUrl], ["교육과정", curriculumUrl], ["졸업인증", certificationUrl]] as const;
  return (
    <p>
      학교 안내{" "}
      {links.map(([label, url]) => url && (
        <a key={label} href={url} target="_blank" rel="noreferrer" aria-label={`${name} ${label} (새 탭)`}>
          {label}
        </a>
      ))}
    </p>
  );
}

function Basis({ comparison: { basis } }: { comparison: Comparison }) {
  return (
    <>
      <p className="plan-legend">
        <span><i /> 들은 과목</span>
        <span><i data-kind="planned" /> 수강 중이거나 계획한 과목</span>
      </p>
      <p className="hint">
        {basis.courses === 0 ? "내 이력에 이수 과목이 없어 전공을 처음부터 듣는 것으로" : `내 이력의 이수 과목 ${basis.courses}개${basis.roadmapVersion === null ? "만으로" : "와 로드맵의 계획으로"}`} 계산했습니다. 한 과목은 한 트랙에만 세고, 두 트랙에 모두 되는 과목은 학점이 더 모자란 쪽에 셉니다.
        {basis.uncheckedCredits > 0 && ` 인정 여부를 확인하지 않은 전공 ${credits(basis.uncheckedCredits)}도 들은 과목으로 셌습니다.`}
        {basis.cohortYear === null && " 입학 연도가 비어 있어 2017학번 이후 기준으로 계산했습니다."}
      </p>
    </>
  );
}

/** 저장하기 전에 무엇이 바뀌고 무엇이 그대로인지 알린다. 학교 신청이 아니라는 점을 먼저 적는다. */
function ChangeTracks({ student, combo, first, onCancel, onChanged }: { student: Student; combo: Combo; first: boolean; onCancel(): void; onChanged(): void }) {
  const { sessionApi, replaceStudent, epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);

  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const next = await sessionApi.changeTracks(student.studentId, combo.tracks[0].code, combo.tracks[1].code);
      if (!isCurrentEpoch(epoch)) return;
      replaceStudent(next);
      onChanged();
    } catch (e) {
      if (!isCurrentEpoch(epoch)) return;
      setError(e);
      if (isApiError(e, STUDENT_CHANGED)) verifyWithServer();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="confirm-box" ref={box} tabIndex={-1} role="group" aria-label="내 트랙 바꾸기 확인">
      <h3>앱에서 쓰는 트랙을 {comboName(combo.tracks)} 조합으로 {first ? "정할까요?" : "바꿀까요?"}</h3>
      <ul>
        <li>학교에 트랙을 신청하거나 바꾸는 것이 아닙니다. 신청은 학교가 정한 기간에 종합정보시스템에서 해야 합니다.</li>
        <li>졸업 점검과 추천, 과목 찾기가 이 조합을 기준으로 바뀝니다. 이력과 로드맵에 넣은 과목은 그대로 남습니다.</li>
        {!first && <li>이력에 제1트랙이나 제2트랙으로 적어 둔 과목은 바꾸기 전 트랙의 과목으로 계속 계산합니다.</li>}
      </ul>
      {error !== null && <ErrorNotice title="트랙을 바꾸지 못했습니다" error={error} />}
      <button type="button" className="primary" disabled={saving} onClick={save}>
        {saving ? "저장하는 중…" : first ? "이 조합으로 정하기" : "이 조합으로 바꾸기"}
      </button>
      <button type="button" disabled={saving} onClick={onCancel}>
        취소
      </button>
    </div>
  );
}
