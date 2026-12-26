import type { History, HistoryChange } from "./historyApi";
import { activityKey, courseKey, type ActivityValue, type CourseValue } from "./records";

/** 저장 전 이력 편집본. 학생이 확인하고 저장할 때까지 서버에 보내지 않는다. */
export type Entry<Value> = {
  /** 화면 안에서만 쓰는 키. */
  key: string;
  /** 서버 기록 ID. 새 기록은 없다. */
  recordId?: string;
  value: Value;
  /** 서버에 저장된 값. 새 기록은 없다. */
  saved?: Value;
  /** 서버가 정한 인정 상태(과목만). 읽기 전용. */
  recognitionStatus?: string;
  /** 저장 시 지울 기록. */
  removed: boolean;
};

export type HistoryDraft = {
  baseVersion: number;
  goal: string;
  interests: string[];
  courses: Entry<CourseValue>[];
  activities: Entry<ActivityValue>[];
};

let sequence = 0;
const newKey = () => `new-${++sequence}`;
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function fromHistory(history: History): HistoryDraft {
  const entry = <Value>(recordId: string, value: Value, recognitionStatus?: string): Entry<Value> => ({
    key: recordId,
    recordId,
    value,
    saved: value,
    recognitionStatus,
    removed: false,
  });
  return {
    baseVersion: history.version,
    goal: history.goal ?? "",
    interests: history.interests,
    courses: history.courses.map(({ recordId, recognitionStatus, term, courseCode, title, credits, category, trackSlot, status }) =>
      entry(recordId, { term, courseCode, title, credits, category: category ?? null, trackSlot: trackSlot ?? null, status }, recognitionStatus),
    ),
    activities: history.activities.map(({ recordId, type, title, term, url, summary, skill, level }) =>
      entry(recordId, { type, title, term: term ?? null, url: url ?? null, summary: summary ?? null, skill: skill ?? null, level: level ?? null }),
    ),
  };
}

/** key가 있으면 그 기록을 고치고, 없으면 새로 넣는다. */
export function putEntry<Value>(entries: Entry<Value>[], value: Value, key?: string): Entry<Value>[] {
  if (key === undefined) return [...entries, { key: newKey(), value, removed: false }];
  return entries.map((entry) => (entry.key === key ? { ...entry, value } : entry));
}

/** 새 기록은 바로 빼고, 서버 기록은 저장 때 지우도록 표시한다. */
export function removeEntry<Value>(entries: Entry<Value>[], key: string): Entry<Value>[] {
  return entries.flatMap((entry) => {
    if (entry.key !== key) return [entry];
    return entry.saved ? [{ ...entry, value: entry.saved, removed: true }] : [];
  });
}

/** 삭제 표시와 수정을 저장된 값으로 되돌린다. */
export function resetEntry<Value>(entries: Entry<Value>[], key: string): Entry<Value>[] {
  return entries.map((entry) => (entry.key === key && entry.saved ? { ...entry, value: entry.saved, removed: false } : entry));
}

export const entryState = (entry: Entry<unknown>) => {
  if (entry.removed) return "removed";
  if (!entry.saved) return "new";
  return sameValue(entry.value, entry.saved) ? "saved" : "edited";
};

function entryChanges<Value>(entries: Entry<Value>[]) {
  const of = (state: string) => entries.filter((entry) => entryState(entry) === state);
  return { added: of("new"), edited: of("edited"), removed: of("removed") };
}

export function historyChanges(draft: HistoryDraft, saved: History) {
  const courses = entryChanges(draft.courses);
  const activities = entryChanges(draft.activities);
  const goal = draft.goal.trim() !== (saved.goal ?? "");
  const interests = !sameValue(draft.interests, saved.interests);
  const count = [courses, activities].reduce((sum, part) => sum + part.added.length + part.edited.length + part.removed.length, 0);
  return { courses, activities, goal, interests, dirty: goal || interests || count > 0 };
}

export function toChange(draft: HistoryDraft): HistoryChange {
  const values = <Value>(entries: Entry<Value>[]) =>
    entries.flatMap(({ recordId, value, removed }) => (removed ? [] : [recordId ? { recordId, ...value } : { ...value }]));
  return {
    expectedVersion: draft.baseVersion,
    goal: draft.goal.trim() || null,
    interests: draft.interests,
    courses: values(draft.courses),
    activities: values(draft.activities),
  };
}

/**
 * 409 뒤 서버 최신본 위에 학생이 바꾼 것만 다시 올린다. 저장은 하지 않는다.
 * - 서버에서 사라진 기록의 수정·삭제는 버린다(dropped).
 * - 새로 넣은 기록이 최신본에 이미 있으면 값이 같을 때 빼고(skipped), 다르면 그 기록의 수정으로 보여 준다.
 */
export function rebaseHistory(draft: HistoryDraft, before: History, latest: History) {
  const base = fromHistory(latest);
  let dropped = 0;
  let skipped = 0;
  const merge = <Value>(mine: Entry<Value>[], theirs: Entry<Value>[], identity: (value: Value) => string) => {
    let entries = theirs;
    const { added, edited, removed } = entryChanges(mine);
    for (const entry of removed) {
      if (entries.some((other) => other.recordId === entry.recordId)) entries = removeEntry(entries, entry.key);
      else dropped += 1;
    }
    for (const entry of edited) {
      if (entries.some((other) => other.recordId === entry.recordId)) entries = putEntry(entries, entry.value, entry.key);
      else dropped += 1;
    }
    for (const entry of added) {
      const same = entries.find((other) => !other.removed && identity(other.value) === identity(entry.value));
      if (same && sameValue(same.value, entry.value)) skipped += 1;
      else entries = putEntry(entries, entry.value, same?.key);
    }
    return entries;
  };
  const courses = merge(draft.courses, base.courses, courseKey);
  const activities = merge(draft.activities, base.activities, activityKey);
  const mine = historyChanges(draft, before);
  return {
    draft: {
      ...base,
      goal: mine.goal ? draft.goal : base.goal,
      interests: mine.interests ? draft.interests : base.interests,
      courses,
      activities,
    },
    dropped,
    skipped,
  };
}
