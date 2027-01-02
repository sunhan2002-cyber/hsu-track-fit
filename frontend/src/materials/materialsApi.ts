import type { ApiClient } from "../api/client";
import type { CenterLabel, SharedCard, SharedRoadmap } from "../explore/exploreApi";

/**
 * 자료 올리기 (server/materials.py). 표 파일을 먼저 읽어 결과만 보여 주고, save를 함께 보내면 저장한다.
 * 고칠 곳이 하나라도 있으면 서버가 아무것도 저장하지 않는다. 올린 파일은 남기지 않는다.
 */
export type LoadedCatalog = { catalogId: string; term: string; checkedOn: string; verified: boolean; sourceUrl: string | null; courses: number; sections: number };
export type GraduationRule = {
  label: string;
  metric: string;
  minimum: number | null;
  /** 적용하는 첫 입학 연도와 마지막 입학 연도. 입학 연도로 나누지 않는 기준이면 null이다. */
  cohorts: number[] | null;
  verified: boolean;
  sourceUrl: string;
};
export type Materials = {
  /** 시연인지. 시연에서 올린 로드맵은 그 시연 안에서만 보이고, 과목 목록은 넣지 못한다. */
  sample: boolean;
  roadmaps: SharedCard[];
  catalogs: LoadedCatalog[];
  /** 지금 계획하는 첫 학기. */
  nextTerm: string;
  /** 졸업 기준이 있는 첫 입학 연도와 마지막 입학 연도. */
  cohorts: number[];
  rules: GraduationRule[];
  sources: { name: string; about: string; checkedOn: string; url: string | null }[];
  ai: { today: number; limit: number; perAccount: number };
  freeMb: number;
  /** 남은 공간이 이보다 적으면 학습 자료를 받지 않는다. */
  reservedMb: number;
};

/** problems에는 앞의 50개까지 온다. line이 null이면 파일 전체의 문제다. unread는 쓰지 않아 읽지 않은 열의 이름이다. */
export type Reading = { problemCount: number; problems: { line: number | null; message: string }[]; unread: string[]; saved: boolean };
export type RoadmapReading = Reading & { preview: SharedRoadmap | null; unmatched: string[]; renamed: { written: string; course: string }[] };
/** unlisted는 지금 목록에는 있고 이 파일에는 없는 분반이다. */
export type Changes = { term: string; courses: number; sections: number; added: number; updated: number; unchanged: number; unlisted: number; missingObjective: number; renamed: string[] };
/** unknown은 앱이 모르는 이수구분과 트랙이다. 그 칸만 빼고 읽었다. */
export type CatalogReading = Reading & { changes: Changes | null; unknown: { column: string; value: string; rows: number }[] };

export type RoadmapText = { label: CenterLabel; title: string; job: string; intro: string; primary: string; secondary: string };
export type CatalogText = { term: string; sourceUrl: string };

/** 그대로 올려 볼 수 있는 양식. 누르면 브라우저가 파일로 저장한다. */
export const templates = { roadmap: "/api/operations/templates/roadmap.csv", catalog: "/api/operations/templates/catalog.csv" } as const;
/** 지금 들어 있는 과목 목록을 올릴 때와 같은 표로 받는 주소. */
export const catalogFile = (catalogId: string) => `/api/operations/catalogs/${encodeURIComponent(catalogId)}.csv`;

export function createMaterialsApi(client: ApiClient) {
  const send = <T>(path: string, file: File, fields: Record<string, string>, save: boolean) => {
    const body = new FormData();
    for (const [name, value] of Object.entries({ ...fields, save: String(save) })) body.append(name, value);
    body.append("file", file, file.name);
    return client.request<T>(path, { method: "POST", body, timeoutMs: 120_000 });
  };
  return {
    overview: (signal?: AbortSignal) => client.request<Materials>("/operations/materials", { signal }),
    roadmap: (file: File, text: RoadmapText, save: boolean) => send<RoadmapReading>("/operations/roadmaps", file, text, save),
    catalog: (file: File, text: CatalogText, save: boolean) => send<CatalogReading>("/operations/catalogs", file, text, save),
    remove: (shareId: string) => client.request<void>(`/operations/roadmaps/${encodeURIComponent(shareId)}`, { method: "DELETE" }),
    /** 양식에 든 예시를 파일로 고른 것처럼 쓴다. */
    example: async (name: keyof typeof templates) => new File([await client.request<string>(`/operations/templates/${name}.csv`, { text: true })], `${name}-example.csv`),
  };
}
export type MaterialsApi = ReturnType<typeof createMaterialsApi>;
