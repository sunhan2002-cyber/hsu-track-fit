import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation } from "react-router";
import { ErrorNotice } from "../components/ErrorNotice";
import { academicsOf, monthText, type AcademicProfile, type TrackSlot } from "../session/academics";
import { useSession } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { credits, itemStatusLabel } from "./labels";
import type { TrackChoice } from "./roadmapApi";

/** '내 계획'의 링크가 여기로 온다. */
export const ACADEMICS_ID = "my-academics";

const COHORTS = Array.from({ length: 16 }, (_, index) => 2027 - index);
const MONTHS = Array.from({ length: 14 }, (_, index) => (2027 + Math.floor(index / 2)) * 100 + (index % 2 ? 8 : 2));
/** 저장된 값이 후보에 없어도 고른 값으로 보이게 한다. */
const withSaved = (list: number[], saved: number | null) => (saved === null || list.includes(saved) ? list : [...list, saved].sort((a, b) => a - b));
const numberOf = (text: string) => (text === "" ? null : Number(text));

/** 아직 고르지 않은 값의 이름. 비어 있으면 졸업 점검의 학점 기준을 정할 수 없다. */
export function blanksOf(student: Student, choices: readonly TrackChoice[]): string[] {
  const saved = academicsOf(student);
  const open = choices.filter((choice) => choice.slot === null).length;
  return [
    saved.cohortYear === null && "입학 연도",
    saved.admissionType === null && "신입·편입 구분",
    saved.exceptionStatus === null && "졸업요건 예외 여부",
    saved.graduationMonth === null && "졸업 예정",
    open > 0 && `트랙을 정하지 않은 과목 ${open}개`,
  ].filter((name) => name !== false);
}

/**
 * 졸업 점검에 쓸 내 정보. 가입할 때 묻지 않는 값과, 자료만으로는 어느 트랙인지 정해지지 않는 과목을 학생이 고른다.
 * 저장하면 학생 정보가 바뀌고, 그 값을 쓰는 점검은 스스로 새로 불러온다(academicsKey).
 */
