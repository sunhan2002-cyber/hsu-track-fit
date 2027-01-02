import type { Student } from "./sessionApi";

/** 졸업 규칙을 고르는 값(서버 schemas.AcademicProfile). 학생이 직접 고르며 null은 아직 모른다는 뜻이다. */
export type AcademicProfile = {
  cohortYear: number | null;
  admissionType: "freshman" | "transfer" | null;
  exceptionStatus: "standard" | "approved_substitution" | null;
  /** YYYYMM. 2월이나 8월이다. */
  graduationMonth: number | null;
  /** 과목코드별로 어느 트랙에서 셀지. 제1트랙 1, 제2트랙 2, 내 트랙 과목이 아님 0. */
  courseTracks: Record<string, TrackSlot>;
};
export type TrackSlot = 0 | 1 | 2;

export const academicsOf = ({ cohortYear, admissionType, exceptionStatus, graduationMonth, courseTracks }: Student): AcademicProfile => ({
  cohortYear,
  admissionType: admissionType === "freshman" || admissionType === "transfer" ? admissionType : null,
  exceptionStatus: exceptionStatus === "standard" || exceptionStatus === "approved_substitution" ? exceptionStatus : null,
  graduationMonth: typeof graduationMonth === "number" ? graduationMonth : null,
  courseTracks: typeof courseTracks === "object" && courseTracks !== null ? (courseTracks as Record<string, TrackSlot>) : {},
});

/** 졸업 점검이 쓰는 학적 값과 트랙. 이 글이 달라지면 점검을 새로 불러온다. */
export const academicsKey = (student: Student) => JSON.stringify([academicsOf(student), student.trackIds]);

/** 학적과 트랙을 바꿀 수 있는지. 시연용 학생은 시연마다 따로 있어 가입한 학생처럼 바꿔 볼 수 있다. */
export const ownsProfile = (student: Student) => !student.isSynthetic || student.demo !== undefined;

/** 졸업 점검에 쓸 값을 직접 고를 수 있는지. 두 트랙을 정한 뒤부터 학점 기준이 있다. */
export const canEditAcademics = (student: Student) => ownsProfile(student) && student.programPath === "regular_dual";

export const monthText = (month: number) => `${Math.floor(month / 100)}년 ${month % 100}월`;
