import { useMemo, useState } from "react";
import { Link } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import type { SharedCard } from "../explore/exploreApi";
import { amountText, usedText } from "../explore/SharedBody";
import { plainDay } from "../roadmap/labels";
import { termName } from "../roadmap/terms";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useAction } from "../session/useAction";
import { useLatest } from "../session/useLatest";
import { createTracksApi } from "../tracks/tracksApi";
import { CatalogUpload } from "./CatalogUpload";
import { createMaterialsApi, type GraduationRule, type Materials, type MaterialsApi } from "./materialsApi";
import { RoadmapUpload } from "./RoadmapUpload";

/** 처음에 보여 주는 올린 로드맵의 수. */
const FIRST = 5;

/** 자료 올리기: 추천·졸업생 로드맵과 학기 과목 목록을 올리고, 앱이 쓰는 학사 자료가 어디까지 있는지 본다. */
export function MaterialsWorkspace({ student }: { student: Student }) {
  const { api } = useSession();
  const materialsApi = useMemo(() => createMaterialsApi(api), [api]);
  const tracksApi = useMemo(() => createTracksApi(api, student.studentId), [api, student.studentId]);
  const loaded = useSessionResource(async (signal) => {
    const [found, directory] = await Promise.all([materialsApi.overview(signal), tracksApi.directory(signal)]);
    return { found, tracks: directory.tracks };
  });
  const latest = useLatest(loaded);
  useHeadline(latest && headline(latest.found));
  return (
    <>
      {loaded.status === "error" && <ErrorNotice title="올린 자료를 불러오지 못했습니다" error={loaded.error} onRetry={loaded.reload} />}
      {!latest && loaded.status === "loading" && <p role="status">올린 자료를 불러오는 중…</p>}
      {latest && (
        <>
          <RoadmapUpload sample={latest.found.sample} tracks={latest.tracks} materialsApi={materialsApi} onSaved={loaded.reload} />
          {latest.found.roadmaps.length > 0 && <Uploaded roadmaps={latest.found.roadmaps} materialsApi={materialsApi} onRemoved={loaded.reload} />}
          <CatalogUpload found={latest.found} materialsApi={materialsApi} onSaved={loaded.reload} />
          <AcademicState found={latest.found} />
        </>
      )}
    </>
  );
}

const headline = ({ catalogs, nextTerm, roadmaps }: Materials) =>
  catalogs.every(({ term }) => term !== nextTerm) ? `${termName(nextTerm)} 과목 목록이 아직 없어요`
  : roadmaps.length > 0 ? `학생에게 공개한 로드맵이 ${roadmaps.length}개 있어요`
  : "추천 로드맵과 졸업생 로드맵을 올려 주세요";

function Uploaded({ roadmaps, materialsApi, onRemoved }: { roadmaps: readonly SharedCard[]; materialsApi: MaterialsApi; onRemoved(): void }) {
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const { working, error, run } = useAction();
  const shown = all ? roadmaps : roadmaps.slice(0, FIRST);
  return (
    <section aria-labelledby="uploaded-roadmaps">
      <h2 id="uploaded-roadmaps">공개한 로드맵 {roadmaps.length}개</h2>
      <ul className="marks" data-testid="uploaded-roadmaps">
        {shown.map((card) => (
          <li key={card.shareId}>
            <div className="row-text">
              <b>
                <Link to={{ pathname: paths.explore, search: `?${new URLSearchParams({ id: card.shareId })}` }}>{card.title}</Link>
              </b>
              <small>{[card.label, card.tracks.join(" + "), amountText(card), usedText(card), `${plainDay(card.publishedAt!)} 공개`].filter(Boolean).join(" · ")}</small>
            </div>
            {asking === card.shareId ? (
              <div className="confirm-box" role="group" aria-label={`${card.title} 내리기 확인`}>
                <p>로드맵 찾기에서 사라지고 본 사람과 가져간 사람의 수도 지워집니다. 이미 가져간 학생의 계획안은 그대로 남습니다.</p>
                <button type="button" className="primary" disabled={working} onClick={() => run(() => materialsApi.remove(card.shareId), () => (setAsking(null), onRemoved()))}>
                  {working ? "내리는 중…" : "내리기"}
                </button>
                <button type="button" disabled={working} onClick={() => setAsking(null)}>
                  그대로 두기
                </button>
              </div>
            ) : (
              <button type="button" className="small" disabled={working} onClick={() => setAsking(card.shareId)} aria-label={`${card.title} 내리기`}>
                내리기
              </button>
            )}
          </li>
        ))}
      </ul>
      {error !== null && <ErrorNotice title="로드맵을 내리지 못했습니다" error={error} />}
      {shown.length < roadmaps.length && (
        <button type="button" className="small more-button" onClick={() => setAll(true)}>
          {roadmaps.length - shown.length}개 더 보기
        </button>
      )}
    </section>
  );
}

