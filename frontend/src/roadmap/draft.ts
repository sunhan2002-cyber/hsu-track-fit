import type { ItemInput, Roadmap, RoadmapItem } from "./roadmapApi";

/**
 * 저장 전 로드맵 편집본. 학생이 확인하고 저장할 때까지 서버에 보내지 않는다.
 * 학점 합계·필수과목 판단은 여기서 하지 않는다(서버 점검 결과만 쓴다).
 */
export type DraftItem = {
  /** 화면 안에서만 쓰는 키. 서버 항목은 itemId, 새 항목은 임시 값. */
  key: string;
  /** 서버 항목이면 서버 itemId. 새 항목(삭제 후 다시 넣은 항목 포함)은 없다. */
  itemId?: string;
  courseId: string;
  term: string;
  kind: string;
  status: string;
  /** 서버가 정한 인정 상태. 읽기 전용이며 요청에 넣지 않는다. */
  recognitionStatus?: string;
  /** 저장 시 지울 서버 항목. */
  removed: boolean;
};

export type Draft = {
  roadmapId: string;
  /** 이 편집본이 기준으로 삼은 서버 version. 저장 때 expectedVersion으로 보낸다. */
  baseVersion: number;
  items: DraftItem[];
};

let sequence = 0;
const newKey = () => `new-${++sequence}`;

function fromItem(item: RoadmapItem): DraftItem {
  return {
    key: item.itemId,
    itemId: item.itemId,
    courseId: item.courseId,
    term: item.term,
    kind: item.kind,
    status: item.status,
    recognitionStatus: item.recognitionStatus,
    removed: false,
  };
}

export function fromRoadmap(roadmap: Roadmap): Draft {
  return { roadmapId: roadmap.roadmapId, baseVersion: roadmap.version, items: roadmap.items.map(fromItem) };
}

/** 새 과목 계획. W1 학점 항목은 kind=course, status=planned. */
export function addItem(draft: Draft, courseId: string, term: string): Draft {
  const item: DraftItem = { key: newKey(), courseId, term: term.trim(), kind: "course", status: "planned", removed: false };
  return { ...draft, items: [...draft.items, item] };
}

/** 새 항목은 바로 빼고, 서버 항목은 저장 때 지우도록 표시한다(저장 전에는 되돌릴 수 있다). */
export function removeItem(draft: Draft, key: string): Draft {
  return {
    ...draft,
    items: draft.items.flatMap((item) => {
      if (item.key !== key) return [item];
      return item.itemId ? [{ ...item, removed: true }] : [];
    }),
  };
}

export function restoreItem(draft: Draft, key: string): Draft {
  return { ...draft, items: draft.items.map((item) => (item.key === key ? { ...item, removed: false } : item)) };
}

export function changes(draft: Draft) {
  return {
    added: draft.items.filter((item) => !item.itemId),
    removed: draft.items.filter((item) => item.itemId && item.removed),
  };
}

export function isDirty(draft: Draft): boolean {
  const { added, removed } = changes(draft);
  return added.length > 0 || removed.length > 0;
}

/** PATCH 본문의 전체 items. 기존 항목은 서버 itemId를 유지하고, 새 항목은 itemId 없이 보낸다. */
export function toPayload(draft: Draft): ItemInput[] {
  return draft.items
    .filter((item) => !item.removed)
    .map(({ itemId, courseId, term, kind, status }) => (itemId ? { itemId, courseId, term, kind, status } : { courseId, term, kind, status }));
}

/**
 * 409 뒤 서버 최신본 위에 학생의 변경(추가·삭제)을 다시 올린 새 편집본. 저장은 하지 않는다.
 * - 이미 서버에서 사라진 항목에 대한 삭제는 버린다(droppedRemovals).
 * - 서버 최신본에 같은 과목·학기가 이미 있으면 다시 추가하지 않는다(skippedAdds).
 *   응답을 못 받은 저장이 실제로는 반영된 경우 같은 과목이 두 번 들어가는 것을 막는다.
 */
export function rebase(draft: Draft, latest: Roadmap): { draft: Draft; droppedRemovals: number; skippedAdds: number } {
  const { added, removed } = changes(draft);
  const removedIds = new Set(removed.map((item) => item.itemId));
  const base = fromRoadmap(latest);
  const stillThere = base.items.filter((item) => removedIds.has(item.itemId)).length;
  const existing = new Set(base.items.filter((item) => !removedIds.has(item.itemId)).map((item) => `${item.courseId}@${item.term}`));
  const reAdded = added.filter((item) => !existing.has(`${item.courseId}@${item.term}`));
  return {
    draft: {
      ...base,
      items: [
        ...base.items.map((item) => (removedIds.has(item.itemId) ? { ...item, removed: true } : item)),
        ...reAdded.map((item) => ({ ...item, key: newKey() })),
      ],
    },
    droppedRemovals: removedIds.size - stillThere,
    skippedAdds: added.length - reAdded.length,
  };
}

/** 입력 편의를 위한 학기 후보(학생 현재 학기 다음부터). 검증은 서버가 한다. */
export function termSuggestions(currentTerm: string | null | undefined, count = 8): string[] {
  const match = /^(\d{4})-([12])$/.exec(currentTerm ?? "");
  let year = match ? Number(match[1]) : new Date().getFullYear();
  let half = match ? Number(match[2]) : 0;
  const result: string[] = [];
  for (let i = 0; i < count; i += 1) {
    if (half === 2) {
      year += 1;
      half = 1;
    } else {
      half += 1;
    }
    result.push(`${year}-${half}`);
  }
  return result;
}
