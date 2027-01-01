import { brief, points as pointsText } from "./labels";
import type { ActivityInput, CheckItem, FixChange, ItemInput, Roadmap, RoadmapActivity, RoadmapItem, RoadmapVersion } from "./roadmapApi";
import { isAfter, planTermError, termName } from "./terms";

/**
 * 저장 전 로드맵 편집본. 학생이 확인하고 저장할 때까지 서버에 보내지 않는다.
 * 학점 합계·필수과목 판단은 여기서 하지 않는다(서버 점검 결과만 쓴다).
 */
export type DraftItem = {
  /** 화면 안에서만 쓰는 키. 서버 항목은 서버 ID, 새 항목은 임시 값. */
  key: string;
  /** 서버 ID(과목은 itemId, 활동은 activityId). 새 항목(삭제 후 다시 넣은 항목 포함)은 없다. */
  itemId?: string;
  /** course=과목, program=비교과, external=교외 활동, system=학사제도, after=졸업 후 계획. */
  kind: string;
  /** 과목만 있다. 활동은 null. */
  courseId: string | null;
  /** 활동만 있다. 과목 이름은 과목 목록에서 읽는다. */
  title: string | null;
  /** 학기. 졸업 후 계획은 졸업하고 몇 년 차인지(G1~G5). */
  term: string;
  /** 비교과를 마치면 받을 예정 포인트. 모르거나 비교과가 아니면 null. */
  points: number | null;
  status: string;
  /** 서버가 정한 인정 상태. 읽기 전용이며 요청에 넣지 않는다. */
  recognitionStatus?: string;
  /** 서버에 저장된 값. 학생이 고치면 term·title·points와 달라진다. 새 항목은 없다. */
  saved?: { term: string; title: string | null; points: number | null };
  /** 저장 시 지울 서버 항목. */
  removed: boolean;
};

/** 같은 항목인지 견줄 때 쓰는 값. */
export type ItemSlot = Pick<DraftItem, "kind" | "courseId" | "title" | "term">;

export type Draft = {
  roadmapId: string;
  /** 이 편집본이 기준으로 삼은 서버 version. 저장 때 expectedVersion으로 보낸다. */
  baseVersion: number;
  /** 서버가 비교과·교외 활동 저장을 지원하는지. 지원하지 않으면 활동을 보내지 않는다. */
  supportsActivities: boolean;
  items: DraftItem[];
};

let sequence = 0;
const newKey = () => `new-${++sequence}`;

function fromCourse(item: RoadmapItem): DraftItem {
  return {
    key: item.itemId,
    itemId: item.itemId,
    kind: item.kind,
    courseId: item.courseId,
    title: null,
    term: item.term,
    points: null,
    status: item.status,
    recognitionStatus: item.recognitionStatus,
    saved: { term: item.term, title: null, points: null },
    removed: false,
  };
}

function fromActivity(activity: RoadmapActivity): DraftItem {
  const points = activity.points ?? null;
  return {
    key: activity.activityId,
    itemId: activity.activityId,
    kind: activity.kind,
    courseId: null,
    title: activity.title,
    term: activity.term,
    points,
    status: "planned",
    saved: { term: activity.term, title: activity.title, points },
    removed: false,
  };
}

export function fromRoadmap(roadmap: Roadmap): Draft {
  return {
    roadmapId: roadmap.roadmapId,
    baseVersion: roadmap.version,
    supportsActivities: roadmap.activities !== undefined,
    items: [...roadmap.items.map(fromCourse), ...(roadmap.activities ?? []).map(fromActivity)],
  };
}

/** 새 과목 계획. 학점 항목은 kind=course, status=planned. */
export function addItem(draft: Draft, courseId: string, term: string): Draft {
  return append(draft, { kind: "course", courseId, title: null, term: term.trim(), points: null });
}

/** 과목이 아닌 새 계획. */
export function addActivity(draft: Draft, kind: string, title: string, term: string, points: number | null = null): Draft {
  return append(draft, { kind, courseId: null, title: title.trim(), term: term.trim(), points });
}

function append(draft: Draft, item: ItemSlot & Pick<DraftItem, "points">): Draft {
  return { ...draft, items: [...draft.items, { ...item, key: newKey(), status: "planned", removed: false }] };
}

/** 학기(활동은 이름과 예정 포인트도)를 고친다. 서버 항목은 같은 itemId로 저장한다. */
export function editItem(draft: Draft, key: string, change: { term: string; title?: string; points?: number | null }): Draft {
  return {
    ...draft,
    items: draft.items.map((item) =>
      item.key === key
        ? {
            ...item,
            term: change.term.trim(),
            title: item.courseId === null ? (change.title?.trim() ?? item.title) : null,
            points: change.points === undefined ? item.points : change.points,
          }
        : item,
    ),
  };
}

