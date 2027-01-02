import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { paths } from "../app/paths";
import { CompareTable, type CompareRow } from "../components/CompareTable";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { UnsavedGuard } from "../components/UnsavedGuard";
import { labelOf } from "../history/records";
import { rateText, ReloadNote } from "../plan/PlanPanel";
import { usePlan, useReloadPlan } from "../plan/PlanProvider";
import { summarize, type Progress as Rate } from "../plan/records";
import { activityKinds, courseCategories, credits, expected, oneLine, points } from "../roadmap/labels";
import { termName } from "../roadmap/terms";
import { useSession, useSessionResource } from "../session/SessionProvider";
import { useSaveQueue } from "../session/useSaveQueue";
import type { Student } from "../session/sessionApi";
import { createProgressApi, type Kind, type Progress, type ProgressApi, type ProgressRow, type State, type YearOverview } from "./progressApi";

const kinds = Object.entries({ course: "교과목", ...activityKinds }) as [Kind, string][];
const marksOf = (kind: Kind): readonly State[] => (kind === "course" ? ["planned", "applied", "done", "failed", "cancelled"] : ["planned", "applied", "done"]);
/** 과목은 학교에서 쓰는 말로 적는다. */
const stateLabel = (kind: Kind, state: State) =>
  ({ planned: "계획", applied: "신청", done: kind === "course" ? "이수" : "마침", failed: "실패", cancelled: "취소" })[state];
/** 계획했지만 듣지 못한 과목. 서버가 계획의 학점에서 뺀다. */
const isMissed = ({ state }: Pick<ProgressRow, "state">) => state === "failed" || state === "cancelled";
/** 계획이 바뀌었거나 이력에 결과가 생겨, 다시 보내도 저장되지 않는 오류. */
const REFUSED = ["PLAN_ITEM_NOT_FOUND", "RESULT_RECORDED"];

/** 로드맵 현황 (OT의 학기 중 모니터링): 달성률, 학기마다 계획한 것을 어디까지 했는지, 1학년부터 졸업 후까지 한눈에 본다. */
export function ProgressWorkspace({ student }: { student: Student }) {
  const { api } = useSession();
  const progressApi = useMemo(() => createProgressApi(api, student.studentId), [api, student.studentId]);
  const loaded = useSessionResource((signal) => progressApi.get(signal));
  if (loaded.status === "error") return <ErrorNotice title="로드맵 현황을 불러오지 못했습니다" error={loaded.error} onRetry={loaded.reload} />;
  if (loaded.status !== "ready") return <p role="status">로드맵 현황을 불러오는 중…</p>;
  return <Board api={progressApi} loaded={loaded.value} year={student.year} onReload={loaded.reload} />;
}

function Board({ api, loaded, year, onReload }: { api: ProgressApi; loaded: Progress; year: unknown; onReload(): void }) {
  const { saved, waiting, error, put, retry } = useSaveQueue(loaded, ({ key, state }: { key: string; state: State }) => api.mark(key, state), REFUSED);
  const { done, total } = saved;
  const reloadPlan = useReloadPlan();
  const missed = saved.terms.flatMap(({ rows }) => rows.filter(isMissed).map(({ key }) => key)).join();
  const counted = useRef(missed);
  useEffect(() => {
    if (counted.current === missed) return;
    counted.current = missed;
    reloadPlan(); // 계획의 학점이 달라져 달성률과 '내 계획'도 새로 읽는다.
  }, [missed, reloadPlan]);
  useHeadline(total === 0 ? null : done === 0 ? `계획한 ${total}개를 하나씩 해 나가요` : done < total ? `계획한 ${total}개 가운데 ${done}개를 마쳤어요` : `계획한 ${total}개를 모두 마쳤어요`);
  const terms = saved.terms.map(({ term, rows }) => ({ term, rows: rows.map((row) => ({ ...row, state: waiting.get(row.key)?.state ?? row.state })) }));
  return (
    <>
      <UnsavedGuard dirty={error !== null && waiting.size > 0} />
      <Rates done={done} total={total} />
      <section aria-labelledby="progress-terms">
        {total === 0 ? (
          <>
            <h2 id="progress-terms">학기별 현황</h2>
            <p className="empty-box">
              아직 계획한 과목이나 활동이 없습니다. <Link to={paths.roadmap}>로드맵</Link>에서 학기마다 넣으면 어디까지 했는지 여기에서 볼 수 있습니다.
            </p>
          </>
        ) : (
          <Terms terms={terms} now={saved.currentTerm} isSaved={(key) => !waiting.has(key)} onMark={(key, state) => put(key, { key, state })}>
            {error !== null && (
              <ErrorNotice title="표시를 저장하지 못했습니다" error={error} onRetry={waiting.size > 0 ? retry : onReload} retryLabel={waiting.size > 0 ? "다시 저장" : "새로 불러오기"} />
            )}
            <p role="status" className="sub">
              {error === null && (waiting.size > 0 ? "저장하는 중…" : saved !== loaded ? "저장했습니다." : "")}
            </p>
          </Terms>
        )}
      </section>
      <Overview progress={saved} year={year} />
    </>
  );
}

