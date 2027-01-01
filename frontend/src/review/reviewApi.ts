import { studentChanged, type ApiClient } from "../api/client";
import type { Skill } from "../features/recommendations/model";
import type { Check, ComboStatus, TrackName } from "../tracks/tracksApi";

/**
 * 과목 소감과, 소감과 이수 결과가 추천을 바꾼 것 (server/reflections.py, server/term_review.py).
 * 무엇이 추천의 근거가 되는지, 순서와 학점은 서버가 정하고 화면은 받은 값만 보여 준다.
 */
export type Feeling = "good" | "neutral" | "bad";
/** 수업 방식. 발표·협업·글쓰기·자료 조사·포트폴리오는 추천의 역량과 같은 값이다. */
export type Way = Skill | "assignment" | "exam";
export type Side = "liked" | "disliked";
export type Reflection = {
  feeling: Feeling;
  /** 잘 맞은 방식과 힘들었던 방식. 한 방식은 한쪽에만 있다. */
  liked: Way[];
  disliked: Way[];
  topic: string;
  note: string;
};
export type CourseId = { term: string; courseCode: string };
export type ReflectedCourse = CourseId & {
  title: string;
  /** 이력에서 없어진 과목은 credits, category, status가 null이고 그 소감은 추천에 쓰지 않는다. */
  credits: number | null;
  category: string | null;
  trackSlot: number | null;
  status: "completed" | "registered" | "failed" | null;
  reflection: Reflection | null;
};
export type Reflections = { studentId: string; version: number; courses: ReflectedCourse[] };

export type RankChange = {
  courseId: string;
  title: string;
  kind: "major" | "general";
  reason: string;
  /** 추천 목록의 전공 또는 교양 가운데 몇 번째인지. 목록에 없으면 null. */
  before: number | null;
  after: number | null;
  notes: string[];
};
/** 제2트랙을 이어 가거나 바꾸는 안. 학점은 트랙 조합의 비교와 같은 값이다. */
export type TrackOption = {
  combo: string;
  isCurrent: boolean;
  primary: TrackName;
  secondary: TrackName;
  status: ComboStatus;
  checks: Check[];
  mood: { good: string[]; bad: string[] };
  completed: number;
  remaining: number;
  remainingChange: number | null;
  afterPlan: number;
  required: string[];
  reasons: { label: string; text: string }[];
  next: { title: string; category: string; notes: string[] }[];
};
export type Effect = {
  studentId: string;
  term: string;
  engineStatus: "not_connected" | "ready" | "failed";
  /** reflections는 추천에 반영한 소감의 수. */
  basis: { historyVersion: number; roadmapVersion: number | null; reflections: number };
  areas: { label: string; before: number; after: number }[];
  up: RankChange[];
  down: RankChange[];
  /** up과 down에 다 적지 못한 과목 수. */
  more: number;
  /** 지금 조합이 맨 앞이다. 아직 트랙을 고르지 않았으면 null. */
  options: TrackOption[] | null;
};

export const feelings: Record<Feeling, string> = { good: "잘 맞았어요", neutral: "보통이에요", bad: "맞지 않았어요" };
export const ways: Record<Way, string> = { exam: "시험", assignment: "과제", presentation: "발표", collaboration: "팀 활동", writing: "글쓰기", research: "자료 조사", portfolio: "포트폴리오" };
export const sides: Record<Side, string> = { liked: "잘 맞은 방식", disliked: "힘들었던 방식" };
/** 서버가 받는 길이 (server/schemas.py Reflection). */
export const MAX_TOPIC = 100;
export const MAX_NOTE = 500;

export const courseKey = ({ term, courseCode }: CourseId) => `${term}/${courseCode.toUpperCase()}`;

export function createReviewApi(client: ApiClient, studentId: string) {
  const mine = <T extends { studentId: string }>(value: T): T => {
    if (value.studentId !== studentId) throw studentChanged();
    return value;
  };
  return {
    get: async (signal?: AbortSignal) => mine(await client.request<Reflections>("/reflections", { signal })),
    /** 과목 하나의 소감을 바꾼다. null이면 지운다. */
    save: async ({ term, courseCode }: CourseId, reflection: Reflection | null) =>
      mine(await client.request<Reflections>("/reflections", { method: "PUT", body: { studentId, term, courseCode, reflection } })),
    effect: async (term: string, signal?: AbortSignal) => mine(await client.request<Effect>(`/reflections/effect?${new URLSearchParams({ term })}`, { signal })),
  };
}
export type ReviewApi = ReturnType<typeof createReviewApi>;