/** 서버 항목의 수정을 저장된 값으로 되돌린다. */
export function undoEdit(draft: Draft, key: string): Draft {
  return { ...draft, items: draft.items.map((item) => (item.key === key && item.saved ? { ...item, ...item.saved } : item)) };
}

/** 새 항목은 바로 빼고, 서버 항목은 저장 때 지우도록 표시한다(저장 전에는 되돌릴 수 있다). */
export function removeItem(draft: Draft, key: string): Draft {
  return {
    ...draft,
    items: draft.items.flatMap((item) => {
      if (item.key !== key) return [item];
      return item.saved ? [{ ...item, ...item.saved, removed: true }] : [];
    }),
  };
}

export function restoreItem(draft: Draft, key: string): Draft {
  return { ...draft, items: draft.items.map((item) => (item.key === key ? { ...item, removed: false } : item)) };
}

export const isEdited = ({ saved, removed, term, title, points }: DraftItem) =>
  saved !== undefined && !removed && (term !== saved.term || title !== saved.title || points !== saved.points);

export function changes(draft: Draft) {
  return {
    added: draft.items.filter((item) => !item.itemId),
    edited: draft.items.filter(isEdited),
    removed: draft.items.filter((item) => item.itemId && item.removed),
  };
}

export function isDirty(draft: Draft): boolean {
  const { added, edited, removed } = changes(draft);
  return added.length + edited.length + removed.length > 0;
}

/** 같은 학기의 같은 과목(활동은 같은 종류·이름)인지 비교하는 값. */
const slot = (item: ItemSlot) =>
  JSON.stringify([item.kind, item.courseId ?? item.title?.toLowerCase(), item.term]);

/** 편집본에 이미 있는 같은 항목. 지울 예정인 항목은 세지 않는다. */
export function findSame(draft: Draft, item: ItemSlot, exceptKey?: string) {
  return draft.items.find((other) => !other.removed && other.key !== exceptKey && slot(other) === slot(item));
}

/** PATCH 본문의 전체 items. 기존 항목은 서버 itemId를 유지하고, 새 항목은 itemId 없이 보낸다. */
export function toPayload(draft: Draft): ItemInput[] {
  return draft.items.flatMap(({ itemId, courseId, term, kind, status, removed }) => {
    if (removed || courseId === null) return [];
    return [itemId ? { itemId, courseId, term, kind, status } : { courseId, term, kind, status }];
  });
}

/** 편집본을 점검할 때 보내는 과목. 활동은 점검하지 않는다. */
export function toCheckItems(draft: Draft): CheckItem[] {
  return draft.items.flatMap(({ key, courseId, term, kind, status, removed }) => (removed || courseId === null ? [] : [{ itemId: key, courseId, term, kind, status }]));
}

/** 과목을 넣는다. 저장본에 있던 것을 방금 뺐다면 새 항목을 만들지 않고 되살린다. */
export function putCourse(draft: Draft, courseId: string, term: string): Draft {
  const taken = draft.items.find((item) => item.removed && item.courseId === courseId && item.status === "planned");
  return taken ? editItem(restoreItem(draft, taken.key), taken.key, { term }) : addItem(draft, courseId, term);
}

/** 수정안을 편집본에 옮긴다. */
export function applyFix(draft: Draft, changes: readonly FixChange[]): Draft {
  return changes.reduce((current, { op, courseId, itemId, to }) => {
    if (op === "add") return putCourse(current, courseId, to!);
    return op === "move" ? editItem(current, itemId!, { term: to! }) : removeItem(current, itemId!);
  }, draft);
}

/**
 * 예전 저장본의 계획을 지금 저장본 위에 올린 편집본. 저장은 학생이 한다.
 * 지금 목록에 없는 과목(지운 직접 입력 과목)과 지난 학기의 계획은 새로 넣을 수 없어 뺀다(skipped).
 */
export function toVersion(latest: Roadmap, version: RoadmapVersion, known: (courseId: string) => boolean) {
  const draft = fromRoadmap(latest);
  const kept = new Map<string, DraftItem>();
  const added: DraftItem[] = [];
  let skipped = 0;
  for (const old of [...version.items.map(fromCourse), ...version.activities.map(fromActivity)]) {
    const alike = draft.items.filter((item) => !kept.has(item.key) && item.kind === old.kind && item.courseId === old.courseId && item.status === old.status);
    const same = alike.find((item) => item.key === old.key) ?? alike.find((item) => item.term === old.term && item.title === old.title) ?? (old.courseId === null ? undefined : alike[0]);
    if (same) kept.set(same.key, { ...same, term: old.term, title: old.title, points: old.points });
    else if ((old.courseId !== null && !known(old.courseId)) || (old.status === "planned" && !isAfter(old.term) && planTermError(old.term) !== null)) skipped += 1;
    else added.push({ kind: old.kind, courseId: old.courseId, title: old.title, term: old.term, points: old.points, status: old.status, key: newKey(), removed: false });
  }
  return { draft: { ...draft, items: [...draft.items.map((item) => kept.get(item.key) ?? { ...item, removed: true }), ...added] }, skipped };
}

