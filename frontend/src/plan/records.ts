import { studentChanged, type ApiClient } from "../api/client";
import type { History } from "../history/historyApi";
import type { SchoolRecords } from "../history/SchoolRecordsImport";
import { totalsOf } from "../history/schoolTotals";
import { mainName } from "../roadmap/labels";
import type { Catalog, Graduation, GraduationArea, Roadmap, RoadmapApi } from "../roadmap/roadmapApi";
import { isAfter } from "../roadmap/terms";
import type { Student } from "../session/sessionApi";

/** '내 계획' 패널이 쓰는 저장된 기록. 하나를 못 불러와도 나머지는 보여 주므로, 못 불러온 것은 null로 두고 이름을 missed에 적는다. */
export type PlanRecords = {
  school: SchoolRecords | null;
  graduation: Graduation | null;
  /** 대표 계획. */
  roadmap: Roadmap | null;
  /** 계획이 여러 개일 때 대표 계획의 이름. */
  main: string | null;
  history: History | null;
  missed: readonly ("school" | "graduation" | "roadmap" | "history")[];
};

export async function loadRecords(api: ApiClient, roadmapApi: RoadmapApi, signal: AbortSignal, student: Student): Promise<PlanRecords> {
  const [graduation, roadmaps, history, school] = await Promise.allSettled([
    roadmapApi.graduation(null, signal),
    roadmapApi.list(signal),
    api.request<History>("/history", { signal }),
    api.request<SchoolRecords>("/school-records", { signal }),
  ]);
  const value = <T>(result: PromiseSettledResult<T>) => (result.status === "fulfilled" ? result.value : null);
  const asked = { school, graduation, roadmap: roadmaps, history };
  const records: PlanRecords = {
    school: value(school), graduation: value(graduation), roadmap: value(roadmaps)?.[0] ?? null, main: mainName(value(roadmaps) ?? []), history: value(history),
    missed: (Object.keys(asked) as (keyof typeof asked)[]).filter((name) => asked[name].status === "rejected"),
  };
  // 다른 탭이 학생을 바꿨으면 다른 학생의 기록이 올 수 있다. 하나라도 섞였으면 아무것도 보여 주지 않는다.
  const basis = records.graduation?.basis as { studentId?: string } | undefined;
  const owners = [records.school?.studentId, basis?.studentId, records.roadmap?.studentId, records.history?.studentId];
  if (owners.some((owner) => owner && owner !== student.studentId)) throw studentChanged();
  return records;
}

/** 확인된 값과 기준. 확인되지 않은 값은 0이 아니라 null이다. */
export type Progress = { label: string; value: number | null; minimum: number | null; unit: string };
export type PlanTerm = { term: string; credits: number; names: string[] };
export type PlanSummary = {
  /** 확정 취득 학점. 수강 중이거나 계획한 학점은 넣지 않는다. */
  earned: number | null;
  required: number | null;
  /** 기준까지 남은 학점. 취득이나 기준을 모르면 null이다. */
  left: number | null;
  /** 취득 학점을 어디에서 읽었는지. */
  basis: string;
  /** 학교 누적 평균평점과 학교 자료를 불러온 날. */
  gpa: { value: number; checkedAt: string | null } | null;
  /** 수강 중인 학점과 계획한 학점. 이력이나 로드맵을 못 불러왔으면 null이다. */
  studying: number | null;
  planned: number | null;
  /** 과목 자료가 없어 학점을 더하지 못한 계획 수. */
  unknown: number;
  parts: Progress[];
  /** 졸업 점검 항목 가운데 기준을 채운 수. 하나라도 확인이 필요하면 null이다. */
  met: { count: number; total: number } | null;
  missing: { code: string; title: string }[];
  terms: PlanTerm[];
  /** 학교 자료를 불러온 뒤 이력을 고쳐 학교 값을 쓰지 않는 상태. */
  stale: boolean;
  /** 일부를 못 불러왔거나 졸업 점검이 지금 이력과 맞지 않아 다시 불러와야 하는 상태. */
  partial: boolean;
};

