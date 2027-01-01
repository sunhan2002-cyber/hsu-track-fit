import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { isApiError } from "../api/client";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { programs } from "../features/recommendations/data";
import { evidenceUrl, type PlanPreview, type Profile, type Source } from "../features/recommendations/model";
import type { History } from "../history/historyApi";
import { activityName, expected } from "../roadmap/labels";
import type { Catalog, Roadmap } from "../roadmap/roadmapApi";
import { useRoadmapApi } from "../roadmap/useRoadmapApi";
import { useConfirmScope, useSessionResource } from "../session/SessionProvider";
import { useGuardedSave } from "../session/useGuardedSave";
import { reviewPreview, toRoadmapChange, type ApprovalItem, type Choice } from "./approval";
import type { Recommendation } from "./recommendationsApi";

type Props = {
  profile: Profile;
  preview: PlanPreview;
  data: Recommendation | null;
  catalog: Catalog;
  history: History | null;
  /** 추천을 받을 때의 로드맵. 승인 전에 서버 최신본과 견준다. */
  basis: Roadmap;
  /** 계획이 여러 개일 때 대표 계획의 이름. 추천은 대표 계획에 넣는다. */
  main: string | null;
  terms: string[];
  onSaved(roadmap: Roadmap): void;
  onClose(): void;
  /** 이력이나 계획이 바뀌어 지금 추천이 낡았을 때, 이력·로드맵·추천을 처음부터 다시 받는다. */
  onReload(message: string): void;
};

const kindLabels = { major: "전공", general: "교양", program: "비교과" };

/**
 * 추천을 계획에 넣기 전의 승인 (W2-GH-03).
 * - 열 때와 승인할 때 서버의 현재 학생·범위를 다시 확인한다. 바뀌었으면 화면이 새 학생으로 바뀌고 아무것도 저장하지 않는다.
 * - 비교 기준은 항상 방금 받은 최신 로드맵이며, 승인은 그 version으로 한 번만 보낸다. 409면 다시 비교하고 다시 승인받는다.
 * - 추천의 근거가 된 이력 version도 함께 보낸다. 그 뒤 이력이 바뀌었으면(409 HISTORY_CHANGED) 저장하지 않고 추천부터 다시 받게 한다.
 */
