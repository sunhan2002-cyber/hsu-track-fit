import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { isAbortError } from "../api/client";
import { ErrorNotice } from "../components/ErrorNotice";
import type { Student } from "./sessionApi";
import { useSession } from "./SessionProvider";
import { studentText } from "./studentText";

type ListState = { status: "loading" } | { status: "ready"; students: Student[] } | { status: "error"; error: unknown };

/** 가상 학생 목록(세션 없이도 조회 가능). */
function useStudentList() {
  const { sessionApi } = useSession();
  const [revision, setRevision] = useState(0);
  const [list, setList] = useState<{ revision: number; state: ListState }>();
  useEffect(() => {
    const controller = new AbortController();
    sessionApi.students(controller.signal).then(
      (students) => {
        if (!controller.signal.aborted) setList({ revision, state: { status: "ready", students } });
      },
      (error: unknown) => {
        if (!controller.signal.aborted && !isAbortError(error)) setList({ revision, state: { status: "error", error } });
      },
    );
    return () => controller.abort();
  }, [sessionApi, revision]);
  const state: ListState = list?.revision === revision ? list.state : { status: "loading" };
  return { state, retry: () => setRevision((value) => value + 1) };
}

/**
 * mode="start": 세션이 없을 때 새 세션 시작(POST). mode="switch": 같은 세션에서 학생 전환(PUT).
 * 진행 중에는 버튼과 선택을 잠가 중복 요청을 막는다.
 */
export function StudentPicker({ mode }: { mode: "start" | "switch" }) {
  const session = useSession();
  const { state: list, retry } = useStudentList();
  const [params] = useSearchParams();
  const [selected, setSelected] = useState(params.get("student") ?? "");
  const currentId = session.state.status === "active" ? session.state.student.studentId : null;
  const busy = session.pending !== null;
  const legend = mode === "start" ? "가상 학생 선택" : "다른 가상 학생으로 전환";
  const submitLabel =
    mode === "start"
      ? session.pending === "start"
        ? "시작하는 중…"
        : "이 학생으로 시작"
      : session.pending === "switch"
        ? "전환하는 중…"
        : "이 학생으로 전환";

  if (list.status === "loading") return <p role="status">가상 학생 목록을 불러오는 중…</p>;
  if (list.status === "error") {
    return <ErrorNotice title="가상 학생 목록을 불러오지 못했습니다" error={list.error} onRetry={retry} />;
  }
  if (list.students.length === 0) return <p role="alert">고를 수 있는 가상 학생이 없습니다. 서버 seed를 확인하세요.</p>;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!selected || busy) return;
    void (mode === "start" ? session.start(selected) : session.switchTo(selected));
  };

  return (
    <form className="student-picker" onSubmit={onSubmit} aria-busy={busy}>
      <fieldset disabled={busy}>
        <legend>{legend}</legend>
        {mode === "start" && <p className="hint">목표 직무가 없어도 시작할 수 있습니다. 모든 학생은 가상(합성) 자료입니다.</p>}
        <ul className="student-options">
          {list.students.map((student) => {
            const isCurrent = student.studentId === currentId;
            return (
              <li key={student.studentId}>
                <label>
                  <input
                    type="radio"
                    name={`student-${mode}`}
                    value={student.studentId}
                    checked={selected === student.studentId}
                    disabled={isCurrent}
                    onChange={() => setSelected(student.studentId)}
                  />
                  {studentText.summary(student)}
                  {isCurrent && " (현재 학생)"}
                </label>
              </li>
            );
          })}
        </ul>
        <button type="submit" disabled={!selected || selected === currentId}>
          {submitLabel}
        </button>
      </fieldset>
      {session.actionError !== null && (
        <ErrorNotice
          title={mode === "start" ? "세션을 시작하지 못했습니다" : "학생을 전환하지 못했습니다"}
          error={session.actionError}
        />
      )}
    </form>
  );
}
