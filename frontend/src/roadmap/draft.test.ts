import { describe, expect, it } from "vitest";
import {
  addActivity,
  addItem,
  applyFix,
  changes,
  changeText,
  compareVersions,
  editItem,
  findSame,
  fromRoadmap,
  isDirty,
  rebase,
  removeItem,
  restoreItem,
  toActivities,
  toCheckItems,
  toPayload,
  toVersion,
  undoEdit,
} from "./draft";
import { issueMessage } from "./labels";
import { offeringFor, offeringText } from "./offering";
import type { Course, FixChange, Roadmap, RoadmapVersion } from "./roadmapApi";
import { planTermError, termSuggestions } from "./terms";

const roadmap = (version: number, items: [string, string, string][]): Roadmap => ({
  roadmapId: "R1",
  studentId: "SYN-STU-01",
  version,
  name: "1안", isMain: true, sourceRoadmapId: "SYN-ROADMAP-01",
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

});

describe("학기 수정 (W2-GH-02)", () => {
  it("서버 항목은 같은 itemId로 학기만 바꾸고, 원래 학기로 되돌리면 변경이 없다", () => {
    const draft = editItem(fromRoadmap(base), "I1", { term: " 2027-2 " });
    expect(changes(draft).edited.map((i) => [i.itemId, i.saved!.term, i.term])).toEqual([["I1", "2027-1", "2027-2"]]);
    expect(toPayload(draft)[0]).toEqual({ itemId: "I1", courseId: "SYN-COURSE-01", term: "2027-2", kind: "course", status: "planned" });
    expect(isDirty(undoEdit(draft, "I1"))).toBe(false);
    expect(isDirty(editItem(draft, "I1", { term: "2027-1" }))).toBe(false);
  });

  it("고친 항목을 지우면 저장된 값 기준의 삭제 하나로 센다. 삭제를 취소하면 저장된 학기로 돌아온다", () => {
    const draft = removeItem(editItem(fromRoadmap(base), "I1", { term: "2027-2" }), "I1");
    expect(changes(draft)).toMatchObject({ added: [], edited: [], removed: [{ itemId: "I1", term: "2027-1" }] });
    expect(isDirty(restoreItem(draft, "I1"))).toBe(false);
  });

  it("같은 학기의 같은 과목을 찾는다. 삭제 예정 항목은 세지 않아 삭제 후 재추가를 막지 않는다", () => {
    const draft = fromRoadmap(base);
    const same = { kind: "course", courseId: "SYN-COURSE-01", title: null, term: "2027-1" };
    expect(findSame(draft, same)?.itemId).toBe("I1");
    expect(findSame(draft, same, "I1")).toBeUndefined();
    expect(findSame(draft, { ...same, term: "2027-2" })).toBeUndefined();
    expect(findSame(removeItem(draft, "I1"), same)).toBeUndefined();
  });

  it("409 뒤 다시 적용: 내 학기 수정은 최신본 위에 올리고, 서버에서 사라진 항목의 수정은 버린다", () => {
    const draft = editItem(editItem(fromRoadmap(base), "I1", { term: "2027-2" }), "I2", { term: "2028-1" });
    const latest = roadmap(2, [["I1", "SYN-COURSE-01", "2028-2"]]); // 다른 탭이 I1 학기를 바꾸고 I2를 지웠다
    const result = rebase(draft, latest);
    expect(result.droppedEdits).toBe(1);
    expect(changes(result.draft).edited.map((i) => [i.itemId, i.saved!.term, i.term])).toEqual([["I1", "2028-2", "2027-2"]]);
    expect(result.draft.baseVersion).toBe(2);
  });
});

