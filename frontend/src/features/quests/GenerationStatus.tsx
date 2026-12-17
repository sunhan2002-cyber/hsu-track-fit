import { isAbortError } from "../../api/client";
import { useEffect, useState } from "react";
import { type GenerationJob, type QuestApi } from "./contracts";
import { Failure, Notice } from "./QuizUi";

export function GenerationStatus({ api, jobId, documentId, showQuests }: {
  api: QuestApi; jobId: string; documentId: string; showQuests: () => void;
}) {
  const [job, setJob] = useState<GenerationJob>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const result = await api.generationJob(jobId, controller.signal);
        if (controller.signal.aborted) return;
        setJob(result);
        if (result.stage === "generate" && result.documentId === documentId &&
            (result.status === "queued" || result.status === "running")) {
          timer = setTimeout(() => void poll(), 2000);
        }
      } catch (error) {
        if (!controller.signal.aborted && !isAbortError(error)) setFailure({ error });
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [api, jobId, documentId, revision]);

  if (failure) return <Failure error={failure.error} retry={() => {
    setFailure(undefined);
    setRevision((previous) => previous + 1);
  }} />;
  if (!job) return <Notice>문항 생성 상태를 확인하고 있습니다…</Notice>;
  if (job.stage !== "generate" || job.documentId !== documentId) {
    return <p className="quiz-error" role="alert">이 자료에 해당하는 문항 생성 작업이 아닙니다.</p>;
  }
  if (job.status === "failed") {
    return <p className="quiz-error" role="alert">
      문항 생성에 실패했습니다. 학습 자료 화면에서 다시 요청할 수 있습니다.
      {job.errorCode && <> ({job.errorCode})</>}
    </p>;
  }
  if (job.status === "succeeded") return <div className="quiz-stack">
    <Notice>문항 생성이 끝났습니다.</Notice>
    <button type="button" onClick={showQuests}>생성 문항 목록 갱신</button>
  </div>;
  return <Notice>{job.status === "queued" ? "문항 생성 순서를 기다리고 있습니다." : "문항을 생성하고 있습니다…"}</Notice>;
}