export function ApprovalPanel({ profile, preview, data, catalog, history, basis, main, terms, onSaved, onClose, onReload }: Props) {
  const checkScope = useConfirmScope();
  const roadmapApi = useRoadmapApi();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [done, setDone] = useState<{ version: number; added: ApprovalItem[] } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const confirmScope = async (signal: AbortSignal) => {
    if (preview.studentId !== profile.studentId) throw new DOMException("학생이 바뀌어 승인을 멈췄습니다.", "AbortError");
    await checkScope(signal);
  };
  const latest = useSessionResource(async (signal) => {
    await confirmScope(signal);
    return roadmapApi.get(basis.roadmapId, signal);
  });
  const guard = useGuardedSave<Roadmap>(profile.studentId, (signal) => roadmapApi.get(basis.roadmapId, signal));
  // '이미 들은 과목' 확인은 화면이 받은 이력으로 하므로, 추천보다 먼저 받은 그 version을 기준으로 삼는다.
  const historyVersion = data?.basis && (history?.version ?? data.basis.historyVersion);
  const historyChanged = isApiError(guard.error, "HISTORY_CHANGED");

  const body = () => {
    if (done) return <Done version={done.version} added={done.added} onReload={() => onReload("저장한 계획으로 추천을 다시 받았습니다.")} />;
    if (latest.status === "error") {
      return <ErrorNotice title="최신 로드맵을 확인하지 못해 승인할 수 없습니다" error={latest.error} onRetry={latest.reload} />;
    }
    if (latest.status !== "ready") return <p role="status">최신 로드맵과 비교하는 중…</p>;

    const roadmap = latest.value;
    const review = reviewPreview({ preview, roadmap, catalog, history, profile, data, programs:data?.programs ?? programs, choices, now: Date.now() });
    const { items, draft } = review;
    const adding = items.filter((item) => item.included && !item.blocked);
    const locked = guard.saving || guard.conflict !== null || historyChanged;
    const choose = (key: string, choice: Choice) => {
      guard.clearError();
      setChoices((current) => ({ ...current, [key]: { ...current[key], ...choice } }));
    };
    const recheck = () => {
      guard.clearConflict();
      latest.reload();
    };
    const approve = () =>
      void guard.save(
        async (signal) => {
          await confirmScope(signal);
          return roadmapApi.update(roadmap.roadmapId, toRoadmapChange(draft, historyVersion), signal);
        },
        (next) => {
          setDone({ version: next.version, added: adding });
          onSaved(next);
        },
        () => {},
      );

    return (
      <>
        {roadmap.version !== basis.version && (
          <p className="notice" role="status" data-testid="approval-stale">
            추천을 고르는 동안 로드맵이 저장본 {basis.version}에서 {roadmap.version}(으)로 바뀌었습니다. 최신본과 다시 비교했으니 아래 내용을 확인하세요.
          </p>
        )}
        {preview.goal && preview.goal !== profile.goal && (
          <p data-testid="approval-goal">
            목표 후보: {profile.goal ?? "미정"} → {preview.goal}.{" "}
            {history ? (
              <>
                로드맵과 함께 저장되지 않습니다.{" "}
                <Link to={paths.history} state={{ goal: preview.goal }}>
                  내 이력에서 목표로 저장하기
                </Link>
              </>
            ) : (
              "이 서버는 아직 목표를 저장하지 못해 참고용으로만 보여 줍니다."
            )}
          </p>
        )}
        {items.length === 0 ? (
          <p>로드맵에 넣을 과목이나 비교과를 고르지 않았습니다.</p>
        ) : (
          <>
            <ItemTable items={items} terms={terms} disabled={locked} onChoose={choose} />
            <DiffTable roadmap={roadmap} catalog={catalog} adding={adding} />
          </>
        )}
        {data?.graduation == null && <p className="hint">졸업 요건과의 관계는 아직 확인할 수 없습니다. 저장한 뒤 로드맵 점검 결과를 확인하세요.</p>}

        {guard.conflict && (
          <div className="error-notice" role="alert" data-testid="approval-conflict">
            <p className="error-title">승인하는 사이 로드맵이 바뀌어 저장하지 않았습니다</p>
            <p>
              비교한 저장본 {roadmap.version}, 서버 저장본 {guard.conflict.currentVersion ?? "확인 중"}. 최신본과 다시 비교한 뒤 다시 승인해 주세요.
            </p>
            <button type="button" onClick={recheck}>
              최신본과 다시 비교
            </button>
          </div>
        )}
        {historyChanged ? (
          <div className="error-notice" role="alert" data-testid="approval-history-changed">
            <p className="error-title">추천을 받은 뒤 이력이 바뀌어 저장하지 않았습니다</p>
            <p>지금 보이는 추천은 바뀌기 전 이력으로 만든 것입니다. 추천을 다시 받은 뒤 골라 주세요.</p>
            <button type="button" onClick={() => onReload("바뀐 이력으로 추천을 다시 받았습니다. 넣을 후보를 다시 골라 주세요.")}>
              바뀐 이력으로 추천 다시 받기
            </button>
          </div>
        ) : (
          guard.error !== null && <ErrorNotice title="승인한 항목을 저장하지 못했습니다" error={guard.error} />
        )}
        {guard.unsure && (
          <p className="notice">
            저장됐는지 확인하지 못했습니다. 다시 승인하기 전에 로드맵을 확인하세요.{" "}
            <button type="button" onClick={recheck}>
              최신본과 다시 비교
            </button>
          </p>
        )}
        <div className="buttons">
          <button type="button" className="primary" onClick={approve} disabled={locked || adding.length === 0}>
            {guard.saving ? "저장하는 중…" : `승인하고 ${adding.length}개 저장`}
          </button>
          <button type="button" onClick={onClose} disabled={guard.saving}>
            승인 취소
          </button>
        </div>
      </>
    );
  };

  return (
    <section className="confirm-box approval" aria-labelledby="approval-heading" data-testid="approval">
      <h2 id="approval-heading" ref={heading} tabIndex={-1}>
        {done ? "로드맵에 넣었어요" : "로드맵에 넣기 전 확인"}
      </h2>
      {main && (
        <p data-testid="approval-plan">
          대표 계획 '{main}'에 {done ? "넣었습니다" : "넣습니다"}. 대표는 <Link to={paths.roadmap}>로드맵</Link>에서 바꿀 수 있습니다.
        </p>
      )}
      {body()}
    </section>
  );
}