describe("비교과·교외 활동 (W2-GH-02 제안 계약)", () => {
  const withActivities: Roadmap = { ...base, activities: [{ activityId: "A1", kind: "program", title: "발표 실습 워크숍", term: "2027-1" }] };

  it("서버가 지원하지 않으면 활동을 보내지 않는다", () => {
    const draft = addActivity(fromRoadmap(base), "program", "발표 실습 워크숍", "2027-1");
    expect(draft.supportsActivities).toBe(false);
    expect(toActivities(draft)).toBeUndefined();
    expect(toPayload(draft)).toHaveLength(2); // 활동이 과목 items에 섞이지 않는다
  });

  it("지원하면 기존 활동은 activityId를 유지하고 새 활동은 ID 없이 보낸다. 과목 items와 섞지 않는다", () => {
    let draft = editItem(fromRoadmap(withActivities), "A1", { term: "2027-2", title: "발표 워크숍 심화" });
    draft = addActivity(draft, "external", " 공모전 준비 ", "2027-1");
    expect(toActivities(draft)).toEqual([
      { activityId: "A1", kind: "program", title: "발표 워크숍 심화", term: "2027-2" },
      { kind: "external", title: "공모전 준비", term: "2027-1" },
    ]);
    expect(toPayload(draft)).toHaveLength(2);
    expect(toActivities(removeItem(fromRoadmap(withActivities), "A1"))).toEqual([]);
  });

  it("같은 이름의 활동은 대소문자를 가리지 않고 같은 학기 중복으로 본다. 종류가 다르면 다른 활동이다", () => {
    const draft = addActivity(fromRoadmap(withActivities), "external", "UX Camp", "2027-1");
    expect(findSame(draft, { kind: "external", courseId: null, title: "ux camp", term: "2027-1" })).toBeTruthy();
    expect(findSame(draft, { kind: "program", courseId: null, title: "UX Camp", term: "2027-1" })).toBeUndefined();
  });
});

describe("수정안 적용", () => {
  const change = (op: FixChange["op"], courseId: string, itemId: string | null, to: string | null): FixChange => ({
    op, courseId, itemId, from: null, to, text: "", note: "", sourceUrl: null,
  });

  it("옮기기와 넣기, 빼기를 편집본에만 올리고 적용 전 편집본은 그대로 둔다", () => {
    const draft = fromRoadmap(base);
    const after = applyFix(draft, [change("move", "SYN-COURSE-02", "I2", "2028-1"), change("add", "SYN-COURSE-03", null, "2027-1"), change("remove", "SYN-COURSE-01", "I1", null)]);
    expect(toPayload(after)).toEqual([
      { itemId: "I2", courseId: "SYN-COURSE-02", term: "2028-1", kind: "course", status: "planned" },
      { courseId: "SYN-COURSE-03", term: "2027-1", kind: "course", status: "planned" },
    ]);
    expect(isDirty(draft)).toBe(false);
  });

  it("방금 뺀 과목을 다시 넣는 안이면 새 항목을 만들지 않고 저장된 항목을 되살린다", () => {
    const taken = removeItem(fromRoadmap(base), "I1");
    expect(isDirty(applyFix(taken, [change("add", "SYN-COURSE-01", null, "2027-1")]))).toBe(false);
    const later = applyFix(taken, [change("add", "SYN-COURSE-01", null, "2028-1")]);
    expect(changes(later).edited.map((item) => [item.itemId, item.term])).toEqual([["I1", "2028-1"]]);
    expect(changes(later).added).toEqual([]);
  });

  it("점검에는 지울 과목과 활동을 빼고, 새 과목은 임시 번호로 보낸다. 수정안의 번호로 그 항목을 고칠 수 있다", () => {
    let draft = addActivity(addItem(removeItem(fromRoadmap(base), "I1"), "SYN-COURSE-03", "2027-2"), "program", "워크숍", "2027-1");
    const sent = toCheckItems(draft);
    expect(sent.map(({ courseId, term }) => [courseId, term])).toEqual([["SYN-COURSE-02", "2027-1"], ["SYN-COURSE-03", "2027-2"]]);
    draft = applyFix(draft, [change("move", "SYN-COURSE-03", sent[1].itemId, "2028-2")]);
    expect(changes(draft).added.filter((item) => item.courseId !== null).map((item) => item.term)).toEqual(["2028-2"]);
  });
});