type Contents = Pick<RoadmapVersion, "items" | "activities">;

/** 두 저장본 사이에 바뀐 것. 되돌리기처럼 지웠다 다시 넣어 번호가 달라진 항목도 과목과 학기가 같으면 같은 것으로 본다. */
export function compareVersions(older: Contents, newer: Contents) {
  const rows = ({ items, activities }: Contents) => [...items.map(fromCourse), ...activities.map(fromActivity)];
  const left = rows(older);
  const take = (match: (item: DraftItem) => boolean) => {
    const index = left.findIndex(match);
    return index < 0 ? undefined : left.splice(index, 1)[0];
  };
  const edited: { item: DraftItem; old: DraftItem }[] = [];
  const unmatched = rows(newer).filter((item) => {
    const same = take((old) => slot(old) === slot(item));
    if (same && same.points !== item.points) edited.push({ item, old: same });
    return !same;
  });
  const added = unmatched.filter((item) => {
    const old = take((other) => other.key === item.key) ?? take((other) => other.kind === item.kind && other.courseId === item.courseId && other.title === item.title);
    if (old) edited.push({ item, old });
    return !old;
  });
  return { added, edited, removed: left };
}

const changedPoints = (from: number | null, to: number | null) =>
  to === null ? "예정 포인트 지움" : from === null ? `예정 포인트 ${pointsText(to)} 적음` : `예정 포인트 ${pointsText(from)}에서 ${pointsText(to)}로`;

/** 두 계획의 차이를 한 줄로. */
export function changeText(older: Contents, newer: Contents, nameOf: (courseId: string) => string): string {
  const { added, edited, removed } = compareVersions(older, newer);
  const name = (item: Pick<DraftItem, "courseId" | "title">) => (item.courseId === null ? brief(item.title ?? "") : nameOf(item.courseId));
  const parts = [
    ...added.map((item) => `${name(item)} 넣음(${termName(item.term)})`),
    ...edited.flatMap(({ item, old }) => [
      ...(old.title === item.title ? [] : [item.kind === "after" ? `${termName(old.term)} 계획의 글을 고침` : `${name(old)}의 이름을 '${name(item)}'(으)로 바꿈`]),
      ...(old.term === item.term ? [] : [`${name(item)} 옮김(${termName(old.term)}에서 ${termName(item.term)}로)`]),
      ...(old.points === item.points ? [] : [`${name(item)} ${changedPoints(old.points, item.points)}`]),
    ]),
    ...removed.map((item) => `${name(item)} 뺌`),
  ];
  return parts.length === 0 ? "과목과 학기는 그대로입니다." : parts.slice(0, 6).join(", ") + (parts.length > 6 ? ` 외 ${parts.length - 6}개` : "");
}

/** PATCH 본문의 전체 activities. 서버가 지원하지 않으면 undefined라 요청에 들어가지 않는다. */
export function toActivities(draft: Draft): ActivityInput[] | undefined {
  if (!draft.supportsActivities) return undefined;
  return draft.items.flatMap(({ itemId, courseId, title, term, kind, points, removed }) => {
    if (removed || courseId !== null || title === null) return [];
    return [{ ...(itemId && { activityId: itemId }), kind, title, term, ...(points !== null && { points }) }];
  });
}

/**
 * 409 뒤 서버 최신본 위에 학생의 변경(추가·수정·삭제)을 다시 올린 새 편집본. 저장은 하지 않는다.
 * - 이미 서버에서 사라진 항목에 대한 삭제·수정은 버린다(droppedRemovals, droppedEdits).
 * - 서버 최신본에 같은 항목·학기가 이미 있으면 다시 추가하지 않는다(skippedAdds).
 *   응답을 못 받은 저장이 실제로는 반영된 경우 같은 과목이 두 번 들어가는 것을 막는다.
 */
export function rebase(draft: Draft, latest: Roadmap) {
  const { added, edited, removed } = changes(draft);
  const removedIds = new Set(removed.map((item) => item.itemId));
  const edits = new Map(edited.map((item) => [item.itemId, item]));
  const base = fromRoadmap(latest);
  const items = base.items.map((item) => {
    if (removedIds.has(item.itemId)) return { ...item, removed: true };
    const mine = edits.get(item.itemId);
    return mine ? { ...item, term: mine.term, title: mine.title, points: mine.points } : item;
  });
  const present = new Set(items.map((item) => item.itemId));
  const onLatest: Draft = { ...base, items };
  const reAdded = added.filter((item) => !findSame(onLatest, item));
  return {
    draft: { ...onLatest, items: [...items, ...reAdded.map((item) => ({ ...item, key: newKey() }))] },
    droppedRemovals: removed.filter((item) => !present.has(item.itemId)).length,
    droppedEdits: edited.filter((item) => !present.has(item.itemId)).length,
    skippedAdds: added.length - reAdded.length,
  };
}
