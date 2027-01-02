import { useState } from "react";
import { Link } from "react-router";
import { isApiError } from "../api/client";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import { useReloadPlan } from "../plan/PlanProvider";
import { plainDay } from "../roadmap/labels";
import { planLink } from "../roadmap/PlanPicker";
import { useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useAction } from "../session/useAction";
import type { Brought, ExploreApi, SharedRoadmap } from "./exploreApi";
import { SharedBody, Tags, usedText } from "./SharedBody";

type Props = { id: string; student: Student; exploreApi: ExploreApi; list: string; onReported(): void };

const madeBy = { school: "학교 교육과정표로 만든 추천 로드맵", center: "센터가 올린 로드맵", student: "학생이 익명으로 공개한 로드맵" } as const;

/** 공개 로드맵 하나를 열어 보고 내 계획안으로 가져온다. */
export function SharedView({ id, student, exploreApi, list, onReported }: Props) {
  const loaded = useSessionResource((signal) => exploreApi.view(id, signal), [id]);
  const back = <Link to={{ pathname: paths.explore, search: list }}>목록으로 돌아가기</Link>;
  if (loaded.status === "error" && isApiError(loaded.error, "SHARED_ROADMAP_NOT_FOUND")) {
    return <p className="empty-box">공개를 거뒀거나 내려간 로드맵이라 볼 수 없습니다. {back}</p>;
  }
  return (
    <>
      <p>{back}</p>
      {loaded.status === "error" && <ErrorNotice title="로드맵을 불러오지 못했습니다" error={loaded.error} onRetry={loaded.reload} />}
      {loaded.status === "loading" && <p role="status">로드맵을 불러오는 중…</p>}
      {loaded.status === "ready" && <Opened roadmap={loaded.value} student={student} exploreApi={exploreApi} onReported={onReported} />}
    </>
  );
}

function Opened({ roadmap, student, exploreApi, onReported }: { roadmap: SharedRoadmap } & Omit<Props, "id" | "list">) {
  const { shareId, kind, mine, roadmapId, title, publishedAt } = roadmap;
  const reloadPlan = useReloadPlan();
  const { working, error, run } = useAction();
  const [brought, setBrought] = useState<Brought | null>(null);
  useHeadline(title);
  const bring = () =>
    run(() => exploreApi.bring(shareId), (value) => {
      setBrought(value);
      reloadPlan(); // 첫 계획이면 '내 계획' 패널의 대표 계획이 된다
    });
  return (
    <>
      <section aria-label="이 로드맵 가져오기">
        <Tags of={roadmap} />
        <p className="sub">{[madeBy[kind], publishedAt && `${plainDay(publishedAt)} 공개 · ${usedText(roadmap)}`].filter(Boolean).join(" · ")}</p>
        {brought ? (
          <Result brought={brought} />
        ) : (
          <div className="next-due">
            <p>새 계획안으로 만들며 지금 계획은 그대로 둡니다. 학기는 내 학년에 맞추고, 이미 들은 과목과 지난 학기의 선택 과목은 뺍니다.</p>
            <button type="button" className="primary" disabled={working} onClick={bring}>
              {working ? "가져오는 중…" : "내 계획안으로 가져오기"}
            </button>
          </div>
        )}
        {error !== null && <ErrorNotice title="가져오지 못했습니다" error={error} />}
      </section>
      <section aria-labelledby="shared-body">
        <h2 id="shared-body">학년과 학기별 계획</h2>
        <SharedBody roadmap={roadmap} />
      </section>
      {mine ? (
        <p>
          내가 공개한 로드맵입니다.{" "}
          {roadmapId === null ? <Link to={paths.materials}>자료 올리기에서 내리기</Link> : <Link to={{ pathname: paths.explore, search: `?${new URLSearchParams({ share: roadmapId })}` }}>공개한 내용 고치거나 거두기</Link>}
        </p>
      ) : (
        kind === "student" && !student.isSynthetic && <Report send={() => exploreApi.report(shareId)} onReported={onReported} />
      )}
    </>
  );
}

/** 새 계획안에 담은 것과 옮기거나 뺀 것을 빠짐없이 알린다. */
function Result({ brought: { roadmap, moved, left } }: { brought: Brought }) {
  const activities = roadmap.activities ?? [];
  return (
    <div className="notice" role="status" data-testid="brought">
      <p>
        <b>'{roadmap.name}' 계획안을 만들었습니다.</b> {amountOf(roadmap.items.length, activities.length)}를 담았고, {roadmap.isMain ? "첫 계획이라 대표 계획이 됐습니다." : "대표 계획은 그대로입니다."}
      </p>
      {moved.length > 0 && <p>내게는 지난 학기인 필수 과목과 활동 {moved.length}개를 다음에 오는 같은 학기로 옮겼습니다: {moved.join(", ")}</p>}
      {left.length > 0 && (
        <details>
          <summary>넣지 않은 과목 {left.length}개와 까닭</summary>
          <ul className="track-notes">
            {left.map(({ title, reason }, index) => (
              <li key={index}>
                {title} · {reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      <Link className="button primary" to={{ pathname: paths.roadmap, ...planLink(roadmap) }}>
        내 계획안에서 보기
      </Link>
    </div>
  );
}

const amountOf = (courses: number, activities: number) => [courses > 0 && `과목 ${courses}개`, activities > 0 && `활동 ${activities}개`].filter(Boolean).join("와 ");

function Report({ send, onReported }: { send(): Promise<void>; onReported(): void }) {
  const [asking, setAsking] = useState(false);
  const { working, error, run } = useAction();
  if (!asking) {
    return (
      <p>
        <button type="button" className="link-button" onClick={() => setAsking(true)}>
          이 로드맵 신고하기
        </button>
      </p>
    );
  }
  return (
    <div className="confirm-box" role="group" aria-label="신고 확인">
      <p>개인정보나 부적절한 내용이 있나요? 신고하면 내 목록에서 바로 사라지고 되돌릴 수 없습니다. 세 명이 신고하면 누구에게도 보이지 않습니다.</p>
      <button type="button" className="primary" disabled={working} onClick={() => run(send, onReported)}>
        {working ? "신고하는 중…" : "신고하기"}
      </button>
      <button type="button" disabled={working} onClick={() => setAsking(false)}>
        신고하지 않기
      </button>
      {error !== null && <ErrorNotice title="신고하지 못했습니다" error={error} />}
    </div>
  );
}
