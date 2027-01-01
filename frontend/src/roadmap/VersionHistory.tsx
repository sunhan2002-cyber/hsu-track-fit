import { useId, useState } from "react";
import { ErrorNotice } from "../components/ErrorNotice";
import { useSessionResource } from "../session/SessionProvider";
import { compareVersions } from "./draft";
import { formatKst } from "./labels";
import type { Roadmap, RoadmapVersion } from "./roadmapApi";
import { termName } from "./terms";
import { useRoadmapApi } from "./useRoadmapApi";

type Props = {
  roadmap: Roadmap;
  /** 저장하지 않은 변경이 있거나 저장하는 중이면 되돌릴 수 없다. */
  locked: boolean;
  nameOf(courseId: string): string;
  /** 고른 저장본을 편집본에 올린다. 저장은 학생이 따로 한다. */
  onRestore(version: RoadmapVersion): void;
};

/** 저장본 이력: 언제, 왜, 무엇을 바꿨는지 보고 예전 계획으로 되돌린다. 열 때만 불러온다. */
export function VersionHistory(props: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby={id}>
      <header className="section-head">
        <h2 id={id}>저장본 이력</h2>
        <button type="button" className="small" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "접기" : "이전 계획 보기"}
        </button>
      </header>
      {open ? <Versions {...props} /> : <p className="sub">저장할 때마다 계획을 남겨 둡니다. 예전 계획으로 되돌릴 수 있습니다.</p>}
    </section>
  );
}

function Versions({ roadmap, locked, nameOf, onRestore }: Props) {
  const roadmapApi = useRoadmapApi();
  const list = useSessionResource((signal) => roadmapApi.versions(roadmap.roadmapId, signal), [roadmap.roadmapId, roadmap.version]);
  if (list.status === "error") return <ErrorNotice title="저장본 이력을 불러오지 못했습니다" error={list.error} onRetry={list.reload} />;
  if (list.status !== "ready") return <p role="status">저장본 이력을 불러오는 중…</p>;
  return (
    <>
      {locked && <p className="hint">저장하지 않은 변경이 있습니다. 먼저 저장하거나 편집을 취소하면 되돌릴 수 있습니다.</p>}
      <ol className="plan-rows versions" data-testid="versions">
        {list.value.map((version, index) => {
          const older = list.value[index + 1];
          return (
            <li key={version.version} data-version={version.version}>
              <div className="row-text">
                <b>
                  저장본 {version.version}
                  {version.version === roadmap.version && " · 지금 계획"}
                </b>
                <small>{formatKst(version.savedAt)}</small>
                {version.reason && <p>{version.reason}</p>}
                <p className="sub">{older ? changeText(older, version, nameOf) : `과목 ${version.items.length}개${version.activities.length > 0 ? `, 활동 ${version.activities.length}개` : ""}`}</p>
              </div>
              {version.version !== roadmap.version && (
                <button type="button" className="small" disabled={locked} onClick={() => onRestore(version)} aria-label={`저장본 ${version.version}의 계획으로 되돌리기`}>
                  되돌리기
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function changeText(older: RoadmapVersion, newer: RoadmapVersion, nameOf: Props["nameOf"]): string {
  const { added, moved, removed } = compareVersions(older, newer);
  const name = (item: { courseId: string | null; title: string | null }) => (item.courseId === null ? (item.title ?? "") : nameOf(item.courseId));
  const parts = [
    ...added.map((item) => `${name(item)} 넣음(${termName(item.term)})`),
    ...moved.map(({ item, from }) => `${name(item)} 옮김(${termName(from)}에서 ${termName(item.term)}로)`),
    ...removed.map((item) => `${name(item)} 뺌`),
  ];
  return parts.length === 0 ? "과목과 학기는 그대로입니다." : parts.slice(0, 6).join(", ") + (parts.length > 6 ? ` 외 ${parts.length - 6}개` : "");
}