const known = (area: GraduationArea | undefined) => area !== undefined && area.confirmed !== null && area.minimum !== null && area.remaining !== null;

export function summarize({ school, graduation, roadmap, history, missed }: PlanRecords, catalog: Catalog | null): PlanSummary {
  // 졸업 점검이 지금 이력으로 계산한 것일 때만 쓴다.
  const aligned = graduation && history && graduation.basis.historyVersion === history.version;
  const areas = aligned ? graduation.areas : [];
  const area = (id: string) => areas.find((found) => found.areaId === id);
  const total = area("total");
  const current = school?.status === "ready" ? school : null;
  const grades = current?.grades ? totalsOf(current.grades) : null;
  const latest = current?.grades?.combined?.term;
  const completed = history?.courses.filter((course) => course.status === "completed") ?? [];
  const entered = completed.length ? [...new Map(completed.map((course) => [course.courseCode.toUpperCase(), course.credits])).values()].reduce((a, b) => a + b, 0) : null;
  const [earned, basis] = grades
    ? [grades.earnedCredits, latest ? `학교 누적성적에 ${latest}를 더한 값` : "학교 누적성적 기준"]
    : known(total)
      ? [total!.confirmed, "인정이 확인된 학점"]
      : entered !== null
        ? [entered, "입력한 이력 합계 · 졸업 인정은 따로 확인"]
        : [null, history ? "내 이력에 이수 과목이 아직 없습니다." : "이수 기록을 확인하지 못했습니다."];

  const courses = new Map(catalog?.courses.map((course) => [course.courseId, course]));
  const lost = new Set(graduation?.basis.missedItemIds); // 수강신청을 하지 못한 과목의 학점은 졸업 점검처럼 세지 않는다.
  const items = roadmap?.items.filter((item) => item.status === "planned" && !lost.has(item.itemId)) ?? [];
  const terms = [...new Set([...items, ...(roadmap?.activities ?? [])].map(({ term }) => term))].filter((term) => !isAfter(term)).sort().map((term) => {
    const mine = items.filter((item) => item.term === term);
    return {
      term,
      credits: mine.reduce((sum, item) => sum + (courses.get(item.courseId)?.credits ?? 0), 0),
      names: [...mine.map((item) => courses.get(item.courseId)?.title ?? item.courseId), ...(roadmap?.activities ?? []).filter((activity) => activity.term === term).map(({ title }) => title)],
    };
  });
  const points = area("points");
  const required = grades?.requiredCredits ?? (known(total) ? total!.minimum : null);
  const part = (label: string, found: GraduationArea | undefined): Progress =>
    ({ label, unit: "학점", value: known(found) ? found!.confirmed : null, minimum: known(found) ? found!.minimum : null });
  return {
    earned,
    required,
    left: earned === null || required === null ? null : Math.max(0, required - earned),
    basis,
    gpa: grades && { value: grades.gpa, checkedAt: current!.checkedAt?.slice(0, 10) ?? null },
    studying: history && history.courses.filter((course) => course.status === "registered").reduce((sum, course) => sum + course.credits, 0),
    planned: missed.includes("roadmap") ? null : terms.reduce((sum, term) => sum + term.credits, 0),
    unknown: items.filter((item) => !courses.has(item.courseId)).length,
    parts: [
      part("제1트랙", area("major1")),
      part("제2트랙", area("major2")),
      part("교양", area("liberal")),
      // 누적 포인트가 아니라 학교가 졸업 기준으로 인정한 포인트만 쓴다.
      { label: "비교과", unit: "점", value: current?.points?.recognizedPoints ?? (known(points) ? points!.confirmed : null), minimum: grades?.requiredPoints ?? (known(points) ? points!.minimum : null) },
    ],
    met: areas.length > 0 && areas.every(({ status }) => status !== "needs_review") ? { count: areas.filter(({ status }) => status === "met").length, total: areas.length } : null,
    missing: (aligned ? graduation.missingRequirements : []).map(({ courseCode, courseTitle }) => ({ code: courseCode, title: courseTitle ?? courseCode })),
    terms,
    stale: school?.status === "stale",
    partial: missed.length > 0 || !aligned,
  };
}
