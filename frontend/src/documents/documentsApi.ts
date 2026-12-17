import { ApiError, type ApiClient } from "../api/client";

/**
 * 학습 자료(PDF)·작업 API (재겸 PR #3 `docs/contracts/week1-v1`).
 * 파일 검사·보관·본문 추출은 서버(재겸)와 원광 엔진이 한다. 화면은 올리고, 상태를 보여 주고, 서버 판정을 그대로 따른다.
 */

/** 문서 상태. 작업 상태(queued/running/succeeded/failed)와 다르다. */
export type DocumentStatus = "uploaded" | "extracting" | "ready" | "failed";

export type DocumentSummary = {
  documentId: string;
  studentId: string;
  courseId: string;
  filename: string;
  byteSize: number;
  status: DocumentStatus;
  /** 추출 실패 이유. 원광 엔진 코드(DAMAGED_PDF 등) 또는 서버 코드(TIMEOUT 등). */
  failureCode: string | null;
  /** 같은 파일로 다시 시도할 수 있을 때만 참(시간 초과·중단 등). 그 밖의 실패는 서버가 파일을 지운다. */
  canRetry: boolean;
  createdAt: string;
};

export type DocumentPage = { pageNumber: number; text: string };
export type DocumentDetail = DocumentSummary & { pages: DocumentPage[] };

export type JobStatus = "queued" | "running" | "succeeded" | "failed";

export type Job = {
  jobId: string;
  documentId: string;
  stage: "extract" | "generate";
  status: JobStatus;
  errorCode: string | null;
  questIds: string[];
  createdAt: string;
  finishedAt: string | null;
};

/** 업로드·재시도·문항 생성 요청의 202 응답. */
export type Queued = { documentId: string; jobId: string; status: string };

const DOCUMENT_STATUSES: readonly string[] = ["uploaded", "extracting", "ready", "failed"];
const JOB_STATUSES: readonly string[] = ["queued", "running", "succeeded", "failed"];

/** 업로드는 파일 크기만큼 오래 걸릴 수 있어 일반 요청(15초)보다 길게 기다린다. */
const UPLOAD_TIMEOUT_MS = 120_000;

function invalid(what: string): ApiError {
  return new ApiError("invalid_response", null, "INVALID_RESPONSE", `${what} 응답의 모양이 계약과 다릅니다.`, null);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function isSummary(value: unknown): value is DocumentSummary {
  return (
    isObject(value) &&
    typeof value.documentId === "string" &&
    typeof value.studentId === "string" &&
    typeof value.courseId === "string" &&
    typeof value.filename === "string" &&
    typeof value.byteSize === "number" &&
    typeof value.status === "string" &&
    DOCUMENT_STATUSES.includes(value.status) &&
    (value.failureCode === null || typeof value.failureCode === "string") &&
    typeof value.canRetry === "boolean"
  );
}

function summary(value: unknown): DocumentSummary {
  if (!isSummary(value)) throw invalid("학습 자료");
  return value;
}

function queued(value: unknown, what: string): Queued {
  if (!isObject(value) || typeof value.documentId !== "string" || typeof value.jobId !== "string") throw invalid(what);
  return { documentId: value.documentId, jobId: value.jobId, status: String(value.status) };
}

const docPath = (documentId: string) => `/documents/${encodeURIComponent(documentId)}`;

export function createDocumentsApi(client: ApiClient) {
  return {
    /** 현재 학생의 자료. 최근에 올린 순서다. */
    async list(signal?: AbortSignal): Promise<DocumentSummary[]> {
      const value = await client.request<unknown>("/documents", { signal });
      if (!Array.isArray(value)) throw invalid("학습 자료 목록");
      return value.map(summary);
    },

    /** 자료와 쪽별 본문. 본문은 추출이 끝난(ready) 자료에만 있다. */
    async get(documentId: string, signal?: AbortSignal): Promise<DocumentDetail> {
      const value = await client.request<unknown>(docPath(documentId), { signal });
      if (!isSummary(value) || !Array.isArray((value as Record<string, unknown>).pages)) throw invalid("학습 자료");
      const pages = (value as Record<string, unknown>).pages as unknown[];
      if (!pages.every((p) => isObject(p) && typeof p.pageNumber === "number" && typeof p.text === "string")) throw invalid("학습 자료 본문");
      return { ...value, pages: pages as DocumentPage[] };
    },

    /** multipart `courseId`·`file`. 성공하면 202 `{documentId, jobId, status:"queued"}`. 파일 검사는 서버가 최종 판정한다. */
    async upload(courseId: string, file: File, signal?: AbortSignal): Promise<Queued> {
      const form = new FormData();
      form.append("courseId", courseId);
      form.append("file", file, file.name);
      return queued(await client.request<unknown>("/documents", { method: "POST", body: form, signal, timeoutMs: UPLOAD_TIMEOUT_MS }), "업로드");
    },

    /** `canRetry`가 참인 실패 자료만. 아니면 409 RETRY_NOT_ALLOWED. */
    async retry(documentId: string, signal?: AbortSignal): Promise<Queued> {
      return queued(await client.request<unknown>(`${docPath(documentId)}/retry`, { method: "POST", signal }), "다시 시도");
    },

    /** 파일·본문과 이 자료로 만든 문항·풀이 기록까지 지운다. 되돌릴 수 없다. 처리 중이면 409 DOCUMENT_BUSY. */
    async remove(documentId: string, signal?: AbortSignal): Promise<void> {
      await client.request<unknown>(docPath(documentId), { method: "DELETE", signal });
    },

    async job(jobId: string, signal?: AbortSignal): Promise<Job> {
      const value = await client.request<unknown>(`/jobs/${encodeURIComponent(jobId)}`, { signal });
      if (
        !isObject(value) ||
        typeof value.jobId !== "string" ||
        typeof value.documentId !== "string" ||
        (value.stage !== "extract" && value.stage !== "generate") ||
        typeof value.status !== "string" ||
        !JOB_STATUSES.includes(value.status)
      ) {
        throw invalid("작업 상태");
      }
      return value as Job;
    },

    /** 추출이 끝난(ready) 자료의 쪽으로 문항 생성을 요청한다. 아니면 409 DOCUMENT_NOT_READY. */
    async generate(documentId: string, pageNumbers: number[], signal?: AbortSignal): Promise<Queued> {
      return queued(
        await client.request<unknown>(`${docPath(documentId)}/quests`, { method: "POST", body: { pageNumbers }, signal }),
        "문항 생성 요청",
      );
    },
  };
}

export type DocumentsApi = ReturnType<typeof createDocumentsApi>;
