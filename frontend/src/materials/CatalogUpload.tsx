import { Fragment, useState } from "react";
import { nextTerm as termAfter, termName } from "../roadmap/terms";
import { FileChoice, FileReading } from "./FileReading";
import { catalogFile, templates, type CatalogReading, type CatalogText, type Changes, type LoadedCatalog, type Materials, type MaterialsApi } from "./materialsApi";
import { useUpload } from "./useUpload";

const count = (value: number, unit: string) => `${value.toLocaleString("ko-KR")}${unit}`;

/** 학기마다 열리는 과목과 분반의 목록. 무엇이 바뀌는지 먼저 세어 보고 넣는다. */
export function CatalogUpload({ found: { sample, catalogs, nextTerm }, materialsApi, onSaved }: { found: Materials; materialsApi: MaterialsApi; onSaved(): void }) {
  const upload = useUpload<CatalogText, CatalogReading>({ term: nextTerm, sourceUrl: "" }, materialsApi.catalog);
  const [done, setDone] = useState<Changes | null>(null);
  const { text, read, working, error, change } = upload;
  const terms = [...new Set([nextTerm, termAfter(nextTerm), ...catalogs.map(({ term }) => term)])].sort();
  const changes = read?.found.changes;
  const look = (load?: () => Promise<File>) => {
    setDone(null);
    upload.preview(load);
  };
  return (
    <section aria-labelledby="catalog-upload">
      <header className="section-head">
        <h2 id="catalog-upload">학기 과목 목록</h2>
        <a className="button small" href={templates.catalog} download>
          과목 목록 양식 받기
        </a>
      </header>
      <p className="sub">학생이 로드맵에 과목을 담고 시간표와 이수구분을 확인할 때 쓰는 목록입니다. 학기가 바뀔 때마다 그 학기의 전체 목록을 올려 주세요.</p>
      {catalogs.length > 0 && (
        <ul className="marks" data-testid="loaded-catalogs">
          {catalogs.map((catalog) => (
            <Loaded key={catalog.catalogId} catalog={catalog} sample={sample} />
          ))}
        </ul>
      )}
      <form
        className="add-item"
        aria-label="과목 목록 올리기"
        onSubmit={(event) => {
          event.preventDefault();
          look();
        }}
      >
        <label>
          학기
          <select value={text.term} disabled={working} onChange={(event) => change({ term: event.target.value })}>
            {terms.map((term) => (
              <option key={term} value={term}>
                {termName(term)}
              </option>
            ))}
          </select>
        </label>
        <label className="long">
          확인한 주소 (선택)
          <input type="url" pattern="https://.*" maxLength={500} value={text.sourceUrl} disabled={working} placeholder="https://www.hansung.ac.kr/…" onChange={(event) => change({ sourceUrl: event.target.value })} />
        </label>
        <FileChoice upload={upload} button="무엇이 바뀌는지 보기" onExample={sample ? () => look(() => materialsApi.example("catalog")) : null} />
      </form>
      {done && (
        <p className="notice" role="status">
          {termName(done.term)} 과목 목록을 넣었습니다. 과목 {count(done.courses, "개")}, 분반 {count(done.sections, "개")}가 있습니다.
        </p>
      )}
      <FileReading found={read?.found} error={error}>
        {changes && (
          <section aria-labelledby="catalog-changes" data-testid="catalog-changes">
            <h3 id="catalog-changes">{termName(changes.term)} 목록에서 바뀌는 것</h3>
            <p className="sub" role="status">
              파일에 과목 {count(changes.courses, "개")}, 분반 {count(changes.sections, "개")}가 있습니다. 아직 넣지 않았습니다.
            </p>
            <ChangeList changes={changes} unknown={read!.found.unknown} />
            {sample ? (
              <p className="empty-box">시연은 여기까지입니다. 과목 목록은 모든 학생이 함께 쓰는 자료라 시연에서는 바꾸지 않습니다.</p>
            ) : (
              <div className="confirm-box" role="group" aria-label="과목 목록 넣기">
                <p>넣으면 모든 학생의 과목 찾기와 계획 점검에 바로 쓰입니다.{read!.text.sourceUrl === "" && " 확인한 주소를 적지 않아 학생에게 ‘개설 미확인’으로 보입니다."}</p>
                <button
                  type="button"
                  className="primary"
                  disabled={working}
                  onClick={() =>
                    upload.save(({ changes: saved }) => {
                      setDone(saved);
                      onSaved();
                    })
                  }
                >
                  {working ? "넣는 중…" : "이 목록 넣기"}
                </button>
              </div>
            )}
          </section>
        )}
      </FileReading>
    </section>
  );
}

function Loaded({ catalog: { catalogId, term, courses, sections, checkedOn, verified, sourceUrl }, sample }: { catalog: LoadedCatalog; sample: boolean }) {
  return (
    <li>
      <div className="row-text">
        <b>{termName(term)}</b>
        <small>
          과목 {count(courses, "개")}, 분반 {count(sections, "개")} · {checkedOn} 확인 ·{" "}
          {sourceUrl ? (
            <a href={sourceUrl} target="_blank" rel="noreferrer">
              확인한 곳
            </a>
          ) : (
            "확인한 주소 없음"
          )}
          {!verified && " · 학생에게 ‘개설 미확인’으로 보임"}
        </small>
      </div>
      {!sample && (
        <a className="button small" href={catalogFile(catalogId)} download aria-label={`${termName(term)} 목록 받기`}>
          지금 목록 받기
        </a>
      )}
    </li>
  );
}

function ChangeList({ changes, unknown }: { changes: Changes; unknown: CatalogReading["unknown"] }) {
  const { added, updated, unchanged, unlisted, missingObjective, renamed } = changes;
  const before = updated + unchanged + unlisted;
  const rows: [string, number][] = [["새로 들어가는 분반", added], ["내용이 바뀌는 분반", updated], ["그대로인 분반", unchanged], ["이 파일에 없어 빠지는 분반", unlisted], ["수업목표가 없는 분반", missingObjective]];
  return (
    <>
      <dl className="facts">
        {rows.map(([name, value]) => (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd>{count(value, "개")}</dd>
          </Fragment>
        ))}
      </dl>
      {unlisted > 0 && (
        <p className={unlisted * 2 > before ? "notice" : undefined}>
          {unlisted * 2 > before && <b>지금 목록의 절반이 넘게 빠집니다. 일부 과목만 든 파일이 아닌지 확인해 주세요. </b>}
          빠지는 분반은 지우지 않고, 이미 담은 학생에게 ‘확인 필요’로 알립니다.
        </p>
      )}
      {renamed.length > 0 && <p>이름이나 학점이 바뀌는 과목 {renamed.length}개: {renamed.join(", ")}</p>}
      {unknown.length > 0 && (
        <div>
          <p>앱이 모르는 값입니다. 그 칸만 비우고 분반은 넣습니다.</p>
          <ul className="track-notes">
            {unknown.map(({ column, value, rows: lines }) => (
              <li key={`${column}:${value}`}>
                {column} ‘{value}’ {count(lines, "줄")}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
