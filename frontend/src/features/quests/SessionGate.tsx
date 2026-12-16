import { useState, type ReactNode } from "react";
import { demoSession } from "./api";
import { RequestError, type Student } from "./contracts";
import { Failure, Notice } from "./QuizUi";
import { useAction } from "./useAction";
import { useResource } from "./useResource";

export function SessionGate({ children }: { children: (studentId: string) => ReactNode }) {
  const current = useResource(demoSession.current);
  const [student, setStudent] = useState<Student>();
  const sessionStudent = student ?? current.state?.value?.student;
  if (sessionStudent) return <div key={sessionStudent.studentId}>{children(sessionStudent.studentId)}</div>;
  if (!current.state) return <Notice>학생 세션을 확인하고 있습니다…</Notice>;
  if (current.state.error instanceof RequestError && current.state.error.status === 401) {
    return <StartDemo start={setStudent} />;
  }
  return <Failure error={current.state.error} retry={current.retry} />;
}

function StartDemo({ start }: { start: (student: Student) => void }) {
  const students = useResource(demoSession.students);
  const [selected, setSelected] = useState("");
  const action = useAction();
  if (!students.state) return <Notice>가상 학생을 불러오고 있습니다…</Notice>;
  if (!students.state.value) return <Failure error={students.state.error} retry={students.retry} />;
  return <form className="quiz-card quiz-stack" onSubmit={(event) => {
    event.preventDefault();
    if (selected) void action.run((signal) => demoSession.start(selected, signal), (session) => start(session.student));
  }}>
    <label>가상 학생<select required disabled={action.busy} value={selected} onChange={(event) => setSelected(event.target.value)}>
      <option value="">선택하세요</option>
      {students.state.value.map(({ studentId }) => <option key={studentId} value={studentId}>{studentId}</option>)}
    </select></label>
    <button disabled={!selected || action.busy}>{action.busy ? "시작하는 중…" : "가상 세션 시작"}</button>
    {action.failure && <Failure error={action.failure.error} />}
  </form>;
}