describe("저장본 이력", () => {
  const version = (number: number, items: [string, string, string][], activities: RoadmapVersion["activities"] = []): RoadmapVersion => ({
    version: number, savedAt: "2026-12-16T02:00:00+00:00", reason: null, items: roadmap(number, items).items, activities,
  });
  const known = (courseId: string) => courseId !== "GONE";

  it("예전 계획을 지금 저장본 위에 올린다. 남아 있는 항목은 번호를 지키고, 그 뒤에 넣은 과목은 지울 항목이 된다", () => {
    const latest = roadmap(3, [["I1", "SYN-COURSE-01", "2027-2"], ["I7", "SYN-COURSE-07", "2027-1"]]);
    const { draft, skipped } = toVersion(latest, version(1, [["I1", "SYN-COURSE-01", "2027-1"], ["I2", "SYN-COURSE-02", "2027-1"]]), known);
    expect(skipped).toBe(0);
    expect(draft.baseVersion).toBe(3);
    expect(toPayload(draft)).toEqual([
      { itemId: "I1", courseId: "SYN-COURSE-01", term: "2027-1", kind: "course", status: "planned" },
      { courseId: "SYN-COURSE-02", term: "2027-1", kind: "course", status: "planned" },
    ]);
    expect(changes(draft).removed.map((item) => item.itemId)).toEqual(["I7"]);
  });

  it("지웠다가 다시 넣어 번호가 달라진 과목은 새로 넣지 않고 지금 항목을 쓴다", () => {
    const latest = roadmap(4, [["I9", "SYN-COURSE-01", "2027-2"]]);
    const { draft } = toVersion(latest, version(1, [["I1", "SYN-COURSE-01", "2027-1"]]), known);
    expect(toPayload(draft)).toEqual([{ itemId: "I9", courseId: "SYN-COURSE-01", term: "2027-1", kind: "course", status: "planned" }]);
  });

  it("목록에서 사라진 과목과 지난 학기의 계획은 넣을 수 없어 빼고 몇 개인지 알린다", () => {
    const { draft, skipped } = toVersion(roadmap(2, []), version(1, [["I1", "GONE", "2027-1"], ["I2", "SYN-COURSE-02", "2026-2"], ["I3", "SYN-COURSE-03", "2027-1"]]), known);
    expect(skipped).toBe(2);
    expect(toPayload(draft).map((item) => item.courseId)).toEqual(["SYN-COURSE-03"]);
  });

  it("활동도 이름과 학기로 되돌린다", () => {
    const latest: Roadmap = { ...roadmap(2, []), activities: [{ activityId: "A2", kind: "program", title: "새 워크숍", term: "2027-1" }] };
    const { draft } = toVersion(latest, version(1, [], [{ activityId: "A1", kind: "external", title: "공모전", term: "2027-1" }]), known);
    expect(toActivities(draft)).toEqual([{ kind: "external", title: "공모전", term: "2027-1" }]);
  });

  it("두 저장본의 차이를 넣음, 옮김, 뺌으로 나눈다. 번호만 달라진 같은 과목은 차이로 세지 않는다", () => {
    const older = version(1, [["I1", "SYN-COURSE-01", "2027-1"], ["I2", "SYN-COURSE-02", "2027-1"], ["I3", "SYN-COURSE-03", "2027-1"]]);
    const newer = version(2, [["I8", "SYN-COURSE-01", "2027-1"], ["I2", "SYN-COURSE-02", "2028-1"], ["I4", "SYN-COURSE-04", "2027-1"]]);
    const { added, edited, removed } = compareVersions(older, newer);
    expect(added.map((item) => item.courseId)).toEqual(["SYN-COURSE-04"]);
    expect(edited.map(({ item, old }) => [item.courseId, old.term, item.term])).toEqual([["SYN-COURSE-02", "2027-1", "2028-1"]]);
    expect(removed.map((item) => item.courseId)).toEqual(["SYN-COURSE-03"]);
    expect(compareVersions(older, older)).toEqual({ added: [], edited: [], removed: [] });
  });

  it("활동의 이름, 학기, 예정 포인트 가운데 무엇이 바뀌었는지 따로 적는다", () => {
    const activity = (activityId: string, title: string, term: string, points?: number | null) => ({ activityId, kind: "program", title, term, points });
    const text = (older: RoadmapVersion["activities"], newer: RoadmapVersion["activities"]) => changeText(version(1, [], older), version(2, [], newer), String);
    const before = activity("A1", "공모전", "2027-1", 20);
    expect(text([before], [{ ...before, points: 50 }])).toBe("공모전 예정 포인트 20pt에서 50pt로");
    expect(text([before], [{ ...before, points: null }])).toBe("공모전 예정 포인트 지움");
    expect(text([activity("A1", "공모전", "2027-1")], [before])).toBe("공모전 예정 포인트 20pt 적음"); // 예전 저장본에는 포인트 칸이 없다
    expect(text([before], [activity("A1", "해커톤", "2027-2", 30)])).toBe("공모전의 이름을 '해커톤'(으)로 바꿈, 해커톤 옮김(2027년 1학기에서 2027년 2학기로), 해커톤 예정 포인트 20pt에서 30pt로");
    expect(text([before], [{ ...before, activityId: "A9" }])).toBe("과목과 학기는 그대로입니다.");
  });

  it("졸업 후 계획도 되돌리고, 긴 글은 차이에 앞부분만 적는다", () => {
    const after = (activityId: string, title: string, term: string) => ({ activityId, kind: "after", title, term });
    const long = "정보처리기사와 빅데이터분석기사를 따고\n공공기관의 데이터 분석가로 일하면서 대학원을 알아본다.";
    const { draft, skipped } = toVersion({ ...roadmap(2, []), activities: [] }, version(1, [], [after("A1", long, "G1")]), known);
    expect([skipped, toActivities(draft)]).toEqual([0, [{ kind: "after", title: long, term: "G1" }]]);
    const text = (older: RoadmapVersion["activities"], newer: RoadmapVersion["activities"]) => changeText(version(1, [], older), version(2, [], newer), String);
    expect(text([], [after("A1", long, "G1")])).toBe("정보처리기사와 빅데이터분석기사를 따고 공공기관의 데이터 분석가로 일하면서… 넣음(졸업 1년 차)");
    expect(text([after("A1", long, "G1")], [after("A1", "대학원 진학", "G3")])).toBe("졸업 1년 차 계획의 글을 고침, 대학원 진학 옮김(졸업 1년 차에서 졸업 3년 차로)");
  });

  it("예전 저장본으로 되돌리면 그때의 예정 포인트가 돌아온다", () => {
    const now = { activityId: "A1", kind: "program", title: "공모전", term: "2027-1", points: 50 };
    const latest: Roadmap = { ...roadmap(3, []), activities: [now] };
    const { draft } = toVersion(latest, version(1, [], [{ ...now, points: 20 }, { ...now, activityId: "A2", title: "해커톤", points: 30 }]), known);
    expect(toActivities(draft)).toEqual([{ ...now, points: 20 }, { kind: "program", title: "해커톤", term: "2027-1", points: 30 }]);
  });
});

