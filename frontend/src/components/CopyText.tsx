import { useState } from "react";

/**
 * 긴 글을 복사하는 단추와 그 결과. 단추와 결과를 놓는 자리가 달라 따로 돌려준다.
 * 앱 안 브라우저처럼 복사를 막아 둔 곳에서는 글을 직접 고를 수 있게 보인다.
 */
export function useCopyText(text: string) {
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const copy = () => {
    if (navigator.clipboard) void navigator.clipboard.writeText(text).then(() => setCopied("done"), () => setCopied("failed"));
    else setCopied("failed");
  };
  const result =
    copied === "done" ? (
      <p role="status">글로 복사했습니다. 메일이나 메신저에 붙여 넣으세요.</p>
    ) : copied === "failed" ? (
      <label className="copy-box">
        이 브라우저에서는 바로 복사하지 못했습니다. 아래 글을 길게 눌러 복사하세요.
        <textarea readOnly rows={8} value={text} onFocus={(event) => event.target.select()} />
      </label>
    ) : null;
  return { copy, result };
}
