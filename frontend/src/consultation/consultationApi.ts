import { studentChanged, type ApiClient } from "../api/client";

/**
 * 상담 자료와 트랙 상담 안내 (server/consultation.py, server/program_catalog.py).
 * 질문, 학점, 공고의 신청 가능 여부는 서버가 정하고 화면은 받은 값만 보여 준다.
 */
export type CounselNotice = {
  title: string;
  organizer: string;
  url: string;
  /** unknown이면 공고에 신청 기간이 적혀 있지 않다. closed는 받고 있는 공고가 없을 때 마지막 공고로만 온다. */
  status: "open" | "upcoming" | "unknown" | "closed";
  opensAt: string | null;
  closesAt: string | null;
};
export type Counsel = {
  checkedOn: string;
  title: string;
  message: string;
  sourceTitle: string;
  sourceUrl: string;
  office: string;
  officeUrl: string;
  phone: string;
  place: string;
  /** 학교 비교과 목록과 그 목록을 확인한 날. */
  listUrl: string;
  listedOn: string | null;
  notices: CounselNotice[];
};

export type SheetCourse = { title: string; credits: number; category: string | null; trackSlot: number | null };
export type TakenCourse = SheetCourse & {
  term: string;
  status: string;
  /** 성적을 넣겠다고 했을 때만 온다. */
  grade: string | null;
};
export type SheetArea = {
  areaId: string;
  label: string;
  metric: string | null;
  minimum: number | null;
  confirmed: number | null;
  projected: number | null;
  projectedRemaining: number | null;
};
export type SheetPlan = {
  roadmapId: string;
  name: string;
  isMain: boolean;
  version: number;
  updatedAt: string;
  plannedCredits: number;
  terms: { term: string; credits: number; courses: SheetCourse[]; activities: { kind: string; title: string; points: number | null }[] }[];
};
/** hidden은 학생이 뺀 질문의 id, own은 직접 적거나 AI 제안에서 넣은 질문이다. */
export type Notes = { hidden: string[]; own: string[] };
export type Sheet = {
  studentId: string;
  asOf: string;
  goal: string | null;
  interests: string[];
  student: { isSynthetic: boolean; year: number | null; term: string | null; cohortYear: number | null; graduationMonth: number | null; tracks: string[] };
  /** 계획이 하나도 없으면 null. */
  plan: SheetPlan | null;
  record: {
    earnedCredits: number;
    /** 취득 학점이 학교 성적 화면의 값인지. 아니면 적은 이력의 합이다. */
    fromSchool: boolean;
    /** 취득 학점 가운데 학교 기록으로 확인하지 못해 졸업 영역에 세지 않은 학점. */
    unconfirmedCredits: number;
    gpa: number | null;
    courses: TakenCourse[];
    activities: { title: string; term: string | null }[];
  };
  areas: SheetArea[];
  issues: { message: string; status: string }[];
  questions: { id: string; text: string; why: string }[];
  notes: Notes;
  /** 자료마다 언제의 것인지. date는 날짜나 시각이고, 시연용 자료는 null이다. */
  sources: { label: string; date: string | null; url: string | null }[];
  counsel: Counsel;
};
export type Ideas = { mode: "ai" | "cached" | "rules"; notice: string | null; questions: string[]; remainingToday: number };

/** 서버가 받는 질문의 길이와 개수 (server/schemas.py ConsultationNotes). */
export const MAX_OWN = 10;
export const MAX_QUESTION = 200;

export function createConsultationApi(client: ApiClient, studentId: string) {
  return {
    /** plan을 비우면 대표 계획이다. */
    async sheet({ plan, grades }: { plan: string | undefined; grades: boolean }, signal?: AbortSignal): Promise<Sheet> {
      const query = new URLSearchParams({ ...(plan && { roadmapId: plan }), ...(grades && { grades: "true" }) }).toString();
      const sheet = await client.request<Sheet>(`/consultation${query && `?${query}`}`, { signal });
      if (sheet.studentId !== studentId) throw studentChanged();
      return sheet;
    },
    saveNotes: (notes: Notes) => client.request<Notes>("/consultation/notes", { method: "PUT", body: { studentId, ...notes } }),
    /** 질문을 AI에게 더 받는다. 저장하지 않는다. */
    ideas: (roadmapId: string | undefined, text: string) =>
      client.request<Ideas>("/consultation/questions", { method: "POST", body: { studentId, roadmapId, text }, timeoutMs: 75000 }),
  };
}
export type ConsultationApi = ReturnType<typeof createConsultationApi>;
