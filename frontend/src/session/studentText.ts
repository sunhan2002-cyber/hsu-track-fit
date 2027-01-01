import { academicsOf, monthText } from "./academics";
import type { Student } from "./sessionApi";

/** 학생 정보를 화면 문구로 바꾼다. 값이 없으면 "충족"이나 기본값으로 꾸미지 않고 없다고 적는다. */
export const studentText = {
  goal: (student: Student) => student.goal ?? "미정 (목표 직무 없이 시작)",
  cohort: (student: Student) => (student.cohortYear === null ? "미확인" : `${student.cohortYear}학번`),
  year: (student: Student) => (typeof student.year === "number" ? `${student.year}학년` : "미확인"),
  term: (student: Student) => student.term ?? "미확인",
  college: (student: Student) => student.collegeId ?? "미확인",
  tracks: (student: Student) =>
    Array.isArray(student.trackNames) && student.trackNames.length ? student.trackNames.join(", ") : student.trackIds === null ? "미확인" : student.trackIds.length === 0 ? "아직 선택하지 않음" : student.trackIds.join(", "),
  admission: (student: Student) => ({ freshman: "신입학", transfer: "편입학", none: "미확인" })[academicsOf(student).admissionType ?? "none"],
  exception: (student: Student) => ({ standard: "없음", approved_substitution: "승인받음", none: "미확인" })[academicsOf(student).exceptionStatus ?? "none"],
  graduation: (student: Student) => {
    const month = academicsOf(student).graduationMonth;
    return month === null ? "미확인" : monthText(month);
  },
  kind: (student: Student) => (!student.isSynthetic ? "직접 입력 학적 · 한성대 교과 참고" : student.catalogMode === "school_reference" ? "가상 학생 · 한성대 실제 교과 참고" : student.isSynthetic ? "가상(합성) 학생" : "가상 표시 없음 — 확인 필요"),
  /** 선택 목록 한 줄 요약. */
  summary: (student: Student) =>
    [student.studentId, ...(student.catalogMode === "school_reference" ? ["한성대 실제 교과 시연"] : []), studentText.cohort(student), studentText.term(student), `목표 ${studentText.goal(student)}`].join(" · "),
};