/** 졸업까지의 학점과 비교과 포인트, 로드맵의 진행. 확인되지 않은 값은 0이 아니라 확인 필요로 적는다. */
function Rates({ done, total }: { done: number; total: number }) {
  const plan = usePlan();
  const summary = plan?.records ? summarize(plan.records, plan.catalog) : null;
  const school: Rate[] = summary ? [{ label: "총학점", value: summary.earned, minimum: summary.required, unit: "학점" }, ...summary.parts] : [];
  const rates = total > 0 ? [{ label: "로드맵", value: done, minimum: total, unit: "개" }, ...school] : school;
  return (
    <section aria-labelledby="progress-rates">
      <h2 id="progress-rates">달성률</h2>
      <ul className="rates" data-testid="rates">
        {rates.map((rate) => {
          const percent = rate.value === null || !rate.minimum ? null : Math.min(100, Math.floor((rate.value / rate.minimum) * 100));
          return (
            <li key={rate.label}>
              <span>{rate.label}</span>
              <span className="meter" aria-hidden="true">
                {!!percent && <i style={{ width: `${percent}%` }} />}
              </span>
              <b>{percent !== null && `${percent}%`}</b>
              <small>{rateText(rate)}</small>
            </li>
          );
        })}
      </ul>
      {plan && !summary && !plan.failed && <p role="status">학점과 포인트를 불러오는 중…</p>}
      <ReloadNote partial={summary?.partial} />
      {summary && !summary.partial && school.some(({ value, minimum }) => value === null || minimum === null) && (
        <p className="hint">
          확인이 필요한 값은 <Link to={paths.history}>내 이력</Link>에서 학교 자료를 불러오거나 <Link to={paths.roadmap}>로드맵</Link>에서 내 정보를 채우면 계산합니다.
        </p>
      )}
    </section>
  );
}

type Term = Progress["terms"][number];

