export type Course = { courseId: string; title: string };
export type Student = { studentId: string };
export type DocumentSummary = {
  documentId: string; courseId: string; filename: string;
  status: "uploaded" | "extracting" | "ready" | "failed";
};
export type GenerationJob = {
  documentId: string;
  stage: "extract" | "generate";
  status: "queued" | "running" | "succeeded" | "failed";
  errorCode: string | null;
};
export type Source = { pageNumber: number; quote: string };
export type Option = { optionId: string; text: string };
export type PlayQuest = {
  questId: string; version: number; courseId: string; documentId: string;
  prompt: string; options: Option[];
};
export type ReviewFields = {
  objective: string; prompt: string; options: Option[]; correctOptionId: string;
  explanation: string; sources: Source[];
};
export type ReviewQuest = ReviewFields & {
  questId: string; version: number; status: "draft" | "approved"; validationErrors: string[];
};
export type AttemptInput = {
  questId: string; questVersion: number; selectedOptionId: string; clientRequestId: string;
};
export type Attempt = Omit<PlayQuest, "version"> & {
  attemptId: string; questVersion: number; attemptNumber: number; isLatest: boolean;
  selectedOptionId: string; correctOptionId: string; isCorrect: boolean;
  feedback: string; sources: Source[]; submittedAt: string;
};
export type Selection = {
  questId: string; version: number; optionId: string;
  inputMode: "click" | "keyboard" | "hand" | "voice";
};

export interface QuestApi {
  courses(signal: AbortSignal): Promise<Course[]>;
  documents(courseId: string, signal: AbortSignal): Promise<DocumentSummary[]>;
  generationJob(jobId: string, signal: AbortSignal): Promise<GenerationJob>;
  review(documentId: string, signal: AbortSignal): Promise<ReviewQuest[]>;
  save(questId: string, version: number, fields: ReviewFields, signal: AbortSignal): Promise<ReviewQuest>;
  approve(questId: string, version: number, signal: AbortSignal): Promise<ReviewQuest>;
  playable(courseId: string, signal: AbortSignal): Promise<PlayQuest[]>;
  submit(body: AttemptInput, signal: AbortSignal): Promise<Attempt>;
  history(courseId: string, signal: AbortSignal): Promise<Attempt[]>;
  attempt(attemptId: string, signal: AbortSignal): Promise<Attempt>;
  pages(documentId: string, signal: AbortSignal): Promise<{ pages: { pageNumber: number; text: string }[] }>;
}

export class RequestError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const messageOf = (error: unknown) =>
  error instanceof RequestError ? error.message : "서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.";
