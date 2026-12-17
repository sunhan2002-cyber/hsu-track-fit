import { describe, expect, it } from "vitest";
import { addItem, changes, fromRoadmap, isDirty, rebase, removeItem, restoreItem, termSuggestions, toPayload } from "./draft";
import type { Roadmap } from "./roadmapApi";

const roadmap = (version: number, items: [string, string, string][]): Roadmap => ({
  roadmapId: "R1",
  studentId: "SYN-STU-01",
  version,
  sourceRoadmapId: "SYN-ROADMAP-01",
  updatedAt: "2026-12-16T02:00:00+00:00",
  items: items.map(([itemId, courseId, term]) => ({
    itemId,
    courseId,
    term,
    kind: "course",
    status: "planned",
    recognitionStatus: "needs_review",
  })),
});

const base = roadmap(1, [
  ["I1", "SYN-COURSE-01", "2027-1"],
  ["I2", "SYN-COURSE-02", "2027-1"],
]);

describe("로드맵 편집본 (저장 전)", () => {
  it("기존 항목은 서버 itemId를 유지하고, 새 항목은 itemId 없이, recognitionStatus는 보내지 않는다", () => {
    const draft = addItem(removeItem(fromRoadmap(base), "I1"), "SYN-COURSE-01", " 2027-2 ");
    expect(toPayload(draft)).toEqual([
      { itemId: "I2", courseId: "SYN-COURSE-02", term: "2027-1", kind: "course", status: "planned" },
      { courseId: "SYN-COURSE-01", term: "2027-2", kind: "course", status: "planned" },
    ]);
    expect(JSON.stringify(toPayload(draft))).not.toContain("recognitionStatus");
    expect(draft.baseVersion).toBe(1);
  });

  it("서버 항목 삭제는 저장 전까지 되돌릴 수 있고, 새 항목 삭제는 바로 빠진다", () => {
    let draft = removeItem(fromRoadmap(base), "I1");
    expect(changes(draft).removed.map((i) => i.itemId)).toEqual(["I1"]);
    draft = restoreItem(draft, "I1");
    expect(isDirty(draft)).toBe(false);
    draft = addItem(draft, "SYN-COURSE-03", "2027-2");
    const added = changes(draft).added[0];
    draft = removeItem(draft, added.key);
    expect(draft.items).toHaveLength(2);
    expect(isDirty(draft)).toBe(false);
  });

  it("409 뒤 다시 적용: 최신본 기준 version으로 바꾸고, 사라진 항목 삭제는 버리고, 이미 있는 과목·학기는 다시 넣지 않는다", () => {
    let draft = removeItem(removeItem(fromRoadmap(base), "I1"), "I2");
    draft = addItem(draft, "SYN-COURSE-03", "2027-2");
    draft = addItem(draft, "SYN-COURSE-04", "2027-1");
    // 다른 탭이 I2를 지우고 SYN-COURSE-03 2027-2를 이미 넣어 version 2가 됐다.
    const latest = roadmap(2, [
      ["I1", "SYN-COURSE-01", "2027-1"],
      ["I9", "SYN-COURSE-03", "2027-2"],
    ]);
    const result = rebase(draft, latest);
    expect(result.draft.baseVersion).toBe(2);
    expect(result.droppedRemovals).toBe(1);
    expect(result.skippedAdds).toBe(1);
    expect(toPayload(result.draft)).toEqual([
      { itemId: "I9", courseId: "SYN-COURSE-03", term: "2027-2", kind: "course", status: "planned" },
      { courseId: "SYN-COURSE-04", term: "2027-1", kind: "course", status: "planned" },
    ]);
  });

  it("학기 후보는 학생 현재 학기 다음부터 만든다(입력 편의일 뿐 검증은 서버)", () => {
    expect(termSuggestions("2026-2", 3)).toEqual(["2027-1", "2027-2", "2028-1"]);
    expect(termSuggestions("2027-1", 2)).toEqual(["2027-2", "2028-1"]);
  });
});
