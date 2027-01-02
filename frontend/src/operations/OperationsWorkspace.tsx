import { useState } from "react";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { Bars } from "../portfolio/Bars";
import { termName } from "../roadmap/terms";
import { useSession, useSessionResource } from "../session/SessionProvider";
import { Columns } from "./Columns";
import { getOperations, tables, type Operations, type OperationsTerm, type Tally } from "./operationsApi";

const count = (value: number, unit = "명") => `${value.toLocaleString("ko-KR")}${unit}`;
/** 반올림한 백분율. 0%나 몇 %뿐인 일을 두드러지게 적지 않으려고 아래에서 몫의 크기를 먼저 본다. */
const share = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;
/** 날짜만 있는 값(2027-03-08)은 세계 표준시 0시로 읽히므로 그 시간대로 적어야 날이 밀리지 않는다. */
const day = (value: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ko-KR", { timeZone: "UTC", ...options }).format(new Date(value));
const longDay = (value: string) => day(value, { month: "long", day: "numeric", weekday: "long" });
const shortDay = (value: string) => `${Number(value.slice(5, 7))}/${Number(value.slice(8))}`;
const tallies = (rows: readonly Tally[]) => rows.map(({ name, people }) => ({ name, values: [people], total: count(people) }));

/** 운영 현황: 학생들의 로드맵과 사용을 모아 센 것과 표. 시연에서는 가상 학생의 기록으로 같은 화면을 보여 준다. */
export function OperationsWorkspace() {
  const { api } = useSession();
  const loaded = useSessionResource((signal) => getOperations(api, signal));
  if (loaded.status === "error") return <ErrorNotice title="운영 현황을 불러오지 못했습니다" error={loaded.error} onRetry={loaded.reload} />;
  if (loaded.status !== "ready") return <p role="status">학생들의 기록을 세는 중…</p>;
  return <Board found={loaded.value} />;
}

function Board({ found }: { found: Operations }) {
  const { sample, asOf, people, planned, lately, used } = found;
  useHeadline(planned > 0 ? `${sample ? "가상 " : ""}학생 ${count(people)} 가운데 ${count(planned)}이 로드맵을 만들었어요` : "아직 로드맵을 만든 학생이 없어요");
  return (
    <>
      {sample ? (
        <p className="notice" role="note">
          <b>시연용 예시입니다.</b> 가상 학생 {count(people)}의 기록을 {day(asOf, { dateStyle: "long" })}에 보는 것처럼 꾸몄습니다. 실제 학생의 기록은 들어 있지 않습니다.
        </p>
      ) : (
        <p className="sub">{day(asOf, { dateStyle: "long" })} 기준입니다. 누구의 기록인지는 나오지 않고, 다섯 명이 안 되는 묶음은 보여 주지 않습니다.</p>
      )}
      <dl className="point-tiles" data-testid="operations-tiles">
        {[
          ["로드맵을 만든 학생", share(planned, people)],
          ["최근 30일에 로드맵을 저장한 학생", count(lately)],
          ["최근 30일에 앱을 쓴 학생", count(used)],
        ].map(([label, value], index) => (
          <div key={label} className={index === 0 ? "main" : undefined}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <MakingSection {...found} />
      {found.terms.length > 0 && <TermsSection terms={found.terms} />}
      {found.combos.length + found.goals.length > 0 && (
        <section aria-labelledby="ops-wishes">
          <h2 id="ops-wishes">학생들이 고른 길</h2>
          <div className="figures">
            {found.combos.length > 0 && <Bars label="많이 고른 트랙 조합" rows={tallies(found.combos)} />}
            {found.goals.length > 0 && <Bars label="많이 적은 희망 진로" rows={tallies(found.goals)} />}
          </div>
        </section>
      )}
      <UsageSection {...found} />
      {found.gaps.length > 0 && (
        <section aria-labelledby="ops-gaps">
          <h2 id="ops-gaps">채워야 할 학사 자료</h2>
          <p className="sub">졸업 기준이 아직 없어 졸업 점검이 ‘확인 필요’로 나오는 학생입니다. 학교 기준을 확인해 자료에 넣으면 점검할 수 있습니다.</p>
          <Bars label="졸업 기준이 없는 학생" rows={tallies(found.gaps)} />
        </section>
      )}
      <section aria-labelledby="ops-tables">
        <h2 id="ops-tables">표로 내려받기</h2>
        <ul className="marks">
          <li>
            <div className="row-text">
              <b>로드맵 표</b>
              <small>대표 계획에 담은 과목이 한 줄씩 들어 있습니다. 이름, 아이디, 학번, 성적은 없고 학생 번호는 내려받을 때마다 바뀝니다.</small>
            </div>
            <a className="button" href={tables.roadmaps} download>
              로드맵 표 받기
            </a>
          </li>
          <li>
            <div className="row-text">
              <b>사용 기록 표</b>
              <small>날짜마다 화면마다 쓴 학생 수입니다.</small>
            </div>
            <a className="button" href={tables.usage} download>
              사용 기록 표 받기
            </a>
          </li>
        </ul>
        <p className="hint">엑셀에서 열 수 있는 CSV 파일입니다. 입학 연도, 학년, 트랙이 모두 같은 학생이 다섯 명이 안 되면 그 칸을 비웁니다.</p>
      </section>
    </>
  );
}

/** 누가 만들었고 언제 고치는지. 그대로 둔 학생이 많은 학년을 알려 상담이나 안내를 어디에 할지 고르게 한다. */
function MakingSection({ years, weeks }: Operations) {
  const waiting = years.filter(({ fresh, stale }) => fresh + stale > 0).sort((a, b) => b.stale / (b.fresh + b.stale) - a.stale / (a.fresh + a.stale))[0];
  return (
    <section aria-labelledby="ops-making">
      <h2 id="ops-making">로드맵을 만들고 고친 때</h2>
      <div className="figures">
        {weeks.some(({ made, edited }) => made + edited > 0) && (
          <Columns
            label="지난 12주"
            when="한 주의 시작"
            parts={[
              { key: "made", name: "처음 만든 학생" },
              { key: "edited", name: "고친 학생" },
            ]}
            rows={weeks.map(({ start, made, edited }, index) => ({ name: `${day(start, { month: "long", day: "numeric" })}부터 한 주`, tick: (weeks.length - index) % 2 ? shortDay(start) : "", values: [made, edited] }))}
          />
        )}
        <Bars
          label="학년마다 로드맵을 만든 학생"
          parts={[
            { key: "fresh", name: "최근 30일에 저장함" },
            { key: "stale", name: "30일 넘게 그대로임" },
            { key: "none", name: "아직 만들지 않음" },
          ]}
          rows={years.map(({ year, people, fresh, stale }) => ({
            name: year === null ? "학년 모름" : `${year}학년`,
            values: [fresh, stale, people - fresh - stale],
            total: `${count(people)} 가운데 ${count(fresh + stale)}`,
            detail: `최근 30일에 저장한 학생 ${count(fresh)}, 30일 넘게 그대로인 학생 ${count(stale)}, 아직 만들지 않은 학생 ${count(people - fresh - stale)}`,
          }))}
        />
      </div>
      {waiting && waiting.stale * 10 >= waiting.fresh + waiting.stale && (
        <p>
          {waiting.year === null ? "학년을 적지 않은 학생" : `${waiting.year}학년`}은 만든 로드맵의 {share(waiting.stale, waiting.fresh + waiting.stale)}가 30일 넘게 그대로입니다. 수강신청 전에 상담이나 안내를 먼저 보낼 학년을 고를 때 참고하세요.
        </p>
      )}
    </section>
  );
}

/** 담은 과목의 절반이 넘게 결과가 표시된 학기. 그전에는 표시하지 않은 것이 많아 신청한 몫을 말할 수 없다. */
const isSettled = ({ taken, missed, courses }: OperationsTerm) => (taken + missed) * 2 >= courses;

/** 학기마다 담은 과목과 수강신청 결과. 처음에는 신청을 앞둔 학기를 고른다. */
function TermsSection({ terms }: { terms: readonly OperationsTerm[] }) {
  const [chosen, setChosen] = useState(() => (terms.find((term) => !isSettled(term)) ?? terms.at(-1)!).term);
  const term = terms.find((one) => one.term === chosen) ?? terms[0]!;
  const settled = terms.filter(isSettled).at(-1);
  return (
    <section aria-labelledby="ops-terms">
      <h2 id="ops-terms">학기마다 담은 과목</h2>
      <p className="sub">학생들이 다음 학기에 무엇을 몇 명이나 들으려 하는지, 개설 과목과 분반을 정하기 전에 볼 수 있습니다.</p>
      {settled && (
        <p>
          {termName(settled.term)}에 계획한 과목의 {share(settled.taken, settled.courses)}를 신청하거나 이수했고, {share(settled.missed, settled.courses)}는 실패하거나 취소했습니다.
        </p>
      )}
      <div className="figures">
        <Bars
          label="학기마다 담은 과목의 수"
          parts={[
            { key: "taken", name: "신청하거나 이수함" },
            { key: "missed", name: "실패하거나 취소함" },
            { key: "waiting", name: "계획" },
          ]}
          rows={terms.map(({ term: name, people, courses, taken, missed }) => ({
            name: termName(name),
            values: [taken, missed, courses - taken - missed],
            total: count(courses, "개"),
            detail: `학생 ${count(people)}이 담음. 신청하거나 이수한 과목 ${count(taken, "개")}, 실패하거나 취소한 과목 ${count(missed, "개")}`,
          }))}
        />
        <div className="wanted">
          <label className="inline-field">
            많이 담은 과목을 볼 학기
            <select value={term.term} onChange={(event) => setChosen(event.target.value)}>
              {terms.map(({ term: name }) => (
                <option key={name} value={name}>
                  {termName(name)}
                </option>
              ))}
            </select>
          </label>
          {term.top.length > 0 ? <Bars label={`${termName(term.term)}에 많이 담은 과목`} rows={tallies(term.top)} /> : <p className="empty-box">이 학기에는 다섯 명이 함께 담은 과목이 아직 없습니다.</p>}
        </div>
      </div>
    </section>
  );
}

function UsageSection({ days, pages, often }: Operations) {
  return (
    <section aria-labelledby="ops-usage">
      <h2 id="ops-usage">앱을 쓴 때와 화면</h2>
      {pages.length === 0 ? (
        <p className="empty-box">최근 30일의 사용 기록이 아직 없습니다.</p>
      ) : (
        <>
          <Columns
            label="지난 30일"
            when="날짜"
            parts={[{ key: "people", name: "쓴 학생" }]}
            rows={days.map(({ day: date, people }, index) => ({ name: longDay(date), tick: (days.length - 1 - index) % 7 ? "" : shortDay(date), values: [people] }))}
          />
          <div className="figures">
            <Bars label="화면마다 쓴 학생" rows={tallies(pages)} />
            <Bars label="한 학생이 30일 동안 쓴 날" rows={tallies(often)} />
          </div>
          <p className="hint">한 학생은 하루에 화면마다 한 번만 셉니다. 누가 썼는지는 30일 뒤에 지우고 수만 남깁니다.</p>
        </>
      )}
    </section>
  );
}
