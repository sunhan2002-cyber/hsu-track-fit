import { studentChanged, type ApiClient } from "../api/client";
import type { Skill } from "../features/recommendations/model";

/**
 * 포트폴리오 (server/portfolio.py). 무엇을 이수로 세고 어떤 과목이 역량의 근거인지는 서버가 정하고 화면은 받은 값만 보여 준다.
 * 이름과 연락처는 서버로 보내지 않는다.
 */
export type Group = "major" | "general" | "other";
export type DoneCourse = {
  /** 대표 경험이 가리키는 값. */
  key: string;
  term: string;
  title: string;
  credits: number;
  category: string | null;
  group: Group;
  /** 학교 기록으로 확인된 과목인지. 아니면 직접 적은 것이다. */
  fromSchool: boolean;
  /** 성적을 넣겠다고 했을 때만 온다. */
  grade: string | null;
};
export type DoneActivity = {
  key: string;
  type: string;
  title: string;
  term: string | null;
  /** 학교가 포인트를 준 날과 포인트. 직접 적은 활동에는 없다. */
  date: string | null;
  points: number | null;
  url: string | null;
  summary: string | null;
  fromSchool: boolean;
};
export type TermCredits = { term: string; year: number; gpa: number | null } & Record<Group, number>;
export type Entry = { key: string; title: string; term: string | null; text: string };
/** 학생이 쓴 글. 이력에서 없어진 기록의 글도 지울 때까지 온다. */
export type Writing = { studentId: string; version: number; intro: string; entries: Entry[] };
export type Portfolio = Writing & {
  asOf: string;
  goal: string | null;
  interests: string[];
  student: { isSynthetic: boolean; year: number | null; graduationMonth: number | null; tracks: { name: string; skills: string[] }[] };
  /** 취득 학점이 학교 성적 화면의 값인지. 그때만 성적을 넣을 수 있다. */
  fromSchool: boolean;
  gpa: number | null;
  earnedCredits: number;
  terms: TermCredits[];
  courses: DoneCourse[];
  activities: DoneActivity[];
  points: { recognized: number; years: { year: string; points: number; count: number }[] } | null;
  skills: { skill: Skill; courses: { title: string; basis: string }[]; activities: string[] }[];
  checkedAt: string | null;
};
export type WritingChange = { expectedVersion: number; intro: string; entries: { key: string; text: string }[] };

/** 서버가 받는 길이와 개수 (server/schemas.py PortfolioUpdate). */
export const MAX_INTRO = 300;
export const MAX_TEXT = 500;
export const MAX_ENTRIES = 10;

export function createPortfolioApi(client: ApiClient, studentId: string) {
  const mine = <T extends { studentId: string }>(value: T): T => {
    if (value.studentId !== studentId) throw studentChanged();
    return value;
  };
  return {
    get: async (grades: boolean, signal?: AbortSignal) => mine(await client.request<Portfolio>(`/portfolio${grades ? "?grades=true" : ""}`, { signal })),
    save: async (change: WritingChange) => mine(await client.request<Writing>("/portfolio", { method: "PUT", body: { studentId, ...change } })),
  };
}
export type PortfolioApi = ReturnType<typeof createPortfolioApi>;
