import { useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useLatest } from "../session/useLatest";
import { TrackSelect } from "../tracks/FindCombos";
import { createTracksApi } from "../tracks/tracksApi";
import { createExploreApi, sorts, type ExploreApi, type Search, type SharedCard } from "./exploreApi";
import { amountText, jobLabel, Tags, usedText } from "./SharedBody";
import { SharedView } from "./SharedView";
import { SharePlan } from "./SharePlan";

/** 처음에 보여 주는 센터 로드맵과 추천 로드맵의 수. 내 조합과 내 두 트랙이 앞에 온다. */
const FIRST = 3;

/**
 * 로드맵 찾기: 센터가 올린 로드맵, 학교 교육과정으로 만든 추천 로드맵, 학생이 공개한 로드맵을 찾아 내 계획안으로 가져온다.
 * 찾은 조건(?q=…), 보고 있는 로드맵(?id=…), 공개하려는 내 계획(?share=…)을 주소에 남겨 새로고침하거나 뒤로 가도 그대로다.
 */
export function ExploreWorkspace({ student }: { student: Student }) {
  const { api } = useSession();
  const exploreApi = useMemo(() => createExploreApi(api, student.studentId), [api, student.studentId]);
  const [params, setParams] = useSearchParams();
  const [done, setDone] = useState<string | null>(null);
  const id = params.get("id");
  const asked = params.get("share");
  /** 찾은 조건을 그대로 둔 목록의 주소. */
  const list = new URLSearchParams(params);
  list.delete("id");
  list.delete("share");

  if (asked !== null) return <SharePlan student={student} exploreApi={exploreApi} asked={asked} />;
  if (id) {
    return (
      <SharedView
        key={id}
        id={id}
        student={student}
        exploreApi={exploreApi}
        list={`?${list}`}
        onReported={() => {
          setDone("신고했습니다. 이 로드맵은 내 목록에 더 나오지 않습니다.");
          setParams(list, { replace: true });
        }}
      />
    );
  }
  return (
    <>
      {done && (
        <p className="notice" role="status">
          {done}
        </p>
      )}
      <FindRoadmaps student={student} exploreApi={exploreApi} />
    </>
  );
}

