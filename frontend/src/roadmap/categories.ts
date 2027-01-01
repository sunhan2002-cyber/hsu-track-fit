import { courseCategories, isTrackless } from "./labels";
import type { Course, Track } from "./roadmapApi";

/** 트랙 범위: mine=내 트랙, ""=모든 트랙, 그 밖은 트랙 코드. 교양·일반선택은 어느 범위에서나 나온다. */
export type TrackScope = string;
export const MINE = "mine";
export const UNKNOWN = "unknown";

/** 이 범위에서 과목에 붙는 이수구분들. 빈 배열이면 범위 밖(다른 트랙의 전공) 과목이다. */
export function kindsOf(course: Course, scope: TrackScope, tracks: readonly Track[]): string[] {
  const perTrack = Object.entries(course.tracks ?? {});
  if (perTrack.length === 0) return [course.category ?? UNKNOWN];
  const mine = new Set(tracks.filter((track) => track.slot).map((track) => track.code));
  const inScope = scope === "" ? perTrack : perTrack.filter(([code]) => (scope === MINE ? mine.has(code) : code === scope));
  return [...new Set(inScope.map(([, category]) => category))];
}

const label = (category: string) => courseCategories[category] ?? category;

/** 화면에 적을 이수구분. 내 두 트랙에서 다르면 트랙별로 적고, 다른 트랙 과목이면 그렇다고 알린다. 모르면 null. */
export function categoryText(course: Course | undefined, tracks: readonly Track[] = []): string | null {
  if (!course) return null;
  if (course.category) {
    const slots = isTrackless(course.category) ? [] : (course.trackSlots ?? []);
    return label(course.category) + (slots.length > 0 ? ` · ${slots.join("·")}트랙` : "");
  }
  const perTrack = course.tracks ?? {};
  const mine = tracks.filter((track) => track.slot && perTrack[track.code]);
  if (mine.length > 0) return mine.map((track) => `${label(perTrack[track.code])}(${track.slot}트랙)`).join(" · ");
  const kinds = [...new Set(Object.values(perTrack))];
  if (kinds.length === 0) return null;
  const text = kinds.map(label).join("·");
  return tracks.some((track) => track.slot) ? `다른 트랙 ${text}` : text;
}

/** 직접 적은 과목의 교수·분반. 적지 않았으면 null. */
export const customDetail = (course: Course | undefined) =>
  [course?.custom?.professor && `${course.custom.professor} 교수`, course?.custom?.section && `${course.custom.section}분반`].filter(Boolean).join(" · ") || null;
