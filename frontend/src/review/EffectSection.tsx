import { useRef } from "react";
import { Link } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { calendarName } from "../history/terms";
import { credits } from "../roadmap/labels";
import { useSessionResource } from "../session/SessionProvider";
import { useLatest } from "../session/useLatest";
import type { RankChange, ReviewApi } from "./reviewApi";
import { TrackOptions } from "./TrackOptions";

/** 소감을 잇달아 고르는 동안에는 추천을 다시 계산하지 않고 이만큼 기다린다. */
const SETTLE_MS = 700;
const settle = (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, SETTLE_MS);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

const kinds: Record<RankChange["kind"], string> = { major: "전공", general: "교양" };
/** 추천 목록에서 자리가 어떻게 바뀌었는지. 전공과 교양을 따로 센다. */
function placeText({ kind, before, after }: RankChange) {
  if (after === null) return `${kinds[kind]} ${before}번째에서 목록 밖으로`;
  if (before === null) return `${kinds[kind]} ${after}번째로 새로 나옴`;
  return before === after ? `${kinds[kind]} ${after}번째 그대로` : `${kinds[kind]} ${before}번째에서 ${after}번째로`;
}

/** 이 학기의 이수 결과와 소감이 추천을 바꾼 것, 그리고 지금 조합과 제2트랙을 바꾸는 안. */
export function EffectSection({ api, term, version }: { api: ReviewApi; term: string; version: number }) {
  const first = useRef(version);
  const loaded = useSessionResource(
    async (signal) => {
      if (version !== first.current) await settle(signal);
      return api.effect(term, signal);
    },
    [term, version],
  );
  const effect = useLatest(loaded);
  if (loaded.status === "error") return <ErrorNotice title="달라진 추천을 계산하지 못했습니다" error={loaded.error} onRetry={loaded.reload} />;
  if (!effect) return <p role="status">달라진 추천을 계산하는 중…</p>;
  const { engineStatus, areas, up, down, more, options } = effect;
  return (
    <>
      <section aria-labelledby="review-effect" aria-busy={loaded.status !== "ready"}>
        <h2 id="review-effect">이 학기로 달라진 점</h2>
        <p className="sub" role="status">
          {loaded.status === "ready" ? `${calendarName(effect.term)} 과목을 아직 듣는 중이고 소감이 없다고 볼 때와 비교했습니다.` : "추천을 다시 계산하는 중…"}
        </p>
        {areas.length > 0 && (
          <div>
            <h3>남은 학점</h3>
            <dl className="remaining" data-testid="review-areas">
              {areas.map(({ label, before, after }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {credits(before)}에서 {credits(after)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {engineStatus !== "ready" ? (
          <p className="notice" role="status">
            지금은 과목 추천을 만들지 못해 순서를 비교하지 못했습니다. 소감은 저장되어 있습니다.
          </p>
        ) : (
          <>
            <Ranks title="앞으로 온 과목" changes={up} />
            <Ranks title="뒤로 간 과목" changes={down} />
            {more > 0 && <p className="sub">이 밖에 {more}과목도 바뀌었습니다.</p>}
            {up.length + down.length === 0 && (
              <p className="empty-box">이 학기로 순서가 바뀐 추천 과목은 아직 없습니다. 위에서 잘 맞은 방식이나 더 배우고 싶은 주제를 적으면 어떤 과목이 앞이나 뒤로 가는지 여기에 보입니다.</p>
            )}
          </>
        )}
        <Link className="button" to={paths.recommendations}>
          추천에서 과목 담기
        </Link>
        <p className="hint">
          전공필수와 재수강할 과목, 학점이 모자란 영역의 과목은 소감과 상관없이 먼저 추천합니다. 시험·과제·발표의 비율은 2026학년도 2학기 강의계획서에서, 다른 방식은 수업목표에서 찾은 것이라 실제 수업과
          다를 수 있습니다.
        </p>
      </section>
      <TrackOptions options={options} />
    </>
  );
}

function Ranks({ title, changes }: { title: string; changes: readonly RankChange[] }) {
  if (changes.length === 0) return null;
  return (
    <div>
      <h3>{title}</h3>
      <ul className="ranks" aria-label={title}>
        {changes.map((change) => (
          <li key={change.courseId} data-course={change.courseId}>
            <b>{change.title}</b> <span>{placeText(change)}</span>
            <small>{change.notes.length > 0 ? change.notes.join(" · ") : change.reason}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