function ItemTable({ items, terms, disabled, onChoose }: { items: ApprovalItem[]; terms: string[]; disabled: boolean; onChoose(key: string, choice: Choice): void }) {
  return (
    <table className="row-table" data-testid="approval-items">
      <thead>
        <tr>
          <th scope="col">넣기</th>
          <th scope="col">후보</th>
          <th scope="col">학기</th>
          <th scope="col">추천 이유·출처</th>
          <th scope="col">확인할 조건</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.key} data-key={item.key} data-blocked={item.blocked !== null}>
            <td className="row-pick">
              <input
                type="checkbox"
                aria-label={`${item.name} 넣기`}
                checked={item.included && !item.blocked}
                disabled={disabled || item.blocked !== null}
                onChange={(e) => onChoose(item.key, { excluded: !e.target.checked })}
              />
            </td>
            <td className="row-name">
              {item.name} <span className="tag">{kindLabels[item.kind]}</span> {item.points && <span className="tag">{expected(item.points)}</span>}
            </td>
            <td className="row-edit">
              <select value={item.term} aria-label={`${item.name} 학기`} disabled={disabled} onChange={(e) => onChoose(item.key, { term: e.target.value })}>
                {[...new Set([item.term, ...terms])].sort().map((term) => (
                  <option key={term} value={term}>
                    {term}
                  </option>
                ))}
              </select>
            </td>
            <td className="row-note">
              {item.reason ?? "추천 이유 자료가 없습니다."}
              {item.requirement && (
                <p className="subtle">
                  졸업 요건: {item.requirement.area} · {item.requirement.status} (<code>{item.requirement.ruleId}</code>)
                </p>
              )}
              {item.source && <SourceText source={item.source} />}
            </td>
            <td className="row-note">
              {item.blocked && <p className="field-error">저장 안 함: {item.blocked}</p>}
              {item.checks.length > 0 && (
                <ul className="problem-list">
                  {item.checks.map((check) => (
                    <li key={check}>{check}</li>
                  ))}
                </ul>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SourceText({ source }: { source: Source }) {
  const url = evidenceUrl(source);
  return (
    <p className="subtle">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {source.label}
        </a>
      ) : (
        source.label
      )}{" "}
      · 확인 {source.checkedOn}
    </p>
  );
}

/** 바뀌는 학기만 전후를 나란히 보여 준다. 학점 합계는 저장 뒤 서버 점검에서 계산한다. */
function DiffTable({ roadmap, catalog, adding }: { roadmap: Roadmap; catalog: Catalog; adding: ApprovalItem[] }) {
  const terms = [...new Set(adding.map((item) => item.term))].sort();
  if (terms.length === 0) return <p data-testid="approval-diff">승인해도 바뀌는 계획이 없습니다.</p>;
  const before = (term: string) => [
    ...roadmap.items.filter((i) => i.term === term).map((i) => catalog.courses.find((c) => c.courseId === i.courseId)?.title ?? i.courseId),
    ...(roadmap.activities ?? []).filter((a) => a.term === term).map((a) => activityName(a.title, a.points)),
  ];
  return (
    <table className="data-table" data-testid="approval-diff">
      <thead>
        <tr>
          <th scope="col">학기</th>
          <th scope="col">변경 전 (저장본 {roadmap.version})</th>
          <th scope="col">승인하면 추가</th>
        </tr>
      </thead>
      <tbody>
        {terms.map((term) => (
          <tr key={term}>
            <td data-label="학기">{term}</td>
            <td data-label="변경 전">{before(term).join(", ") || "계획 없음"}</td>
            <td data-label="승인하면 추가">
              {adding
                .filter((item) => item.term === term)
                .map((item) => activityName(item.name, item.points))
                .join(", ")}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Done({ version, added, onReload }: { version: number; added: ApprovalItem[]; onReload(): void }) {
  return (
    <div role="status" className="approval-done" data-testid="approval-done" data-version={version}>
      <p>승인한 {added.length}개를 로드맵에 저장했습니다(저장본 {version}).</p>
      <ul>
        {added.map((item) => (
          <li key={item.key}>
            {item.term} · {item.name}
          </li>
        ))}
      </ul>
      <div className="buttons">
        <Link className="button primary" to={paths.roadmap}>
          로드맵에서 점검 결과 보기
        </Link>
        <button type="button" onClick={onReload}>
          저장한 계획으로 추천 다시 받기
        </button>
      </div>
    </div>
  );
}
