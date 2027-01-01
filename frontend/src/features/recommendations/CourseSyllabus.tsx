import { useCallback, useState } from "react";
import { studentChanged, type ApiClient } from "../../api/client";
import { useResource } from "../quests/useResource";
import { evidenceUrl } from "./model";

type Section = { section: string; objective: string | null; syllabusUrl: string | null; sourceStatus: string };

export function CourseSyllabus({ client, studentId, courseId, term }: {
  client: ApiClient; studentId: string; courseId: string; term: string;
}) {
  const [open, setOpen] = useState(false);
  return <div className="syllabus"><button type="button" className="small" aria-expanded={open} onClick={() => setOpen(!open)}>강의계획서 수업목표 {open ? "닫기" : "보기"}</button>
    {open && <Sections key={`${studentId}:${courseId}:${term}`} client={client} studentId={studentId} courseId={courseId} term={term} />}
  </div>;
}

function Sections({ client, studentId, courseId, term }: { client: ApiClient; studentId: string; courseId: string; term: string }) {
  const load = useCallback(async (signal: AbortSignal) => {
    const rows = await client.request<Section[]>(`/offerings?term=${encodeURIComponent(term)}&courseId=${encodeURIComponent(courseId)}`, { signal });
    const session = await client.request<{ student: { studentId: string } }>("/demo/sessions/current", { signal });
    if (session.student?.studentId !== studentId) throw studentChanged();
    if (!Array.isArray(rows)) throw new Error("분반 응답 형식 오류");
    return rows;
  }, [client, studentId, courseId, term]);
  const { state, retry } = useResource(load);
  if (!state) return <p role="status">수업목표를 불러오고 있습니다…</p>;
  if (!state.value) return <div><p role="alert">수업목표를 불러오지 못했습니다. 학생과 연결 상태를 확인하세요.</p><button onClick={retry}>수업목표 다시 조회</button></div>;
  return <div aria-label="분반별 수업목표">{!state.value.length && <p>이 학기의 강의계획서 자료가 없습니다.</p>}
    {state.value.map((row) => {
      const url = row.syllabusUrl && evidenceUrl({ kind: "official", label: "", checkedOn: "", url: row.syllabusUrl });
      return <article key={row.section}><h5>{term} · {row.section}분반</h5>
        <p>{row.objective || "수업목표 근거 부족"}</p>
        <p>{row.sourceStatus === "synthetic" ? "합성 시연 자료" : "학교 원문 참고 · 적용 조건 별도 확인"}</p>
        {url && <a href={url} target="_blank" rel="noreferrer">강의계획서 원문 열기 (새 탭)</a>}
      </article>;
    })}
  </div>;
}
