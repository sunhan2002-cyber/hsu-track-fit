import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError, isAbortError } from "../api/client";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { useHeadline } from "../components/Page";
import type { Course } from "../roadmap/roadmapApi";
import { formatKst } from "../roadmap/labels";
import { useRoadmapApi } from "../roadmap/useRoadmapApi";
import { useConfirmScope, useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { createDocumentsApi, type DocumentsApi, type DocumentSummary, type Job } from "./documentsApi";
import { checkFile, documentStatusLabel, failureLabel, formatBytes, inProgress, pdfRules, pollTiming } from "./pdfRules";

/*
 * 학습 자료 (W1R2-GH-05 / W1-FIX-GH-03).
 * 과목을 고르고 PDF 한 개를 올린 뒤, 202로 받은 jobId를 2초 간격으로 조회해 추출 결과(ready/failed)를 보여 준다.
 * 파일 검사·추출·재시도 가능 여부는 서버(재겸)·원광 엔진의 판정만 따른다. 문항 생성은 추출이 끝난 자료에서만 요청한다.
 * 화면은 학생·세션 세대(epoch)마다 새로 만들어지므로(DocumentsPage의 key), 학생이 바뀌면 진행 중 요청과 조회가 모두 멈춘다.
 */

function useDocumentsApi(): DocumentsApi {
  const { api } = useSession();
  return useMemo(() => createDocumentsApi(api), [api]);
}

/** 모든 요청을 이 화면이 사라질 때 함께 취소한다. 취소 후 도착한 값은 공통 client가 버린다. */
function useRequestScope() {
  const controllers = useRef(new Set<AbortController>());
  useEffect(() => {
    const set = controllers.current;
    return () => {
      for (const controller of set) controller.abort();
      set.clear();
    };
  }, []);
  return useCallback(<T,>(run: (signal: AbortSignal) => Promise<T>) => {
    const controller = new AbortController();
    controllers.current.add(controller);
    return run(controller.signal).finally(() => controllers.current.delete(controller));
  }, []);
}

/** 화면 아래쪽에 열리는 확인 상자·본문 패널로 초점을 옮긴다. 좁은 화면에서 표 아래에 열려도 바로 보이게 한다. */
function useFocusOnOpen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}

const isUnknownOutcome = (error: unknown) =>
  error instanceof ApiError && (error.kind === "network" || error.kind === "timeout" || error.kind === "invalid_response");

/**
 * 서버는 현재 학생의 것이 아닌 자료·작업을 404로 답한다(계약 week1-v1). 다른 탭에서 학생이 바뀌었을 수 있으므로
 * 404를 받으면 서버의 현재 학생을 다시 확인한다. 학생이 바뀌었으면 화면이 새 학생 기준으로 다시 만들어진다.
 */
const isScopeMiss = (error: unknown) => error instanceof ApiError && error.status === 404;

const studentMismatch = () =>
  new ApiError("invalid_response", null, "STUDENT_MISMATCH", "다른 학생의 자료 응답이라 표시하지 않았습니다. 서버의 현재 학생을 다시 확인합니다.", null);

/** 현재 학생의 자료 목록. 다시 불러오는 동안에도 이전 목록을 그대로 보여 준다(조회 때마다 깜빡이지 않게). */
function useDocumentList(api: DocumentsApi, student: Student) {
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const [state, setState] = useState<{ documents: DocumentSummary[] | null; error: unknown; loading: boolean }>({
    documents: null,
    error: null,
    loading: true,
  });
  const controllerRef = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const startedEpoch = epoch;
    setState((previous) => ({ ...previous, loading: true }));
    api.list(controller.signal).then(
      (documents) => {
        if (controller.signal.aborted || !isCurrentEpoch(startedEpoch)) return;
        if (documents.some((d) => d.studentId !== student.studentId)) {
          verifyWithServer();
          setState((previous) => ({ ...previous, loading: false, error: studentMismatch() }));
          return;
        }
        setState({ documents, error: null, loading: false });
      },
      (error: unknown) => {
        if (isAbortError(error) || controller.signal.aborted || !isCurrentEpoch(startedEpoch)) return;
        setState((previous) => ({ ...previous, loading: false, error }));
      },
    );
  }, [api, epoch, isCurrentEpoch, verifyWithServer, student.studentId]);

  useEffect(() => {
    refresh();
    return () => controllerRef.current?.abort();
  }, [refresh]);

  return { ...state, refresh };
}

