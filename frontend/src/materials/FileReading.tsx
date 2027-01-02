import type { ReactNode } from "react";
import { ErrorNotice } from "../components/ErrorNotice";
import type { Reading } from "./materialsApi";
import type { useUpload } from "./useUpload";

type Upload = Pick<ReturnType<typeof useUpload<unknown, Reading>>, "input" | "file" | "working" | "choose">;

/** 표 파일을 고르고 미리 보는 줄. 시연에서는 양식에 든 예시로도 해 볼 수 있다. */
export function FileChoice({ upload: { input, file, working, choose }, button, onExample }: { upload: Upload; button: string; onExample: (() => void) | null }) {
  return (
    <>
      <label>
        표 파일
        <input ref={input} type="file" accept=".xlsx,.xls,.csv" required={file === null} disabled={working} onChange={(event) => choose(event.target.files?.[0] ?? null)} />
      </label>
      <div className="buttons">
        <button type="submit" className="primary" disabled={working}>
          {working ? "읽는 중…" : button}
        </button>
        {onExample && (
          <button type="button" disabled={working} onClick={onExample}>
            예시로 해 보기
          </button>
        )}
      </div>
      <p className="hint">
        {file ? `고른 파일: ${file.name}. 파일을 고쳐 저장했으면 다시 골라 주세요.` : "엑셀(.xlsx, .xls)이나 CSV 파일을 10MB까지 올릴 수 있습니다. 올린 파일은 읽기만 하고 남기지 않습니다."}
      </p>
    </>
  );
}

/** 읽은 결과. 고칠 곳이 있으면 줄 번호와 함께 알리고, 없으면 미리 본 것(children)을 보여 준다. 공개하거나 넣지 못한 까닭은 단추 바로 아래인 맨 끝에 적는다. */
export function FileReading({ found, error, children }: { found: Reading | undefined; error: unknown; children: ReactNode }) {
  return (
    <>
      {found && found.problemCount === 0 && found.unread.length > 0 && <p className="hint">읽지 않은 열: {found.unread.join(", ")}. 이 열의 내용은 저장하지 않습니다.</p>}
      {found && (found.problemCount > 0 ? <Problems found={found} /> : children)}
      {error !== null && <ErrorNotice title="파일을 올리지 못했습니다" error={error} />}
    </>
  );
}

const Problems = ({ found: { problemCount, problems } }: { found: Reading }) => (
  <div className="error-notice" role="alert" data-testid="file-problems">
    <p className="error-title">고칠 곳이 {problemCount}개 있어 아무것도 올리지 않았습니다</p>
    <ul className="track-notes">
      {problems.map(({ line, message }, index) => (
        <li key={index}>
          {line !== null && <b>{line}번째 줄 </b>}
          {message}
        </li>
      ))}
    </ul>
    {problemCount > problems.length && <p>앞의 {problems.length}개만 적었습니다.</p>}
    <p>파일을 고쳐 저장한 뒤 다시 골라 주세요.</p>
  </div>
);