describe("학기 규칙과 개설 상태 (W2-GH-02)", () => {
  it("학기 후보는 학생 현재 학기 다음부터, 첫 계획 학기 2027-1보다 앞서지 않게 만든다", () => {
    expect(termSuggestions("2026-2", 3)).toEqual(["2027-1", "2027-2", "2028-1"]);
    expect(termSuggestions("2027-1", 2)).toEqual(["2027-2", "2028-1"]);
    expect(termSuggestions("2025-1", 1)).toEqual(["2027-1"]);
    expect(termSuggestions(null, 1)).toEqual(["2027-1"]);
  });

  it.each([
    ["2027-1", null],
    [" 2030-2 ", null],
    ["", "학기를 입력하세요."],
    ["2027-3", "'2027-3'은(는) 쓸 수 없는 학기입니다"],
    ["2027-S", "쓸 수 없는 학기입니다"],
    ["27-1", "쓸 수 없는 학기입니다"],
    ["2026-2", "2027-1부터 계획할 수 있습니다"],
  ])("학기 %j → %j", (value, expected) => {
    const error = planTermError(value);
    if (expected === null) expect(error).toBeNull();
    else expect(error).toContain(expected);
  });

  const course = (extra: Partial<Course>): Course => ({
    courseId: "C1",
    title: "과목",
    credits: 3,
    sourceStatus: "verified",
    applicabilityStatus: "applies",
    ...extra,
  });
  const official = (term: string, status = "confirmed") => ({ term, status, sourceUrl: "https://www.hansung.ac.kr/timetable" });

  it("계획 학기의 공식 개설 근거가 있을 때만 확정이고, 자료가 없거나 다른 학기뿐이면 미확인이다", () => {
    expect(offeringText(offeringFor(course({}), "2027-1"), "2027-1")).toBe("2027-1 개설 미확인");
    expect(offeringText(offeringFor(undefined, "2027-1"), "2027-1")).toBe("2027-1 개설 미확인");
    expect(offeringText(offeringFor(course({}), "2027-1", "2026-2"), "2027-1")).toBe("2027-1 개설 미확인 (2026-2 개설 참고)");
    expect(offeringText(offeringFor(course({ offerings: [official("2026-2")] }), "2027-1"), "2027-1")).toBe("2027-1 개설 미확인 (2026-2 개설 참고)");
    expect(offeringFor(course({ offerings: [official("2026-2"), official("2027-1")] }), "2027-1").confirmed).toBe(true);
    // 2027-1이 확정이어도 2027-2는 따로 확인해야 한다.
    expect(offeringFor(course({ offerings: [official("2027-1")] }), "2027-2")).toMatchObject({ confirmed: false, pastTerm: "2027-1" });
    // 확인되지 않은 학기는 다른 학기의 참고로도 쓰지 않는다.
    expect(offeringFor(course({ offerings: [official("2027-1", "unverified")] }), "2027-2").pastTerm).toBeNull();
  });

  it("교육과정의 학년과 학기는 참고로만 적고, 개설 확인으로 보지 않는다", () => {
    const planned = course({ curriculumTerms: ["4-1"], offerings: [official("2026-2")] });
    expect(offeringText(offeringFor(planned, "2029-1"), "2029-1")).toBe("2029-1 개설 미확인 (교육과정 4학년 1학기, 2026-2 개설 참고)");
    expect(offeringText(offeringFor(course({ curriculumTerms: ["3-1", "3-2"] }), "2027-1"), "2027-1")).toBe("2027-1 개설 미확인 (교육과정 3학년 1학기, 3학년 2학기)");
    expect(offeringText(offeringFor(course({ curriculumTerms: ["3-1"], offerings: [official("2027-1")] }), "2027-1"), "2027-1")).toBe("2027-1 개설 확인");
  });

  it("합성 자료, 근거 링크 없음, 미확정 상태는 확정으로 보지 않는다", () => {
    expect(offeringFor(course({ sourceStatus: "synthetic", offerings: [official("2027-1")] }), "2027-1").confirmed).toBe(false);
    expect(offeringFor(course({ offerings: [{ term: "2027-1", status: "confirmed" }] }), "2027-1").confirmed).toBe(false);
    expect(offeringFor(course({ offerings: [{ ...official("2027-1"), sourceUrl: "javascript:alert(1)" }] }), "2027-1").confirmed).toBe(false);
    expect(offeringFor(course({ offerings: [official("2027-1", "unverified")] }), "2027-1").confirmed).toBe(false);
    expect(offeringFor(course({ offerings: "깨진 값" }), "2027-1").confirmed).toBe(false);
  });
});

describe("점검 문구", () => {
  it("서버가 코드만 보내면 읽을 수 있는 이유로 바꾸고, 서버가 쓴 문장과 모르는 코드는 그대로 둔다", () => {
    const codeOnly = (code: string) => issueMessage({ code, message: code });
    expect(codeOnly("RULE_NEEDS_REVIEW")).toBe("내 학번·대학·트랙이나 규칙 자료가 확인되지 않아 적용 여부를 판단하지 않았습니다.");
    expect(codeOnly("RECOGNITION_NEEDS_REVIEW")).toContain("취득 학점에 넣지 않았습니다");
    expect(issueMessage({ code: "RULE_NEEDS_REVIEW", message: "서버가 쓴 이유" })).toBe("서버가 쓴 이유");
    expect(codeOnly("NEW_SERVER_CODE")).toBe("NEW_SERVER_CODE");
  });
});
