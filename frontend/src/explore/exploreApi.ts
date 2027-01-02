import type { ApiClient } from "../api/client";
import type { Roadmap } from "../roadmap/roadmapApi";

/** 센터가 로드맵을 올릴 때 고르는 구분. */
export const centerLabels = ["센터 추천", "우수 졸업생", "취업한 졸업생"] as const;
export type CenterLabel = (typeof centerLabels)[number];

/**
 * 로드맵 찾기, 가져오기, 익명 공개 (server/shared_roadmaps.py).
 * 공개된 내용에는 누가 만들었는지와 이수한 과목이 없고, 학기는 학년과 학기("2-1"은 2학년 1학기)로 온다.
 */
export type SharedCard = {
  shareId: string;
  /** school은 학교 교육과정으로 만든 트랙 추천 로드맵, center는 센터가 올린 로드맵, student는 학생이 공개한 로드맵이다. */
  kind: "school" | "center" | "student";
  /** 센터가 올린 로드맵의 구분. */
  label: CenterLabel | null;
  mine: boolean;
  /** 내가 공개한 것이면 그 계획. */
  roadmapId: string | null;
  /** 신고가 모여 다른 학생에게 보이지 않는지. 공개한 학생에게만 true로 온다. */
  hidden: boolean;
  /** 가장 많이 가져간 세 개 안에 드는지. */
  popular: boolean;
  title: string;
  /** 희망 진로. 학교 추천 로드맵은 학교가 안내하는 트랙의 진로다. */
  job: string;
  intro: string;
  tracks: string[];
  courseCount: number;
  credits: number;
  activityCount: number;
  views: number;
  imports: number;
  publishedAt: string | null;
};
/** track은 그 이수구분이 속한 트랙의 이름이다. 학생이 직접 적은 과목은 courseId가 null이다. */
export type SharedCourse = { courseId: string | null; title: string; credits: number; category: string | null; track: string | null };
export type SharedLevel = { level: string; courses: SharedCourse[]; activities: { kind: string; title: string; points: number | null }[] };
export type SharedRoadmap = SharedCard & { terms: SharedLevel[]; after: { term: string; title: string }[] };
/** total과 centerTotal은 조건에 맞는 학생 공개 로드맵과 센터 로드맵의 수이고, shared와 center에는 앞의 일부만 온다. */
export type SharedList = { total: number; shared: SharedCard[]; centerTotal: number; center: SharedCard[]; school: SharedCard[] };
/** preview는 지금 저장된 계획을 공개하면 보일 내용, published는 이미 공개한 내용이다. */
export type ShareDraft = { roadmapId: string; version: number; preview: SharedRoadmap; published: SharedRoadmap | null };
export type ShareText = { title: string; job: string; intro: string; activities: boolean; after: boolean };
/** moved는 지난 학기라 다음 같은 학기로 옮긴 필수 과목과 활동, left는 넣지 않은 과목과 그 까닭이다. */
export type Brought = { roadmap: Roadmap; moved: string[]; left: { title: string; reason: string }[] };

/** 정렬은 비워 두면 많이 가져간 순서다. */
export const sorts: Record<string, string> = { "": "많이 가져간 순", views: "많이 본 순", new: "새로 공개한 순" };
export type Search = { q: string; primary: string; secondary: string; sort: string };

export function createExploreApi(client: ApiClient, studentId: string) {
  const shared = (shareId: string) => `/shared-roadmaps/${encodeURIComponent(shareId)}`;
  const mine = (roadmapId: string) => `/roadmaps/${encodeURIComponent(roadmapId)}/share`;
  return {
    list(search: Search, signal?: AbortSignal) {
      const query = new URLSearchParams(Object.entries(search).filter(([, value]) => value)).toString();
      return client.request<SharedList>(`/shared-roadmaps${query && `?${query}`}`, { signal });
    },
    view: (shareId: string, signal?: AbortSignal) => client.request<SharedRoadmap>(shared(shareId), { signal }),
    bring: (shareId: string) => client.request<Brought>(`${shared(shareId)}/imports`, { method: "POST", body: { studentId } }),
    report: (shareId: string) => client.request<void>(`${shared(shareId)}/reports`, { method: "POST", body: { studentId } }),
    draft: (roadmapId: string, signal?: AbortSignal) => client.request<ShareDraft>(mine(roadmapId), { signal }),
    /** 화면에서 본 저장본(version)만 공개한다. 그사이 계획이 바뀌었으면 409 VERSION_CONFLICT다. */
    publish: (roadmapId: string, version: number, text: ShareText) =>
      client.request<SharedRoadmap>(mine(roadmapId), { method: "PUT", body: { studentId, expectedVersion: version, ...text } }),
    withdraw: (roadmapId: string) => client.request<void>(mine(roadmapId), { method: "DELETE" }),
  };
}
export type ExploreApi = ReturnType<typeof createExploreApi>;
