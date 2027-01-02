import { useState } from "react";
import { Link } from "react-router";
import { paths } from "../app/paths";
import { centerLabels, type CenterLabel, type SharedRoadmap } from "../explore/exploreApi";
import { SharedBody, Tags } from "../explore/SharedBody";
import { TrackSelect } from "../tracks/FindCombos";
import type { Directory } from "../tracks/tracksApi";
import { FileChoice, FileReading } from "./FileReading";
import { templates, type MaterialsApi, type RoadmapReading, type RoadmapText } from "./materialsApi";
import { useUpload } from "./useUpload";

const BLANK: RoadmapText = { label: "센터 추천", title: "", job: "", intro: "", primary: "", secondary: "" };
/** 양식에 든 예시(server/materials.py의 template)에 붙이는 글. */
const EXAMPLE: RoadmapText = { label: "취업한 졸업생", title: "예시: 앱 개발자로 취업한 졸업생", job: "모바일 앱 개발자", intro: "화면을 살펴보려고 지어낸 로드맵입니다.", primary: "V021", secondary: "" };

/** 추천 로드맵과 졸업생 로드맵을 표 파일로 올린다. 학생에게 보일 모습을 먼저 보고 공개한다. */
export function RoadmapUpload({ sample, tracks, materialsApi, onSaved }: { sample: boolean; tracks: Directory["tracks"]; materialsApi: MaterialsApi; onSaved(): void }) {
  const upload = useUpload<RoadmapText, RoadmapReading>(BLANK, materialsApi.roadmap);
  const [done, setDone] = useState<SharedRoadmap | null>(null);
  const { text, read, working, error, change } = upload;
  const preview = read?.found.preview;
  const look = (load?: () => Promise<File>, chosen?: RoadmapText) => {
    setDone(null);
    upload.preview(load, chosen);
  };
  return (
    <section aria-labelledby="roadmap-upload">
      <header className="section-head">
        <h2 id="roadmap-upload">추천·졸업생 로드맵</h2>
        <a className="button small" href={templates.roadmap} download>
          로드맵 양식 받기
        </a>
      </header>
      <p className="sub">표 파일 하나가 로드맵 하나입니다. 공개하면 학생이 로드맵 찾기에서 보고 자기 계획안으로 가져갑니다.</p>
      <form
        className="add-item"
        aria-label="로드맵 올리기"
        onSubmit={(event) => {
          event.preventDefault();
          look();
        }}
      >
        <label>
          구분
          <select value={text.label} disabled={working} onChange={(event) => change({ label: event.target.value as CenterLabel })}>
            {centerLabels.map((label) => (
              <option key={label}>{label}</option>
            ))}
          </select>
        </label>
        <label className="long">
          제목
          <input required minLength={2} maxLength={40} value={text.title} disabled={working} placeholder="예: 데이터 분석가로 취업한 졸업생" onChange={(event) => change({ title: event.target.value })} />
        </label>
        <TrackSelect label="제1트랙" empty="정하지 않음" value={text.primary || null} tracks={tracks} disabled={working} onChange={(code) => change({ primary: code ?? "", secondary: code === null || code === text.secondary ? "" : text.secondary })} />
        <TrackSelect label="제2트랙" empty="없음" value={text.secondary || null} tracks={tracks.filter(({ code }) => code !== text.primary)} disabled={working || !text.primary} onChange={(code) => change({ secondary: code ?? "" })} />
        <label>
          진로
          <input maxLength={40} value={text.job} disabled={working} placeholder="예: 데이터 분석가" onChange={(event) => change({ job: event.target.value })} />
        </label>
        <label className="wide">
          소개
          <textarea maxLength={200} value={text.intro} disabled={working} placeholder="어떤 학생에게 도움이 되는지 200자 안으로 적어 주세요." onChange={(event) => change({ intro: event.target.value })} />
        </label>
        <FileChoice upload={upload} button="학생에게 보일 모습 보기" onExample={sample ? () => look(() => materialsApi.example("roadmap"), EXAMPLE) : null} />
      </form>
      {done && (
        <p className="notice" role="status">
          ‘{done.title}’을 공개했습니다. <Link to={{ pathname: paths.explore, search: `?${new URLSearchParams({ id: done.shareId })}` }}>로드맵 찾기에서 보기</Link>
        </p>
      )}
      <FileReading found={read?.found} error={error}>
        {preview && (
          <section aria-labelledby="roadmap-preview" data-testid="roadmap-preview">
            <h3 id="roadmap-preview">{preview.title}</h3>
            <Tags of={preview} />
            <p className="sub" role="status">
              학생에게 이렇게 보입니다. 아직 공개하지 않았습니다.
            </p>
            <Notes found={read!.found} />
            <SharedBody roadmap={preview} />
            <form
              className="confirm-box"
              aria-label="로드맵 공개"
              onSubmit={(event) => {
                event.preventDefault();
                upload.save(({ preview: saved }) => {
                  setDone(saved);
                  change({ title: "", job: "", intro: "" });
                  onSaved();
                });
              }}
            >
              <label className="check-line">
                <input type="checkbox" required disabled={working} />
                이름, 학번, 성적이 들어 있지 않고, 졸업생의 로드맵이면 본인의 동의를 받았습니다.
              </label>
              {sample && <p className="hint">시연에서 공개한 로드맵은 이 브라우저의 시연 안에서만 보입니다.</p>}
              <button type="submit" className="primary" disabled={working}>
                {working ? "공개하는 중…" : "학생에게 공개하기"}
              </button>
            </form>
          </section>
        )}
      </FileReading>
    </section>
  );
}

/** 파일에 적은 것과 달라지는 곳. */
function Notes({ found: { unmatched, renamed } }: { found: RoadmapReading }) {
  return (
    <>
      {unmatched.length > 0 && (
        <p>
          앱의 과목 목록에서 찾지 못한 과목 {unmatched.length}개: {unmatched.join(", ")}. 이대로 공개해도 보이지만 학생이 가져갈 때는 빠집니다. 과목코드를 적으면 찾을 수 있습니다.
        </p>
      )}
      {renamed.length > 0 && (
        <p>
          과목코드를 따라 이름을 바꾼 과목 {renamed.length}개: {renamed.map(({ written, course }) => `‘${written}’을 ‘${course}’로`).join(", ")}. 다른 과목이면 과목코드를 고쳐 주세요.
        </p>
      )}
    </>
  );
}