const ruleAmount = ({ metric, minimum }: GraduationRule) => (minimum === null ? "" : metric === "credits" ? `${minimum}학점` : metric === "points" ? `${minimum}포인트` : minimum > 0 ? "학과나 학교의 확인" : "해당 없음");
/** 적용하는 입학 연도. 아주 이른 해부터면 끝만 적는다. */
const ruleCohorts = ({ cohorts }: GraduationRule) => {
  if (!cohorts) return "입학 연도로 나누지 않음";
  const [first, last] = [cohorts[0]!, cohorts.at(-1)!];
  return first === last ? `${first}학번` : first < 2000 ? `${last}학번까지` : `${first}학번부터 ${last}학번까지`;
};

/** 앱과 함께 배포하는 학사 자료, 졸업 기준의 적용 학번, AI와 저장 공간의 한도. */
function AcademicState({ found: { cohorts, nextTerm, rules, sources, ai, freeMb, reservedMb } }: { found: Materials }) {
  const last = cohorts.at(-1)!;
  const entering = Number(nextTerm.slice(0, 4));
  const unsure = rules.filter(({ verified }) => !verified).length;
  return (
    <section aria-labelledby="academic-state">
      <h2 id="academic-state">앱이 쓰는 학사 자료와 한도</h2>
      <p>
        졸업 기준은 {cohorts[0]}학번부터 {last}학번까지 있습니다.
        {last < entering && ` ${last + 1}학번부터는 학교 기준을 확인해 넣기 전까지 졸업 점검이 ‘확인 필요’로 나옵니다.`}
      </p>
      <details>
        <summary>
          졸업 기준 {rules.length}개 보기{unsure > 0 && ` (확인이 더 필요한 기준 ${unsure}개)`}
        </summary>
        <ul className="track-notes" data-testid="graduation-rules">
          {rules.map((rule, index) => (
            <li key={index}>
              <b>{rule.label}</b> {[ruleAmount(rule), ruleCohorts(rule), !rule.verified && "확인 필요"].filter(Boolean).join(" · ")} ·{" "}
              <a href={rule.sourceUrl} target="_blank" rel="noreferrer">
                학교 안내
              </a>
            </li>
          ))}
        </ul>
      </details>
      <ul className="marks" data-testid="academic-sources">
        {sources.map(({ name, about, checkedOn, url }) => (
          <li key={name}>
            <div className="row-text">
              <b>{name}</b>
              <small>
                {about} · {checkedOn} 확인
              </small>
            </div>
            {url && (
              <a href={url} target="_blank" rel="noreferrer" aria-label={`${name} 확인한 곳`}>
                확인한 곳
              </a>
            )}
          </li>
        ))}
        <li>
          <div className="row-text">
            <b>AI 사용</b>
            <small>
              오늘 {ai.today}번 썼습니다. 하루 한도는 앱 전체 {ai.limit}번, 한 계정 {ai.perAccount}번이고, 한도를 넘으면 AI 없이 정해진 기준으로 답합니다.
            </small>
          </div>
        </li>
        <li>
          <div className="row-text">
            <b>저장 공간</b>
            <small>
              {freeMb.toLocaleString("ko-KR")}MB 남았습니다. {reservedMb}MB보다 적게 남으면 학습 자료 PDF를 받지 않습니다.
            </small>
          </div>
        </li>
      </ul>
      <p className="hint">위의 학사 자료는 앱과 함께 배포합니다. 학교 기준이 바뀌면 개발하는 사람이 자료 파일을 고쳐 다시 배포해야 합니다.</p>
    </section>
  );
}