export function AcademicsForm({ student, choices }: { student: Student; choices: readonly TrackChoice[] }) {
  const { sessionApi, replaceStudent, epoch, isCurrentEpoch } = useSession();
  const saved = academicsOf(student);
  const [changes, setChanges] = useState<Partial<Omit<AcademicProfile, "courseTracks">>>({});
  const [picked, setPicked] = useState<Record<string, TrackSlot | null>>({});
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const value = { ...saved, ...changes };
  const slotOf = (choice: TrackChoice) => picked[choice.courseCode] ?? (choice.courseCode in picked ? null : (choice.slot ?? choice.suggestedSlot));
  const suggested = choices.some((choice) => choice.slot === null && choice.suggestedSlot !== null);
  const set = (next: typeof changes) => {
    setDone(false);
    setChanges((current) => ({ ...current, ...next }));
  };
  const names = Array.isArray(student.trackNames) ? (student.trackNames as string[]) : [];
  const trackName = (slot: 1 | 2) => `제${slot}트랙${names[slot - 1] ? ` · ${names[slot - 1]}` : ""}`;
  const blanks = blanksOf(student, choices);
  // '내 계획'의 링크로 왔으면 자료를 다 불러온 뒤 이 자리로 옮긴다.
  const { hash, key } = useLocation();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hash !== `#${ACADEMICS_ID}`) return;
    box.current?.scrollIntoView?.({ block: "start" });
    box.current?.focus({ preventScroll: true });
  }, [hash, key]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    const started = epoch;
    const courseTracks = { ...saved.courseTracks };
    for (const choice of choices) {
      const slot = slotOf(choice);
      if (slot === null) delete courseTracks[choice.courseCode];
      else courseTracks[choice.courseCode] = slot;
    }
    try {
      const next = await sessionApi.updateAcademics(student.studentId, { ...value, courseTracks });
      if (!isCurrentEpoch(started)) return;
      setChanges({});
      setPicked({});
      setDone(true);
      replaceStudent(next);
    } catch (e) {
      if (isCurrentEpoch(started)) setError(e);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="academics" id={ACADEMICS_ID} ref={box} tabIndex={-1}>
      <details open={blanks.length > 0}>
        <summary>점검에 쓸 내 정보{blanks.length > 0 && <span className="tag">빈칸 {blanks.length}개</span>}</summary>
        {blanks.length > 0 && <p>아래 값을 알려 주면 교양과 트랙별로 남은 학점을 계산합니다. 아직 비어 있는 값: {blanks.join(", ")}.</p>}
        <form className="check-options" onSubmit={submit} aria-label="점검에 쓸 내 정보">
          <label>
            입학 연도
            <select value={value.cohortYear ?? ""} disabled={saving} onChange={(e) => set({ cohortYear: numberOf(e.target.value) })}>
              <option value="">모름</option>
              {withSaved(COHORTS, saved.cohortYear).map((year) => (
                <option key={year} value={year}>{year}학번</option>
              ))}
            </select>
          </label>
          <label>
            신입·편입 구분
            <select value={value.admissionType ?? ""} disabled={saving} onChange={(e) => set({ admissionType: (e.target.value || null) as AcademicProfile["admissionType"] })}>
              <option value="">모름</option>
              <option value="freshman">신입학</option>
              <option value="transfer">편입학</option>
            </select>
          </label>
          <label>
            졸업요건 예외나 대체 승인
            <select value={value.exceptionStatus ?? ""} disabled={saving} onChange={(e) => set({ exceptionStatus: (e.target.value || null) as AcademicProfile["exceptionStatus"] })}>
              <option value="">모름</option>
              <option value="standard">받은 적 없음</option>
              <option value="approved_substitution">받은 적 있음</option>
            </select>
          </label>
          <label>
            졸업 예정
            <select value={value.graduationMonth ?? ""} disabled={saving} onChange={(e) => set({ graduationMonth: numberOf(e.target.value) })}>
              <option value="">모름</option>
              {withSaved(MONTHS, saved.graduationMonth).map((month) => (
                <option key={month} value={month}>{monthText(month)}</option>
              ))}
            </select>
          </label>
          {choices.length > 0 && (
            <fieldset className="track-choices">
              <legend>어느 트랙에서 들은 과목인가요?</legend>
              <p className="hint">
                두 트랙에 모두 있거나 과목 목록에 없어서 앱이 정하지 못한 전공 과목입니다. 학과 이수표를 보고 골라 주세요.
                {suggested && " 과목코드로 짐작할 수 있는 과목은 미리 골라 두었으며, 저장해야 계산에 씁니다."}
              </p>
              <ul>
                {choices.map((choice) => (
                  <li key={choice.courseCode}>
                    <label>
                      <span>
                        <b>{choice.courseTitle}</b> <small>{[choice.courseCode, credits(choice.credits), itemStatusLabel(choice.status)].join(" · ")}</small>
                      </span>
                      <select
                        value={slotOf(choice) ?? ""}
                        disabled={saving}
                        aria-label={`${choice.courseTitle} 트랙`}
                        onChange={(e) => {
                          setDone(false);
                          setPicked((current) => ({ ...current, [choice.courseCode]: numberOf(e.target.value) as TrackSlot | null }));
                        }}
                      >
                        <option value="">모름</option>
                        <option value={1}>{trackName(1)}</option>
                        <option value={2}>{trackName(2)}</option>
                        <option value={0}>내 트랙 과목이 아님</option>
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          <button type="submit" className="primary" disabled={saving}>{saving ? "저장하는 중…" : "저장하고 다시 점검"}</button>
          <p className="hint">본인이 고른 값이며 학교가 확인한 학적이 아닙니다. 학점 기준은 2017학번부터 2026학번까지의 신입학에 맞춰 두었고, 그 밖의 학번이거나 편입했거나 예외 승인을 받았으면 '확인 필요'로 남습니다.</p>
        </form>
      </details>
      {error !== null && <ErrorNotice title="내 정보를 저장하지 못했습니다" error={error} />}
      {done && <p className="save-notice" role="status">저장했습니다. 고른 값으로 졸업 점검을 다시 계산했습니다.</p>}
    </div>
  );
}
