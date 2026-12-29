import { useEffect, useRef, useState } from "react";
import { isAbortError, isApiError, STUDENT_CHANGED } from "../api/client";
import { useSession } from "./SessionProvider";

type Versioned = { studentId: string; version: number };

export type Conflict<T> = {
  /** 서버가 알려 준 현재 version. 모르면 null. */
  currentVersion: number | null;
  /** 다시 불러온 서버 최신본. 불러오는 중이거나 실패했으면 null. */
  latest: T | null;
  error: unknown;
};

function conflictVersion(error: unknown): number | null {
  const details = isApiError(error) ? (error.details as { currentVersion?: unknown } | null) : null;
  return typeof details?.currentVersion === "number" ? details.currentVersion : null;
}

/**
 * 학생이 확인한 변경을 한 번만 저장한다. 로드맵·이력·추천 승인이 함께 쓴다.
 * - 저장 중에 다시 부르면 무시한다(빠른 이중 클릭).
 * - 저장 중에 학생·세션 범위가 바뀌면 늦은 응답을 버린다.
 * - 화면이 모르는 사이 서버의 학생이 바뀌어 거부됐으면(409 STUDENT_CHANGED, 다른 학생의 로드맵이라 404) 서버의 학생으로 다시 맞춘다.
 * - 409 VERSION_CONFLICT면 최신본을 불러와 보여 줄 뿐 자동으로 덮어쓰지 않는다. 충돌을 정리하기 전에는 저장하지 않는다.
 */
export function useGuardedSave<T extends Versioned>(studentId: string, loadLatest: (signal: AbortSignal) => Promise<T>) {
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [conflict, setConflict] = useState<Conflict<T> | null>(null);
  const busy = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const newSignal = () => {
    controller.current = new AbortController();
    return controller.current.signal;
  };

  /** 다른 학생의 자료라 거부된 실패면 서버의 현재 학생으로 다시 맞춘다. */
  const checkStudent = (e: unknown) => {
    if (isApiError(e, STUDENT_CHANGED) || (isApiError(e) && e.status === 404)) verifyWithServer();
  };

  const reloadLatest = async (currentVersion: number | null) => {
    const started = epoch;
    setConflict({ currentVersion, latest: null, error: null });
    try {
      const latest = await loadLatest(newSignal());
      if (isCurrentEpoch(started)) setConflict({ currentVersion: latest.version, latest, error: null });
    } catch (e) {
      if (isAbortError(e) || !isCurrentEpoch(started)) return;
      setConflict({ currentVersion, latest: null, error: e });
      checkStudent(e);
    }
  };

  const save = async (send: (signal: AbortSignal) => Promise<T>, onSaved: (next: T) => void, onFailed: () => void) => {
    if (busy.current || conflict) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    const started = epoch;
    try {
      const next = await send(newSignal());
      if (!isCurrentEpoch(started)) return;
      if (next.studentId !== studentId) verifyWithServer();
      else onSaved(next);
    } catch (e) {
      if (isAbortError(e) || !isCurrentEpoch(started)) return;
      onFailed();
      if (isApiError(e, "VERSION_CONFLICT")) return void reloadLatest(conflictVersion(e));
      setError(e);
      checkStudent(e);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return {
    saving,
    /** 저장 실패(버전 충돌 제외). 편집하면 clearError로 지운다. */
    error,
    /** 응답을 받지 못해 저장됐는지 모르는 실패인지. */
    unsure: isApiError(error) && (error.kind === "network" || error.kind === "timeout"),
    conflict,
    save,
    retryLatest: () => void reloadLatest(conflict?.currentVersion ?? null),
    clearError: () => setError(null),
    clearConflict: () => {
      setConflict(null);
      setError(null);
    },
  };
}
