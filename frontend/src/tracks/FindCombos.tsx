import { useId, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import { isApiError, STUDENT_CHANGED } from "../api/client";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { CandidateRow } from "../features/recommendations/CandidateRow";
import { credits } from "../roadmap/labels";
import { useSession } from "../session/SessionProvider";
import type { Basket } from "./TracksWorkspace";
import { COMPARE_ID } from "./CompareCombos";
import { comboName, kindLabels, MAX_COMBOS, type Check, type Directory, type Found, type Suggestion, type TracksApi } from "./tracksApi";

const modes: Record<Found["mode"], string> = { ai: "AI가 고른 결과입니다.", cached: "전에 같은 질문으로 받은 AI 답을 다시 썼습니다.", rules: "AI 없이 규칙으로 고른 결과입니다." };
/** 답도 오류도 없으면 기다리는 중이다. */
type Answer = { useAi: boolean; found: Found | null; error: unknown };

/** 단과대학별로 묶은 트랙 목록. empty는 아무것도 고르지 않은 칸의 글이다. */
export function TrackSelect({ label, empty, value, tracks, disabled, onChange }: {
  label: string;
  empty: string;
  value: string | null;
  tracks: Directory["tracks"];
  disabled?: boolean;
  onChange(code: string | null): void;
}) {
  const colleges = [...new Set(tracks.map((track) => track.college))];
  return (
    <label>
      {label}
      <select value={value ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{empty}</option>
        {colleges.map((college) => (
          <optgroup key={college} label={college}>
            {tracks.filter((track) => track.college === college).map((track) => (
              <option key={track.code} value={track.code}>
                {track.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export function CheckList({ checks }: { checks: readonly Check[] }) {
  return (
    <ul className="combo-checks">
      {checks.map((check) => (
        <li key={check.id + (check.trackCode ?? "")} data-level={check.level}>
          {check.message}{" "}
          <a href={check.sourceUrl} target="_blank" rel="noreferrer">
            {check.sourceTitle}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** 관심 분야나 하고 싶은 일로 조합을 찾는다. 규칙이 먼저 추리고, AI는 추린 조합 가운데에서만 고른다. */
export function FindCombos({ directory, tracksApi, basket }: { directory: Directory; tracksApi: TracksApi; basket: Basket }) {
  const { held, homeUnit, college, tracks } = directory;
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const id = useId();
  // 진로 검사에서 넘어왔으면 그 분야와 트랙을 채워 둔다.
  const given = useLocation().state as { text?: string; secondary?: string } | null;
  const [text, setText] = useState(given?.text ?? "");
  const [primary, setPrimary] = useState<string | null>(held[0]?.code ?? null);
  const [secondary, setSecondary] = useState<string | null>(given?.secondary ?? null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const waiting = useRef(false); // 화면이 다시 그려지기 전에 두 번 눌려도 한 번만 묻는다
  const busy = answer !== null && answer.found === null && answer.error === null;
  const settled = Boolean(primary && secondary);
  const home = homeUnit ?? college;

  const find = (useAi: boolean) => {
    if (waiting.current || settled) return;
    waiting.current = true;
    const finish = (next: Omit<Answer, "useAi">) => {
      waiting.current = false;
      if (isCurrentEpoch(epoch)) setAnswer({ useAi, ...next });
    };
    setAnswer({ useAi, found: null, error: null });
    tracksApi.find({ text: text.trim(), primaryTrackCode: primary, secondaryTrackCode: secondary, useAi }).then(
      (found) => finish({ found, error: null }),
      (error: unknown) => {
        finish({ found: null, error });
        if (isApiError(error, STUDENT_CHANGED)) verifyWithServer();
      },
    );
  };

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>관심 분야로 찾기</h2>
      <p className="sub">
        무엇을 적을지 모르겠으면 <Link to={paths.interests}>진로 검사</Link>에서 끌리는 일부터 골라 보세요.
      </p>
      <form
        className="add-item combo-search"
        aria-label="트랙 조합 찾기"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (text.trim().length > 1) find(true);
        }}
      >
        <label className="wide">
          관심 분야나 하고 싶은 일
          <input type="text" maxLength={300} value={text} placeholder="예: 데이터 분석으로 서비스를 기획하고 싶어요" onChange={(event) => setText(event.target.value)} />
        </label>
        <TrackSelect label="제1트랙" empty="찾아 주세요" value={primary} tracks={tracks} onChange={setPrimary} />
        <TrackSelect label="제2트랙" empty="찾아 주세요" value={secondary} tracks={tracks} onChange={setSecondary} />
        <div className="buttons">
          <button type="submit" className="primary" disabled={busy || settled || text.trim().length < 2}>
            AI에게 물어보기
          </button>
          <button type="button" disabled={busy || settled} onClick={() => find(false)}>
            AI 없이 바로 찾기
          </button>
        </div>
        <p className="hint">
          {settled ? "두 트랙을 모두 정했습니다. 한쪽을 '찾아 주세요'로 바꾸거나 아래 조합 비교에 담아 보세요."
            : !primary && home ? `제1트랙은 내 소속(${home}) 안에서 찾습니다. 학번과 성적, 이수내역은 AI에 보내지 않습니다.`
            : "정해 둔 트랙은 그대로 두고 나머지를 찾습니다. 학번과 성적, 이수내역은 AI에 보내지 않습니다."}
        </p>
      </form>
      {busy && <p role="status">{answer.useAi ? "AI가 잘 맞는 조합을 고르고 있어요." : "잘 맞는 조합을 찾고 있어요."}</p>}
      {answer && answer.error !== null && <ErrorNotice title="조합을 찾지 못했습니다" error={answer.error} onRetry={() => find(answer.useAi)} retryLabel="다시 찾기" />}
      {answer?.found && <Result found={answer.found} basket={basket} />}
    </section>
  );
}

function Result({ found, basket }: { found: Found; basket: Basket }) {
  const { mode, summary, notice, current, picks, remainingToday } = found;
  return (
    <div className="combo-result" data-testid="combo-result" data-mode={mode}>
      <p className="say" role="status">
        {summary}
      </p>
      {notice && <p className="notice">{notice}</p>}
      {current && (
        <div className="notice" data-testid="combo-current">
          <p>
            <b>지금 조합에도 적은 내용이 있어요.</b> {comboName([current.primary, current.secondary])}
          </p>
          <Reasons of={current} />
        </div>
      )}
      {picks.length > 0 && (
        <ol className="pick-list combo-picks">
          {picks.map((pick) => (
            <li key={pick.combo}>
              <PickRow pick={pick} basket={basket} />
            </li>
          ))}
        </ol>
      )}
      {picks.length > 0 && basket.full && <p className="hint">한 번에 {MAX_COMBOS}개까지 비교합니다. 다른 조합을 담으려면 담은 조합을 먼저 빼 주세요.</p>}
      <details>
        <summary>무엇을 보고 골랐나요?</summary>
        <p>
          {modes[mode]} 학교 누리집의 트랙 이름, 진로, 역량과 교육과정 과목에서 적은 낱말을 찾고, 이미 들은 과목을 전공으로 얼마나 셀 수 있는지와 두 트랙이 함께 준비하는 진로를 더해 순서를 정합니다. 고를 수 없는 조합은 뺍니다.
          {mode === "ai" && ` 오늘 AI를 ${remainingToday}번 더 쓸 수 있습니다.`}
        </p>
        {mode !== "rules" && <p>AI에는 적은 말과 추려 낸 조합의 트랙 이름, 진로, 역량만 보냅니다.</p>}
      </details>
    </div>
  );
}

const Reasons = ({ of: { reasons } }: { of: Suggestion }) => (
  <ul className="combo-reasons">
    {reasons.map((reason) => (
      <li key={reason.label}>
        <b>{reason.label}</b> {reason.text}
      </li>
    ))}
  </ul>
);

function PickRow({ pick, basket }: { pick: Suggestion; basket: Basket }) {
  const chosen = basket.has(pick.combo);
  const conditions = pick.checks.filter((check) => check.level === "condition");
  return (
    <CandidateRow
      heading="h3"
      title={comboName([pick.primary, pick.secondary])}
      line={[kindLabels[pick.kind], pick.completed > 0 && `들은 과목에서 전공 ${credits(pick.completed)}`, `전공 기준까지 ${credits(pick.remaining)}`].filter(Boolean).join(" · ")}
      chosen={chosen}
      disabled={!chosen && basket.full}
      labels={["비교에 담기", "비교에 담았어요"]}
      onToggle={() => basket.toggle(pick.combo)}
    >
      {pick.aiReason && <p>{pick.aiReason}</p>}
      <Reasons of={pick} />
      {pick.checks.length > 0 && (
        <details>
          <summary>{conditions.length > 0 ? `선택하기 전에 확인할 조건 ${conditions.length}개` : "성적표로 확인한 조건"}</summary>
          <CheckList checks={pick.checks} />
        </details>
      )}
      {chosen && (
        <p>
          <button type="button" className="link-button" onClick={() => document.getElementById(COMPARE_ID)?.scrollIntoView?.({ block: "start" })}>
            아래 비교표에서 보기
          </button>
        </p>
      )}
    </CandidateRow>
  );
}
