import { ApiError } from "../api/client";

type Props = {
  title: string;
  error: unknown;
  onRetry?: () => void;
  retryLabel?: string;
};

/** 실패를 실패로 보여 준다. 서버 오류 코드와 요청 ID를 함께 적어 문의·로그 대조가 가능하게 한다. */
export function ErrorNotice({ title, error, onRetry, retryLabel = "다시 시도" }: Props) {
  const api = error instanceof ApiError ? error : null;
  const message = api?.message ?? (error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.");
  return (
    <div className="error-notice" role="alert">
      <p className="error-title">{title}</p>
      <p>{message}</p>
      {api && (
        <p className="error-meta">
          오류 코드 <code>{api.code}</code>
          {api.status !== null && <> · HTTP {api.status}</>}
          {api.requestId && (
            <>
              {" "}
              · 요청 ID <code>{api.requestId}</code>
            </>
          )}
        </p>
      )}
      {onRetry && (
        <button type="button" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}