/** 한 학기에 계획한 것. 처음에는 이번 학기나 다가올 학기를 연다. */
function Terms({ terms, now, isSaved, onMark, children }: { terms: readonly Term[]; now: string; isSaved(key: string): boolean; onMark(key: string, state: State): void; children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const main = usePlan()?.records?.main;
  const asked = params.get("term");
  const { term, rows } = terms.find((one) => one.term === asked) ?? terms.find((one) => one.term >= now) ?? terms.at(-1)!;
  const done = rows.filter((row) => row.state === "done").length;
  return (
    <>
      <header className="section-head">
        <h2 id="progress-terms">학기별 현황</h2>
        <label className="inline-field">
          학기
          <select value={term} onChange={(event) => setParams({ term: event.target.value }, { replace: true, preventScrollReset: true })}>
            {terms.map((one) => (
              <option key={one.term} value={one.term}>
                {termName(one.term)}
              </option>
            ))}
          </select>
        </label>
      </header>
      <p className="sub" data-testid="term-rate">
        {termName(term)}에 계획한 {rows.length}개 가운데 {done}개를 마쳤습니다({Math.floor((done / rows.length) * 100)}%).{main && ` 대표 계획 '${main}' 기준입니다.`}
      </p>
      {kinds.map(([kind, label]) => {
        const mine = rows.filter((row) => row.kind === kind);
        return (
          mine.length > 0 && (
            <div key={kind} role="group" aria-labelledby={`progress-${kind}`} className="mark-group">
              <h3 id={`progress-${kind}`}>
                {label} <small>{amount(kind, mine)}</small>
              </h3>
              <ul className="marks">
                {mine.map((row) => (
                  <MarkRow key={row.key} row={row} saved={isSaved(row.key)} onMark={(state) => onMark(row.key, state)} />
                ))}
              </ul>
            </div>
          )
        );
      })}
      {children}
      {rows.some((row) => row.kind === "course" && !row.recorded) && (
        <p className="sub">
          수강신청에 실패했거나 취소한 과목을 표시하면 계획한 학점에서 빼고, 다른 학기로 미루거나 다른 과목으로 바꾸는 대안을 보여 드립니다.
        </p>
      )}
      <p className="hint">고르는 대로 저장됩니다. 이수나 마침으로 표시해도 학점이나 포인트에 더하지 않습니다. 이수한 학점은 내 이력으로, 받은 포인트는 학교의 비교과 기록으로만 셉니다.</p>
    </>
  );
}

function amount(kind: Kind, rows: readonly ProgressRow[]) {
  const kept = rows.filter((row) => !isMissed(row));
  const sum = (pick: (row: ProgressRow) => number | null) => kept.reduce((total, row) => total + (pick(row) ?? 0), 0);
  const count = (state: State) => rows.filter((row) => row.state === state).length;
  return [
    kind === "course" ? `${kept.length}과목 ${credits(sum((row) => row.credits))}` : `${rows.length}개`,
    expected(sum((row) => row.points)),
    ...marksOf(kind).slice(1).map((state) => count(state) > 0 && `${stateLabel(kind, state)} ${count(state)}`),
  ].filter(Boolean).join(" · ");
}

function MarkRow({ row, saved, onMark }: { row: ProgressRow; saved: boolean; onMark(state: State): void }) {
  const { kind, title, category, points: expect, recorded, state } = row;
  const facts = [
    kind === "course" && (category ? labelOf(courseCategories, category) : "이수구분 미확인"),
    row.credits !== null && credits(row.credits),
    expected(expect),
    recorded && "내 이력에서 확인",
  ].filter(Boolean);
  return (
    <li data-key={row.key}>
      <div className="row-text">
        <b>{title}</b>
        {facts.length > 0 && <small>{facts.join(" · ")}</small>}
        {isMissed(row) && saved && (
          <small className="missed">
            계획한 학점에서 뺐어요.{" "}
            <Link to={paths.roadmap} state={{ problems: true }} aria-label={`${title} 대안 보기`}>
              대안 보기
            </Link>
          </small>
        )}
      </div>
      {recorded ? (
        <span className="tag">{kind === "course" && state === "applied" ? "수강 중" : state === "failed" ? "미이수" : stateLabel(kind, state)}</span>
      ) : (
        <div className="filter" role="group" aria-label={`${title} 현황`}>
          {marksOf(kind).map((mark) => (
            <button key={mark} type="button" aria-pressed={state === mark} onClick={() => state !== mark && onMark(mark)}>
              {stateLabel(kind, mark)}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

/** 있는 것만 한 줄씩 적는다. */
function Lines({ of }: { of: readonly (string | false | null)[] }) {
  const told = of.filter((line) => !!line) as string[];
  return told.length > 0 ? told.map((line, index) => <span key={index}>{line}</span>) : <span className="sub">없음</span>;
}
const titles = (items: YearOverview["system"]) => items.map(({ title, state }) => (state === "done" ? title : `${title} (${state === "applied" ? "신청" : "계획"})`));

/** 학년마다 모은 것과 졸업 후 계획. 이수한 것, 수강 중인 것, 계획한 것을 섞지 않고 따로 적는다. */
function Overview({ progress: { years, pointsChecked, after }, year }: { progress: Progress; year: unknown }) {
  const rows: CompareRow<YearOverview>[] = [
    ["교과목", (one) => <Lines of={[one.earned > 0 && `이수 ${credits(one.earned)}`, one.studying > 0 && `수강 중 ${credits(one.studying)}`, one.planned > 0 && `계획 ${credits(one.planned)}`]} />],
    ["비교과", (one) => <Lines of={[pointsChecked && one.received > 0 && `받은 ${points(one.received)}`, one.joined > 0 && `참여 ${one.joined}개`, expected(one.expected)]} />],
    ["학사제도", (one) => <Lines of={titles(one.system)} />],
    ["교외 활동", (one) => <Lines of={titles(one.external)} />],
  ];
  return (
    <section aria-labelledby="progress-years">
      <h2 id="progress-years">한눈에 보기</h2>
      {years.length > 0 ? (
        <div className="years">
          <CompareTable
            testId="years"
            rows={rows}
            columns={years.map((one) => ({
              id: String(one.year),
              label: `${one.year}학년`,
              value: one,
              head: (
                <>
                  {one.year}학년 {one.year === year && <span className="tag">지금</span>}
                </>
              ),
            }))}
          />
        </div>
      ) : (
        <p className="empty-box">지금 학년을 알 수 없어 학년마다 나누지 못했습니다.</p>
      )}
      <h3>졸업 후 5년</h3>
      {after.length > 0 ? (
        <ul className="ledger after-ledger" data-testid="after">
          {after.map(({ term, title }, index) => (
            <li key={index}>
              <b>{termName(term)}</b>
              <span>{oneLine(title)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sub">
          아직 적은 계획이 없습니다. <Link to={paths.roadmap}>로드맵</Link>에서 적을 수 있습니다.
        </p>
      )}
    </section>
  );
}