function FindRoadmaps({ student, exploreApi }: { student: Student; exploreApi: ExploreApi }) {
  const { api } = useSession();
  const tracksApi = useMemo(() => createTracksApi(api, student.studentId), [api, student.studentId]);
  const [params, setParams] = useSearchParams();
  const read = (name: string) => params.get(name) ?? "";
  const search: Search = { q: read("q"), primary: read("primary"), secondary: read("secondary"), sort: read("sort") in sorts ? read("sort") : "" };
  const [text, setText] = useState(search.q);
  const directory = useSessionResource((signal) => tracksApi.directory(signal));
  const loaded = useSessionResource((signal) => exploreApi.list(search, signal), Object.values(search));
  const found = useLatest(loaded);
  const filtered = Boolean(search.q || search.primary || search.secondary);
  const matched = found ? found.centerTotal + found.total + found.school.length : 0;
  useHeadline(
    found && filtered ? (matched > 0 ? `조건에 맞는 로드맵을 ${matched}개 찾았어요` : "조건에 맞는 로드맵을 찾지 못했어요")
    : found && found.centerTotal > 0 ? `센터와 학생이 공개한 로드맵이 ${found.centerTotal + found.total}개 있어요`
    : found && found.total > 0 ? `학생들이 공개한 로드맵이 ${found.total}개 있어요`
    : "마음에 드는 로드맵을 내 계획안으로 가져올 수 있어요",
  );

  /** 고른 조건을 주소에 적는다. 적고 있던 찾는 말도 함께 쓴다. */
  const find = (change: Partial<Search> = {}) =>
    setParams(Object.entries({ ...search, q: text.trim(), ...change }).filter(([, value]) => value), { replace: true, preventScrollReset: true });
  const clear = () => {
    setText("");
    find({ q: "", primary: "", secondary: "" });
  };
  const open = (shareId: string) => {
    const next = new URLSearchParams(params);
    next.set("id", shareId);
    return `?${next}`;
  };

  return (
    <>
      <form
        className="add-item combo-search"
        role="search"
        aria-label="로드맵 찾기"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          find();
        }}
      >
        <label className="wide">
          찾는 말
          <input type="search" maxLength={100} value={text} placeholder="예: 데이터 분석가, 데이터베이스" onChange={(event) => setText(event.target.value)} />
        </label>
        {directory.status === "ready" && (
          <>
            <TrackSelect label="제1트랙" empty="모든 트랙" value={search.primary || null} tracks={directory.value.tracks} onChange={(code) => find({ primary: code ?? "" })} />
            <TrackSelect label="제2트랙" empty="모든 트랙" value={search.secondary || null} tracks={directory.value.tracks} onChange={(code) => find({ secondary: code ?? "" })} />
          </>
        )}
        <div className="buttons">
          <button type="submit" className="primary">
            찾기
          </button>
          {filtered && (
            <button type="button" onClick={clear}>
              조건 지우기
            </button>
          )}
        </div>
        <p className="hint">제목, 희망 진로, 트랙, 과목, 활동 이름에서 찾습니다.</p>
      </form>

      {loaded.status === "error" && <ErrorNotice title="로드맵을 찾지 못했습니다" error={loaded.error} onRetry={loaded.reload} />}
      {!found && loaded.status === "loading" && <p role="status">로드맵을 찾는 중…</p>}
      {found && loaded.status !== "error" && (
        <>
          {found.centerTotal > 0 && (
            <section aria-labelledby="center-roadmaps">
              <h2 id="center-roadmaps">센터 추천과 졸업생 로드맵</h2>
              <p className="sub">센터가 확인해 올린 로드맵입니다. 내 트랙과 같은 로드맵이 앞에 옵니다.</p>
              <FirstCards name="센터 로드맵" cards={found.center} open={open} testId="center-list" all={filtered} />
              {found.centerTotal > found.center.length && <More total={found.centerTotal} shown={found.center.length} />}
            </section>
          )}

          <section aria-labelledby="school-roadmaps">
            <h2 id="school-roadmaps">추천 로드맵</h2>
            <p className="sub">학교 교육과정표의 과목을 학년과 학기에 맞춰 놓은 트랙별 로드맵입니다.</p>
            {found.school.length === 0 && (
              <p className="empty-box">이 조건에 맞는 추천 로드맵이 없습니다. 학교 누리집에 과목 표가 없는 트랙과 함께 고를 수 없는 조합은 추천 로드맵이 없습니다.</p>
            )}
            <FirstCards name="추천 로드맵" cards={found.school} open={open} testId="school-list" all={filtered} />
          </section>

          <section aria-labelledby="shared-roadmaps">
            <header className="section-head">
              <h2 id="shared-roadmaps">학생이 공개한 로드맵</h2>
              {found.total > 1 && (
                <label className="inline-field">
                  순서
                  <select value={search.sort} onChange={(event) => find({ sort: event.target.value })}>
                    {Object.entries(sorts).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </header>
            {found.total === 0 && <p className="empty-box">{filtered ? "이 조건에 맞는 공개 로드맵이 없습니다." : "아직 공개된 로드맵이 없습니다. 내 계획을 처음으로 공개해 보세요."}</p>}
            <Cards cards={found.shared} open={open} testId="shared-list" />
            {found.total > found.shared.length && <More total={found.total} shown={found.shared.length} />}
            <ShareInvite />
          </section>
        </>
      )}
    </>
  );
}

const ShareInvite = () => (
  <div className="next-due">
    <p>내 계획도 다른 학생에게 도움이 됩니다. 이름과 학번, 성적, 이미 들은 과목은 공개하지 않습니다.</p>
    <Link className="button" to={{ pathname: paths.explore, search: "?share=" }}>
      내 로드맵 공개하기
    </Link>
  </div>
);

const More = ({ total, shown }: { total: number; shown: number }) => (
  <p className="hint">
    {total}개 가운데 앞의 {shown}개입니다. 찾는 말이나 트랙을 더해 좁혀 보세요.
  </p>
);

type CardsProps = { cards: readonly SharedCard[]; open(shareId: string): string; testId: string };

/** 처음에는 앞의 몇 개만 보여 준다. 조건을 넣어 찾은 것(all)은 접지 않는다. */
function FirstCards({ name, all, ...props }: CardsProps & { name: string; all: boolean }) {
  const [opened, setOpened] = useState(false);
  const cards = all || opened ? props.cards : props.cards.slice(0, FIRST);
  return (
    <>
      <Cards {...props} cards={cards} />
      {cards.length < props.cards.length && (
        <button type="button" className="small more-button" onClick={() => setOpened(true)}>
          {name} {props.cards.length - cards.length}개 더 보기
        </button>
      )}
    </>
  );
}

function Cards({ cards, open, testId }: CardsProps) {
  return (
    <ul className="pick-list shared-list" data-testid={testId}>
      {cards.map((card) => (
        <li key={card.shareId}>
          <article className="pick">
            <div className="pick-body">
              <h3>{card.title}</h3>
              <Tags of={card} />
              {card.kind !== "school" && card.tracks.length > 0 && <p className="sub">{card.tracks.join(" + ")}</p>}
              {card.job && <p className="sub job">{jobLabel(card)} {card.job}</p>}
              <p className="sub">{[amountText(card), card.kind !== "school" && usedText(card)].filter(Boolean).join(" · ")}</p>
            </div>
            <Link className="button small" to={open(card.shareId)} aria-label={`${card.title} 보기`}>
              보기
            </Link>
          </article>
        </li>
      ))}
    </ul>
  );
}
