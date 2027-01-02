import type { ApiClient } from "../api/client";

/**
 * 운영 현황 (server/operations.py). 세는 방법과 다섯 명이 안 되는 묶음을 빼는 일은 서버가 하고 화면은 받은 수만 보여 준다.
 * 누구의 기록인지 알 수 있는 값은 오지 않는다.
 */
export type Tally = { name: string; people: number };
export type OperationsTerm = { term: string; people: number; courses: number; taken: number; missed: number; top: Tally[] };
export type Operations = {
  /** 가상 학생의 기록으로 만든 시연용 예시인지. */
  sample: boolean;
  asOf: string;
  people: number;
  planned: number;
  lately: number;
  used: number;
  years: { year: number | null; people: number; fresh: number; stale: number }[];
  weeks: { start: string; made: number; edited: number }[];
  terms: OperationsTerm[];
  combos: Tally[];
  goals: Tally[];
  gaps: Tally[];
  days: { day: string; people: number }[];
  pages: Tally[];
  often: Tally[];
};

export const getOperations = (client: ApiClient, signal?: AbortSignal) => client.request<Operations>("/operations", { signal });

/** 내려받는 표의 주소. 누르면 브라우저가 파일로 저장한다. */
export const tables = { roadmaps: "/api/operations/roadmaps.csv", usage: "/api/operations/usage.csv" } as const;