type Selection = { documentId: string; mode: "open" | "delete" } | null;
type ActionFailure = { documentId: string; title: string; error: unknown } | null;

export function DocumentsWorkspace({ student }: { student: Student }) {
  const api = useDocumentsApi();
  const roadmapApi = useRoadmapApi();
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const scope = useRequestScope();
  const confirmScope = useConfirmScope();
  const list = useDocumentList(api, student);
  const courses = useSessionResource(async (signal) => {
    const [catalog, roadmaps] = await Promise.all([roadmapApi.catalog(signal), roadmapApi.list(signal)]);
    const planned = new Set(roadmaps.flatMap((r) => r.items.map((i) => i.courseId)));
    return { courses: catalog.courses, planned };
  });

  /** 이 탭에서 올리거나 다시 시도한 자료의 작업 ID. 새로고침 뒤에는 없으므로 자료 상태를 직접 조회한다. */
  const [jobs, setJobs] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const uploadingRef = useRef(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const retryingRef = useRef(false);
  const [actionFailure, setActionFailure] = useState<ActionFailure>(null);
  // 열어 둔 자료는 주소(?documentId=)에도 남긴다. 다른 화면(문항 검수 등)에서 이 자료로 바로 올 수 있고, 새로고침해도 다시 열린다.
  const [params, setParams] = useSearchParams();
  const linkedId = params.get("documentId");
  const [selection, setSelectionState] = useState<Selection>(() => (linkedId ? { documentId: linkedId, mode: "open" } : null));
  const setSelection = (next: Selection) => {
    setSelectionState(next);
    setParams(
      (previous) => {
        const updated = new URLSearchParams(previous);
        if (next?.mode === "open") updated.set("documentId", next.documentId);
        else updated.delete("documentId");
        return updated;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  const courseList = courses.status === "ready" ? courses.value.courses : [];
  const courseName = (courseId: string) => courseList.find((c) => c.courseId === courseId)?.title ?? courseId;

  const documents = list.documents ?? [];
  const busy = documents.find((d) => inProgress(d.status));
  const ready = documents.filter((d) => d.status === "ready").length;
  useHeadline(
    list.documents === null ? null
      : documents.length === 0 ? "공부할 PDF를 올려 볼까요?"
      : ready === 0 ? "올린 자료를 확인해 주세요"
      : `자료 ${ready}개로 문항을 만들 수 있어요`,
  );

  async function upload(courseId: string, file: File): Promise<boolean> {
    if (uploadingRef.current) return false;
    uploadingRef.current = true;
    setUploading(true);
    setUploadError(null);
    setNotice(null);
    const startedEpoch = epoch;
    try {
      const queued = await scope(async (signal) => {
        await confirmScope(signal); // 화면이 모르는 사이 바뀐 다른 학생의 자료로 올라가지 않게 한다
        return api.upload(courseId, file, signal);
      });
      if (!isCurrentEpoch(startedEpoch)) return false;
      setJobs((previous) => ({ ...previous, [queued.documentId]: queued.jobId }));
      setNotice(`${file.name}을(를) ${courseName(courseId)} 자료로 올렸습니다. 본문 추출 결과는 아래 목록의 상태에 나옵니다.`);
      list.refresh();
      return true;
    } catch (error) {
      if (isAbortError(error) || !isCurrentEpoch(startedEpoch)) return false;
      setUploadError(error);
      // 응답을 받지 못했으면 서버에 저장됐을 수도 있다. 목록을 다시 불러와 학생이 확인하게 한다.
      if (isUnknownOutcome(error)) list.refresh();
      return false;
    } finally {
      uploadingRef.current = false;
      if (isCurrentEpoch(startedEpoch)) setUploading(false);
    }
  }

  async function retry(document: DocumentSummary) {
    if (retryingRef.current) return;
    retryingRef.current = true;
    setRetrying(document.documentId);
    setActionFailure(null);
    setNotice(null);
    const startedEpoch = epoch;
    try {
      const queued = await scope((signal) => api.retry(document.documentId, signal));
      if (!isCurrentEpoch(startedEpoch)) return;
      setJobs((previous) => ({ ...previous, [queued.documentId]: queued.jobId }));
      setNotice(`${document.filename}의 본문 추출을 다시 요청했습니다. 결과는 아래 목록의 상태에 나옵니다.`);
    } catch (error) {
      if (isAbortError(error) || !isCurrentEpoch(startedEpoch)) return;
      setActionFailure({ documentId: document.documentId, title: `${document.filename}을(를) 다시 시도하지 못했습니다.`, error });
      if (isScopeMiss(error)) verifyWithServer();
    } finally {
      retryingRef.current = false;
      if (isCurrentEpoch(startedEpoch)) {
        setRetrying(null);
        list.refresh();
      }
    }
  }

  const selected = selection && documents.find((d) => d.documentId === selection.documentId);

  return (
    <div className="documents-workspace">
      <section aria-labelledby="upload-heading">
        <h2 id="upload-heading">자료 올리기</h2>
        {courses.status === "error" ? (
          <ErrorNotice title="과목 목록을 불러오지 못했습니다." error={courses.error} onRetry={courses.reload} />
        ) : courses.status !== "ready" ? (
          <p role="status">과목 목록을 불러오는 중…</p>
        ) : (
          <UploadForm
            courses={courses.value.courses}
            planned={courses.value.planned}
            uploading={uploading}
            blockedReason={busy ? `${busy.filename}을(를) 처리하는 중입니다. 끝난 뒤 다음 파일을 올릴 수 있습니다(한 번에 하나씩 처리).` : null}
            onUpload={upload}
          />
        )}
        {uploadError !== null && (
          <>
            <ErrorNotice title="파일을 올리지 못했습니다." error={uploadError} />
            <UploadErrorHint error={uploadError} />
          </>
        )}
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <p className="hint">
          한 번에 하나씩, 최대 {formatBytes(pdfRules.maxFileBytes)}, {pdfRules.maxPages}쪽까지 올릴 수 있습니다. 글자를 고를 수 있는 PDF만 처리하며 스캔한
          이미지는 아직 읽지 못합니다.
        </p>
      </section>

      <section aria-labelledby="documents-heading">
        <h2 id="documents-heading">올린 자료</h2>
        {list.error !== null && (
          <ErrorNotice
            title={list.documents ? "자료 목록을 다시 불러오지 못했습니다. 아래는 마지막으로 불러온 목록입니다." : "자료 목록을 불러오지 못했습니다."}
            error={list.error}
            onRetry={list.refresh}
          />
        )}
        {list.documents === null ? (
          list.error === null && <p role="status">자료 목록을 불러오는 중…</p>
        ) : documents.length === 0 ? (
          <p className="sub" data-testid="no-documents">아직 올린 자료가 없습니다.</p>
        ) : (
          <ul className="files" data-testid="documents">
            {documents.map((document) => (
              <li key={document.documentId} data-document-id={document.documentId} data-status={document.status}>
                <div className="row-text">
                  <b>{document.filename}</b>
                  <small>
                    <span>{courseName(document.courseId)}</span> · {formatBytes(document.byteSize)} · {formatKst(document.createdAt)}
                  </small>
                  <div className="file-status" data-testid="document-status">
                    <strong>{documentStatusLabel(document.status)}</strong>
                    {document.status === "failed" && (
                      <span className="failure">
                        {" "}
                        {failureLabel(document.failureCode)} {document.failureCode && <code>{document.failureCode}</code>}
                      </span>
                    )}
                    {inProgress(document.status) && (
                      <ProgressWatcher
                        key={`${document.documentId}:${jobs[document.documentId] ?? "document"}`}
                        api={api}
                        documentId={document.documentId}
                        jobId={jobs[document.documentId]}
                        onSettled={list.refresh}
                        onScopeMiss={verifyWithServer}
                      />
                    )}
                  </div>
                </div>
                <DocumentActions
                  document={document}
                  retrying={retrying === document.documentId}
                  retryDisabled={retrying !== null || busy !== undefined}
                  onOpen={() => setSelection({ documentId: document.documentId, mode: "open" })}
                  onRetry={() => void retry(document)}
                  onDelete={() => setSelection({ documentId: document.documentId, mode: "delete" })}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      {actionFailure && <ErrorNotice title={actionFailure.title} error={actionFailure.error} />}
      {selection?.mode === "open" && list.documents !== null && !selected && (
        <p className="notice" role="status" data-testid="linked-missing">
          주소에 있는 자료를 이 학생의 자료에서 찾지 못했습니다. 지워졌거나 다른 학생의 자료일 수 있습니다.{" "}
          <button type="button" onClick={() => setSelection(null)}>
            닫기
          </button>
        </p>
      )}

      {selected && selection?.mode === "delete" && (
        <DeleteConfirm
          key={selected.documentId}
          api={api}
          document={selected}
          scope={scope}
          onCancel={() => setSelection(null)}
          onDeleted={() => {
            setSelection(null);
            setNotice(`${selected.filename}과(와) 이 자료로 만든 문항·풀이 기록을 지웠습니다.`);
            list.refresh();
          }}
        />
      )}
      {selected && selection?.mode === "open" && (
        <DocumentPanel
          key={selected.documentId}
          api={api}
          document={selected}
          courseName={courseName(selected.courseId)}
          scope={scope}
          onClose={() => setSelection(null)}
        />
      )}
    </div>
  );
}

function UploadForm({
  courses,
  planned,
  uploading,
  blockedReason,
  onUpload,
}: {
  courses: Course[];
  planned: Set<string>;
  uploading: boolean;
  blockedReason: string | null;
  onUpload(courseId: string, file: File): Promise<boolean>;
}) {
  const [courseId, setCourseId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inRoadmap = courses.filter((c) => planned.has(c.courseId));
  const others = courses.filter((c) => !planned.has(c.courseId));

  function choose(next: File | null) {
    setFile(next);
    setProblem(next ? checkFile(next) : null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (uploading || blockedReason) return;
    if (!courseId) {
      setProblem("자료를 붙일 과목을 고르세요.");
      return;
    }
    const fileProblem = checkFile(file);
    setProblem(fileProblem);
    if (fileProblem || !file) return;
    if (await onUpload(courseId, file)) {
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const option = (c: Course) => (
    <option key={c.courseId} value={c.courseId}>
      {c.title} ({c.courseId})
    </option>
  );

  return (
    <form className="upload-form" onSubmit={submit} aria-label="PDF 올리기">
      <label>
        과목
        <select value={courseId} onChange={(event) => setCourseId(event.target.value)} disabled={uploading}>
          <option value="">과목을 고르세요</option>
          {inRoadmap.length > 0 && <optgroup label="내 로드맵 과목">{inRoadmap.map(option)}</optgroup>}
          {others.length > 0 && <optgroup label={inRoadmap.length > 0 ? "그 밖의 과목" : "과목"}>{others.map(option)}</optgroup>}
        </select>
      </label>
      <label>
        PDF 파일
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          disabled={uploading}
          onChange={(event) => choose(event.target.files?.[0] ?? null)}
        />
      </label>
      <button type="submit" className="primary" disabled={uploading || blockedReason !== null}>
        {uploading ? "올리는 중…" : "올리기"}
      </button>
      {file && !problem && (
        <p className="hint">
          고른 파일: {file.name} · {formatBytes(file.size)}
        </p>
      )}
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
      {blockedReason && <p className="hint">{blockedReason}</p>}
    </form>
  );
}

/** 서버 오류 코드별로 학생이 할 일을 덧붙인다. 오류 문구·코드·요청 ID는 ErrorNotice가 보여 준다. */
function UploadErrorHint({ error }: { error: unknown }) {
  if (!(error instanceof ApiError)) return null;
  const details = (error.details ?? {}) as Record<string, unknown>;
  const bytes = (key: string) => (typeof details[key] === "number" ? formatBytes(details[key] as number) : null);
  let hint: string | null = null;
  if (isUnknownOutcome(error)) hint = "서버에 저장됐는지 확인하지 못했습니다. 아래 목록을 다시 불러왔으니 올린 자료가 있는지 확인하고, 없으면 다시 올리세요.";
  else if (error.code === "FILE_TOO_LARGE") hint = `서버 허용 크기는 ${bytes("maxFileBytes") ?? "정책 값"}입니다. 더 작은 파일로 나눠 올리세요.`;
  else if (error.code === "REQUEST_TOO_LARGE") hint = `서버가 받는 요청 크기는 ${bytes("maxBytes") ?? "정책 값"}까지입니다. 더 작은 파일로 나눠 올리세요.`;
  else if (error.code === "STORAGE_QUOTA_EXCEEDED") hint = "쓰지 않는 자료를 지운 뒤 다시 올리세요.";
  else if (error.code === "EXTRACTION_IN_PROGRESS" || error.code === "UPLOAD_IN_PROGRESS") hint = "처리 중인 파일이 끝난 뒤 다시 올리세요.";
  else if (error.code === "NOT_PDF" || error.code === "EMPTY_FILE") hint = "PDF 파일인지 확인하고 다른 파일을 고르세요.";
  return hint ? <p className="hint">{hint}</p> : null;
}

function DocumentActions({
  document,
  retrying,
  retryDisabled,
  onOpen,
  onRetry,
  onDelete,
}: {
  document: DocumentSummary;
  retrying: boolean;
  retryDisabled: boolean;
  onOpen(): void;
  onRetry(): void;
  onDelete(): void;
}) {
  if (inProgress(document.status)) return <span className="hint">처리 중에는 지울 수 없습니다.</span>;
  return (
    <span className="row-actions">
      {document.status === "ready" && (
        <button type="button" className="small" onClick={onOpen} aria-label={`${document.filename} 본문 보기·문항 만들기`}>
          본문 보기·문항 만들기
        </button>
      )}
      {document.status === "failed" &&
        (document.canRetry ? (
          <button type="button" className="small" onClick={onRetry} disabled={retryDisabled} aria-label={`${document.filename} 다시 시도`}>
            {retrying ? "다시 시도하는 중…" : "다시 시도"}
          </button>
        ) : (
          <span className="hint">같은 파일로는 다시 시도할 수 없습니다. 파일을 확인해 새로 올리세요.</span>
        ))}
      <button type="button" className="small bare" onClick={onDelete} aria-label={`${document.filename} 삭제`}>
        삭제
      </button>
    </span>
  );
}

type Progress = { done: boolean; text: string };

const jobText = (job: Job) => (job.status === "queued" ? "처리 순서를 기다리는 중" : job.status === "running" ? "본문을 추출하는 중" : "처리 끝");

/**
 * 처리 중인 자료 하나의 상태를 2초 간격으로 조회한다. 앞 조회가 끝난 뒤 다음 조회를 예약하므로 요청이 겹치지 않는다.
 * 작업 ID를 알면 `GET /jobs/{id}`, 모르면(새로고침 뒤) `GET /documents/{id}`를 조회한다.
 * 끝나면(성공·실패) 목록을 다시 불러온다. 조회 실패나 시간 상한에서는 멈추고, 자료 상태를 실패로 바꾸지 않는다.
 */
function ProgressWatcher({
  api,
  documentId,
  jobId,
  onSettled,
  onScopeMiss,
}: {
  api: DocumentsApi;
  documentId: string;
  jobId: string | undefined;
  onSettled(): void;
  onScopeMiss(): void;
}) {
  type View = { kind: "progress"; text: string } | { kind: "error"; error: unknown } | { kind: "expired" };
  const [view, setView] = useState<View>({ kind: "progress", text: "상태 확인 중" });
  const [round, setRound] = useState(0);
  const onSettledRef = useRef(onSettled);
  const onScopeMissRef = useRef(onScopeMiss);
  useEffect(() => {
    onSettledRef.current = onSettled;
    onScopeMissRef.current = onScopeMiss;
  });

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = Date.now() + pollTiming.limitMs;

    async function check(): Promise<Progress> {
      if (jobId) {
        const job = await api.job(jobId, controller.signal);
        if (job.documentId !== documentId || job.stage !== "extract") {
          throw new ApiError("invalid_response", null, "JOB_MISMATCH", "이 자료의 추출 작업이 아닌 응답을 받았습니다.", null);
        }
        return { done: job.status === "succeeded" || job.status === "failed", text: jobText(job) };
      }
      const document = await api.get(documentId, controller.signal);
      if (document.documentId !== documentId) {
        throw new ApiError("invalid_response", null, "DOCUMENT_MISMATCH", "이 자료가 아닌 응답을 받았습니다.", null);
      }
      return {
        done: !inProgress(document.status),
        text: document.status === "uploaded" ? "처리 순서를 기다리는 중" : "본문을 추출하는 중",
      };
    }

    async function poll() {
      try {
        const progress = await check();
        if (controller.signal.aborted) return;
        if (progress.done) {
          setView({ kind: "progress", text: "처리가 끝났습니다. 목록을 다시 불러옵니다." });
          onSettledRef.current();
          return;
        }
        if (Date.now() >= deadline) {
          setView({ kind: "expired" });
          return;
        }
        setView({ kind: "progress", text: progress.text });
        timer = setTimeout(() => void poll(), pollTiming.intervalMs);
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) return;
        setView({ kind: "error", error });
        if (isScopeMiss(error)) onScopeMissRef.current();
      }
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [api, documentId, jobId, round]);

  const again = (
    <button type="button" className="small" onClick={() => setRound((value) => value + 1)}>
      상태 다시 확인
    </button>
  );
  if (view.kind === "error") {
    return (
      <div className="watch-problem" role="alert">
        <p>
          처리 상태를 확인하지 못했습니다({view.error instanceof ApiError ? view.error.code : "오류"}). 자료는 서버에 그대로 있고, 실패로
          처리하지 않았습니다.
        </p>
        {again}
      </div>
    );
  }
  if (view.kind === "expired") {
    return (
      <div className="watch-problem" role="alert">
        <p>{Math.round(pollTiming.limitMs / 60000)}분이 지나도 끝나지 않아 자동 확인을 멈췄습니다.</p>
        {again}
      </div>
    );
  }
  return (
    <span className="watch-progress" role="status">
      {" "}
      · {view.text}
    </span>
  );
}

function DeleteConfirm({
  api,
  document,
  scope,
  onCancel,
  onDeleted,
}: {
  api: DocumentsApi;
  document: DocumentSummary;
  scope: <T>(run: (signal: AbortSignal) => Promise<T>) => Promise<T>;
  onCancel(): void;
  onDeleted(): void;
}) {
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const focusRef = useFocusOnOpen<HTMLDivElement>();

  async function remove() {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    setError(null);
    const startedEpoch = epoch;
    try {
      await scope((signal) => api.remove(document.documentId, signal));
      if (isCurrentEpoch(startedEpoch)) onDeleted();
    } catch (failure) {
      if (isAbortError(failure) || !isCurrentEpoch(startedEpoch)) return;
      setError(failure);
      if (isScopeMiss(failure)) verifyWithServer();
    } finally {
      deletingRef.current = false;
      if (isCurrentEpoch(startedEpoch)) setDeleting(false);
    }
  }

  return (
    <div ref={focusRef} tabIndex={-1} className="confirm-box" data-testid="delete-confirm" role="group" aria-label="자료 삭제 확인">
      <p>
        <strong>{document.filename}</strong>을(를) 지우면 파일·본문과 <strong>이 자료로 만든 문항과 풀이 기록까지</strong> 함께 지워집니다. 되돌릴 수
        없습니다.
      </p>
      {error !== null && <ErrorNotice title="자료를 지우지 못했습니다." error={error} />}
      <div className="buttons">
        <button type="button" className="danger" onClick={() => void remove()} disabled={deleting}>
          {deleting ? "지우는 중…" : "영구 삭제"}
        </button>
        <button type="button" onClick={onCancel} disabled={deleting}>
          취소
        </button>
      </div>
    </div>
  );
}

function DocumentPanel({
  api,
  document,
  courseName,
  scope,
  onClose,
}: {
  api: DocumentsApi;
  document: DocumentSummary;
  courseName: string;
  scope: <T>(run: (signal: AbortSignal) => Promise<T>) => Promise<T>;
  onClose(): void;
}) {
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const detail = useSessionResource((signal) => api.get(document.documentId, signal), [document.documentId]);
  const [chosen, setChosen] = useState<number[]>([]);
  const [requesting, setRequesting] = useState(false);
  const requestingRef = useRef(false);
  const [result, setResult] = useState<{ jobId: string } | { error: unknown } | null>(null);
  const focusRef = useFocusOnOpen<HTMLElement>();

  async function generate() {
    if (requestingRef.current || chosen.length === 0) return;
    requestingRef.current = true;
    setRequesting(true);
    setResult(null);
    const startedEpoch = epoch;
    try {
      const queued = await scope((signal) => api.generate(document.documentId, [...chosen].sort((a, b) => a - b), signal));
      if (isCurrentEpoch(startedEpoch)) setResult({ jobId: queued.jobId });
    } catch (error) {
      if (isAbortError(error) || !isCurrentEpoch(startedEpoch)) return;
      setResult({ error });
      if (isScopeMiss(error)) verifyWithServer();
    } finally {
      requestingRef.current = false;
      if (isCurrentEpoch(startedEpoch)) setRequesting(false);
    }
  }

  const detailMissed = detail.status === "error" && isScopeMiss(detail.error);
  useEffect(() => {
    if (detailMissed) verifyWithServer();
  }, [detailMissed, verifyWithServer]);

  const toggle = (pageNumber: number) =>
    setChosen((previous) => (previous.includes(pageNumber) ? previous.filter((n) => n !== pageNumber) : [...previous, pageNumber]));

  return (
    <section ref={focusRef} tabIndex={-1} className="document-panel" data-testid="document-panel" aria-labelledby="document-panel-heading">
      <header className="section-head">
        <h2 id="document-panel-heading">{document.filename}</h2>
        <button type="button" className="small" onClick={onClose}>
          닫기
        </button>
      </header>
      <p className="sub">
        {courseName} · {formatBytes(document.byteSize)}
      </p>
      {detail.status === "error" ? (
        <ErrorNotice title="본문을 불러오지 못했습니다." error={detail.error} onRetry={detail.reload} />
      ) : detail.status !== "ready" ? (
        <p role="status">본문을 불러오는 중…</p>
      ) : detail.value.documentId !== document.documentId || detail.value.studentId !== document.studentId ? (
        <ErrorNotice title="다른 자료의 응답이라 표시하지 않았습니다." error={studentMismatch()} />
      ) : detail.value.status !== "ready" ? (
        <p className="notice">본문 추출이 끝난 자료만 문항을 만들 수 있습니다. 현재 상태: {documentStatusLabel(detail.value.status)}</p>
      ) : (
        <>
          <PageList
            pages={detail.value.pages}
            chosen={chosen}
            onToggle={toggle}
            disabled={requesting}
          />
          <div className="buttons">
            <button type="button" className="primary" onClick={() => void generate()} disabled={requesting || chosen.length === 0}>
              {requesting ? "요청하는 중…" : `고른 ${chosen.length}쪽으로 문항 만들기 요청`}
            </button>
            <Link className="button" to={`${paths.quests}?${new URLSearchParams({ courseId: document.courseId, documentId: document.documentId })}`}>
              이 자료로 만든 문항 검수하기
            </Link>
          </div>
          <p className="hint">
            문항은 서버가 고른 쪽의 본문으로 AI(OpenAI)에 요청해 만듭니다. 만든 문항은 학생이 검수·승인하기 전에는 풀이에 나오지 않습니다.
          </p>
          {result && "error" in result && <ErrorNotice title="문항 생성을 요청하지 못했습니다." error={result.error} />}
          {result && "jobId" in result && (
            <p className="notice" role="status" data-testid="generation-requested">
              문항 만들기를 요청했습니다. 아직 문항이 만들어진 것은 아니며, 진행 상태와 검수는{" "}
              <Link
                to={`${paths.quests}?${new URLSearchParams({ courseId: document.courseId, documentId: document.documentId, jobId: result.jobId })}`}
              >
                문항 검수 화면
              </Link>
              에서 확인합니다.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function PageList({
  pages,
  chosen,
  onToggle,
  disabled,
}: {
  pages: { pageNumber: number; text: string }[];
  chosen: number[];
  onToggle(pageNumber: number): void;
  disabled: boolean;
}) {
  const blank = pages.filter((p) => p.text.trim() === "").map((p) => p.pageNumber);
  const full = chosen.length >= pdfRules.maxSelectedPages;
  return (
    <fieldset className="page-list">
      <legend>
        문항 근거로 쓸 쪽 (최대 {pdfRules.maxSelectedPages}쪽, {chosen.length}쪽 고름)
      </legend>
      {blank.length > 0 && (
        <p className="notice" data-testid="blank-pages">
          글자를 추출하지 못한 쪽이 있습니다: {blank.map((n) => `${n}쪽`).join(", ")}. 이미지로 된 쪽일 수 있으며, 문항 근거로 고를 수 없습니다.
        </p>
      )}
      <ul>
        {pages.map((page) => {
          const empty = page.text.trim() === "";
          const checked = chosen.includes(page.pageNumber);
          return (
            <li key={page.pageNumber}>
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || empty || (full && !checked)}
                  onChange={() => onToggle(page.pageNumber)}
                />{" "}
                {page.pageNumber}쪽 · {empty ? "글자 없음" : `${page.text.length.toLocaleString("ko-KR")}자`}
              </label>
              {!empty && (
                <details>
                  <summary>본문 보기</summary>
                  <pre className="page-text">{page.text}</pre>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
