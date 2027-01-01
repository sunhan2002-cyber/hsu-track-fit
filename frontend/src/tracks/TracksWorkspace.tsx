import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { CounselSection } from "../consultation/CounselSection";
import { useAcademicsKey, useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useLatest } from "../session/useLatest";
import { CompareCombos } from "./CompareCombos";
import { FindCombos } from "./FindCombos";
import { createTracksApi, MAX_COMBOS, type Directory, type TracksApi } from "./tracksApi";

/** 비교에 담은 조합. 주소(?combo=…)에 남겨 새로고침하거나 뒤로 가도 그대로다. */
export type Basket = { chosen: readonly string[]; full: boolean; has(combo: string): boolean; toggle(combo: string): void; replace(combos: readonly string[]): void };

/** 받침에 맞는 조사를 붙인다. */
const josa = (word: string, closed: string, open: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return word + (code >= 0 && code % 28 > 0 ? closed : open);
};

/** 트랙 조합: 관심 분야로 찾고, 나란히 비교하고, 가입한 계정이면 내 트랙으로 바꾼다. */
export function TracksWorkspace({ student }: { student: Student }) {
  const { api } = useSession();
  const tracksApi = useMemo(() => createTracksApi(api, student.studentId), [api, student.studentId]);
  const loaded = useSessionResource((signal) => tracksApi.directory(signal), [useAcademicsKey()]);
  const directory = useLatest(loaded);
  if (loaded.status === "error") return <ErrorNotice title="트랙 자료를 불러오지 못했습니다" error={loaded.error} onRetry={loaded.reload} />;
  if (!directory) return <p role="status">트랙 자료를 불러오는 중…</p>;
  return <Combos student={student} directory={directory} tracksApi={tracksApi} />;
}

function Combos({ student, directory, tracksApi }: { student: Student; directory: Directory; tracksApi: TracksApi }) {
  const { held, notes, checkedOn, counsel } = directory;
  const [first, second] = held;
  useHeadline(first && second ? `지금 조합은 ${josa(first.name, "과", "와")} ${josa(second.name, "이에요", "예요")}` : "나에게 맞는 트랙을 찾아볼까요?");
  const basket = useBasket(directory);
  const counselling = (
    <CounselSection title={second ? "트랙을 바꾸기 전에 상담받기" : "트랙을 정하기 전에 상담받기"} counsel={counsel}>
      <Link className="button" to={paths.consultation}>
        상담에 가져갈 자료 만들기
      </Link>
    </CounselSection>
  );
  return (
    <>
      {/* 아직 정하지 않았으면 조합을 찾기 전에 상담부터 권한다. */}
      {!second && counselling}
      <FindCombos directory={directory} tracksApi={tracksApi} basket={basket} />
      <CompareCombos student={student} directory={directory} tracksApi={tracksApi} basket={basket} />
      {second && counselling}
      <section aria-labelledby="track-notes">
        <h2 id="track-notes">트랙을 고르기 전에 알아 둘 점</h2>
        <ul className="track-notes">
          {notes.map((note) => (
            <li key={note.message}>
              {note.message}{" "}
              <a href={note.sourceUrl} target="_blank" rel="noreferrer">
                {note.sourceTitle}
              </a>
            </li>
          ))}
        </ul>
        <p className="hint">
          트랙별 진로, 역량, 교육과정, 선택 조건은 학교 누리집에서 {checkedOn}에 확인했습니다. 학점은 저장한 이력과 로드맵으로 앱이 계산한 값이며 학교의 인정 결과가 아닙니다.
        </p>
      </section>
    </>
  );
}

function useBasket({ held, tracks }: Directory): Basket {
  const [params, setParams] = useSearchParams();
  const now = held.map((track) => track.code).join("-");
  const limit = now ? MAX_COMBOS - 1 : MAX_COMBOS;
  const known = (combo: string) => {
    const codes = combo.split("-");
    return codes.length === 2 && codes[0] !== codes[1] && codes.every((code) => tracks.some((track) => track.code === code));
  };
  const chosen = [...new Set(params.getAll("combo"))].filter((combo) => combo !== now && known(combo)).slice(0, limit);
  const replace = (combos: readonly string[]) => setParams(combos.map((combo): [string, string] => ["combo", combo]), { replace: true, preventScrollReset: true });
  return {
    chosen,
    full: chosen.length >= limit,
    has: (combo) => combo === now || chosen.includes(combo),
    toggle: (combo) => replace(chosen.includes(combo) ? chosen.filter((other) => other !== combo) : [...chosen, combo]),
    replace,
  };
}
