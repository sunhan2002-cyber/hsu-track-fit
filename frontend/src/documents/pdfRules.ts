import type { DocumentStatus } from "./documentsApi";

/**
 * 재겸 PR #3 `config/development-policy.json`의 `pdf` 값과 맞춘 사전 안내용 숫자.
 * 고르자마자 알려 주려는 것이고, 최종 판정은 서버 오류(FILE_TOO_LARGE·NOT_PDF·EMPTY_FILE 등)다.
 * 서버 정책이 바뀌면 서버 오류의 details 값을 우선해 보여 준다.
 */
export const pdfRules = {
  maxFileBytes: 10 * 1024 * 1024,
  maxPages: 30,
  /** 문항 생성 때 고를 수 있는 쪽 수 (`openai.maxSelectedPages`). */
  maxSelectedPages: 5,
};

/**
 * 작업 상태 확인 간격과 상한. 계약은 2초 간격 조회다.
 * 서버는 대기 30초·처리 120초를 넘기면 작업을 실패로 끝내므로, 3분이 지나도 안 끝나면 조회를 멈추고 학생에게 맡긴다.
 * 테스트에서만 값을 바꾼다.
 */
export const pollTiming = { intervalMs: 2000, limitMs: 180_000 };

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes.toLocaleString("ko-KR")}바이트`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

/** 고른 파일을 서버에 보내기 전에 확인한다. 문제가 없으면 null. 내용이 PDF인지는 서버가 판정한다. */
export function checkFile(file: File | null): string | null {
  if (!file) return "PDF 파일을 고르세요.";
  if (!file.name.toLowerCase().endsWith(".pdf")) return "PDF 파일(.pdf)만 올릴 수 있습니다.";
  if (file.size === 0) return "빈 파일입니다. 내용이 있는 PDF를 고르세요.";
  if (file.size > pdfRules.maxFileBytes) {
    const exact = (bytes: number) => `${formatBytes(bytes)}(${bytes.toLocaleString("ko-KR")}바이트)`;
    return `파일 크기 ${exact(file.size)}가 최대 ${exact(pdfRules.maxFileBytes)}를 넘습니다.`;
  }
  return null;
}

export const inProgress = (status: DocumentStatus) => status === "uploaded" || status === "extracting";

/** 처리 중(uploaded·extracting)의 자세한 단계는 작업 조회 결과로 따로 보여 준다(목록은 끝날 때만 다시 불러오므로). */
export const documentStatusLabel = (status: DocumentStatus) =>
  ({ uploaded: "처리 중", extracting: "처리 중", ready: "추출 완료", failed: "추출 실패" })[status] ?? status;

/**
 * 추출 실패 코드 설명. 실제 서버에서 확인한 코드만 풀어 쓰고, 그 밖의 코드는 코드 그대로 보여 준다.
 * 같은 파일로 다시 시도할 수 있는지는 서버의 canRetry만 따른다.
 */
const failureText: Record<string, string> = {
  DAMAGED_PDF: "파일이 손상되어 열 수 없습니다.",
  ENCRYPTED_PDF: "암호가 걸린 PDF입니다. 암호를 푼 파일을 올리세요.",
  EMPTY_TEXT: "글자를 찾지 못했습니다. 빈 쪽만 있는 PDF입니다.",
  OCR_REQUIRED: "이미지(스캔)로 된 PDF라 글자를 읽지 못했습니다. 1주차는 글자를 고를 수 있는 PDF만 처리합니다(OCR 미지원).",
  TOO_MANY_PAGES: `쪽 수가 허용 한도(${pdfRules.maxPages}쪽)를 넘습니다.`,
  TIMEOUT: "본문 추출이 제한 시간 안에 끝나지 않았습니다.",
  QUEUE_TIMEOUT: "대기가 길어 처리를 시작하지 못했습니다.",
  INTERRUPTED: "서버가 멈춰 처리가 중단되었습니다.",
  WORKER_FAILED: "서버에서 처리 중 오류가 났습니다.",
};

export const failureLabel = (code: string | null) => (code && failureText[code]) || "본문을 추출하지 못했습니다.";
