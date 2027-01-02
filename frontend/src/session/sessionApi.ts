import { ApiError, type ApiClient } from "../api/client";
import type { AcademicProfile } from "./academics";

/**
 * 가상 학생 학적 프로필(CONTRACT Student). `studentId`는 학적 프로필이고 세션 소유자(ownerId)가 아니다.
 * ownerId는 서버가 HttpOnly 쿠키로만 관리하며 응답에 없다(재겸 계약 week1-v1).
 */
export type Student = {
  studentId: string;
  cohortYear: number | null;
  term?: string | null;
  collegeId: string | null;
  trackIds: string[] | null;
  /** 목표 직무. 미정이면 null이며, null이어도 시작할 수 있다. */
  goal: string | null;
  isSynthetic: boolean;
  /** 기록까지 들어 있는 시연용 학생. id는 목록에서 고른 학생이고, 고르기 전에는 없다. */
  demo?: { title: string; story: string; id?: string };
  /** 서버가 더 보낼 수 있는 필드(year 등). 화면은 알려진 필드만 쓴다. */
  [extra: string]: unknown;
};

/**
 * 세션 응답에서 화면이 쓰는 값(GH-R3-01).
 * - `scopeId`: 서버가 발급하는 **비밀이 아닌** 세션 범위 표식(제안, 재겸 JG-R3-03과 합의 대기).
 *   새 세션(새 소유자)이 만들어지면 바뀌고, 같은 세션 안의 학생 전환에서는 그대로다.
 *   인증에 쓰지 않으며, 화면이 "같은 범위로 돌아왔는지"를 판단하는 데만 쓴다. 쿠키·ownerId·토큰 해시가 아니다.
 *   지금 서버(PR #3 `0d74bcb`)는 보내지 않으므로 없으면 `null`이고, 그때 화면은 같은 범위인지 모른다고 본다.
 * - `operator`: 운영 화면을 볼 수 있는지. real은 운영자로 정한 계정, sample은 가상 학생의 기록으로 보여 주는 시연이고, 다른 학생은 null이다.
 */
export type SessionInfo = { student: Student; scopeId: string | null; operator: "real" | "sample" | null };

type SessionBody = { student: Student; scopeId?: unknown; operator?: unknown };

function isStudent(value: unknown): value is Student {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.studentId === "string" && typeof record.isSynthetic === "boolean";
}

function invalid(): ApiError {
  return new ApiError("invalid_response", null, "INVALID_RESPONSE", "서버의 세션 응답 형식이 계약과 다릅니다.", null);
}

function session(body: SessionBody): SessionInfo {
  if (!isStudent(body?.student)) throw invalid();
  const scopeId = body.scopeId ?? null;
  const operator = body.operator ?? null;
  if (scopeId !== null && (typeof scopeId !== "string" || scopeId.length === 0)) throw invalid();
  if (operator !== null && operator !== "real" && operator !== "sample") throw invalid();
  return { student: body.student, scopeId, operator };
}

/** 재겸 서버 세션 API(`/api/demo/*`, `/api/students/me`). 경로·의미는 docs/contracts/week1-v1 기준. */
export function createSessionApi(client: ApiClient) {
  return {
    /** 고를 수 있는 가상 학생 목록. 세션 없이 호출할 수 있다. */
    async students(signal?: AbortSignal): Promise<Student[]> {
      const list = await client.request<unknown>("/demo/students", { signal });
      if (!Array.isArray(list) || !list.every(isStudent)) throw invalid();
      return list;
    },
    /** 쿠키의 현재 세션. 세션이 없거나 만료되면 401 SESSION_REQUIRED. */
    async current(signal?: AbortSignal): Promise<SessionInfo> {
      return session(await client.request<SessionBody>("/demo/sessions/current", { signal }));
    },
    /** 새 세션 시작. **항상 새 소유자**가 만들어져 이전 세션 자료는 볼 수 없게 된다. 세션이 없을 때(401)만 부른다. */
    async start(studentId: string, signal?: AbortSignal): Promise<SessionInfo> {
      return session(await client.request<SessionBody>("/demo/sessions", { method: "POST", body: { studentId }, signal }));
    },
    /** 같은 세션(소유자) 안에서 학생만 바꾼다. 학생별 자료는 따로 보관되고 돌아오면 그대로 있다. */
    async switchTo(studentId: string, signal?: AbortSignal): Promise<SessionInfo> {
      return session(
        await client.request<SessionBody>("/demo/sessions/current", { method: "PUT", body: { studentId }, signal }),
      );
    },
    /** 현재 세션 학생의 학적 프로필. */
    async me(signal?: AbortSignal): Promise<Student> {
      const value = await client.request<unknown>("/students/me", { signal });
      if (!isStudent(value)) throw invalid();
      return value;
    },
    /** 졸업 점검에 쓸 학적 값을 바꾼다. 가입한 계정만 된다(가상 학생은 403 ACCOUNT_ONLY). */
    async updateAcademics(studentId: string, profile: AcademicProfile): Promise<Student> {
      const value = await client.request<unknown>("/students/me", { method: "PATCH", body: { studentId, ...profile } });
      if (!isStudent(value)) throw invalid();
      return value;
    },
    /** 앱에서 쓰는 두 트랙을 바꾼다. 학교의 트랙선택·변경 신청이 아니다. 가입한 계정만 된다. */
    async changeTracks(studentId: string, primaryTrackCode: string, secondaryTrackCode: string): Promise<Student> {
      const value = await client.request<unknown>("/students/me/tracks", { method: "PUT", body: { studentId, primaryTrackCode, secondaryTrackCode } });
      if (!isStudent(value)) throw invalid();
      return value;
    },
  };
}

export type SessionApi = ReturnType<typeof createSessionApi>;
