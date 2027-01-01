import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { type QuestApi, type ReviewFields, type ReviewQuest } from "./contracts";
import { Failure, Notice } from "./QuizUi";
import { useAction } from "./useAction";

function fieldsOf({ objective, prompt, options, correctOptionId, explanation, sources }: ReviewFields): ReviewFields {
  return { objective, prompt, options, correctOptionId, explanation, sources };
}

export function ReviewEditor({ quest, api, changed, refresh }: {
  quest: ReviewQuest; api: QuestApi; changed: (quest: ReviewQuest) => void; refresh: () => void;
}) {
  const [fields, setFields] = useState(() => fieldsOf(quest));
  const [status, setStatus] = useState("");
  const action = useAction();
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = JSON.stringify(fields) !== JSON.stringify(fieldsOf(quest));
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state === "blocked") dialog.current?.showModal();
  }, [blocker.state]);
  useEffect(() => {
    if (!dirty) return;
    const confirmUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", confirmUnload);
    return () => window.removeEventListener("beforeunload", confirmUnload);
  }, [dirty]);

  function update<K extends keyof ReviewFields>(key: K, value: ReviewFields[K]) {
    setStatus("");
    setFields((previous) => ({ ...previous, [key]: value }));
  }

  function apply(saved: ReviewQuest, message: string) {
    setFields(fieldsOf(saved));
    changed(saved);
    setStatus(message);
  }

  return <form className="quiz-card quiz-stack" onSubmit={(event) => {
    event.preventDefault();
    if (dirty) void action.run((signal) => api.save(quest.questId, quest.version, fields, signal),
      (saved) => apply(saved, "변경을 저장했습니다."));
  }}>
    <h2>문항 편집</h2>
    <p>{quest.status === "approved" ? "승인됨" : "검수 대기"} · 버전 {quest.version}</p>
    {quest.status === "approved" && <p>수정한 문항은 새 버전으로 저장되며 다시 승인해야 합니다.</p>}
    <fieldset className="quiz-stack" disabled={action.busy}>
      <legend>문항 내용</legend>
      <label>학습 목표<input required maxLength={2000} value={fields.objective}
        onChange={(event) => update("objective", event.target.value)} /></label>
      <label>문제<textarea required maxLength={2000} value={fields.prompt}
        onChange={(event) => update("prompt", event.target.value)} /></label>
      {fields.options.map((option, index) => <label key={option.optionId}>선지 {index + 1}
        <input required maxLength={2000} value={option.text} onChange={(event) =>
          update("options", fields.options.map((item) => item.optionId === option.optionId
            ? { ...item, text: event.target.value } : item))} />
      </label>)}
      <label>정답<select required value={fields.correctOptionId} onChange={(event) => update("correctOptionId", event.target.value)}>
        <option value="">선택하세요</option>
        {fields.options.map((option, index) => <option key={option.optionId} value={option.optionId}>
          {index + 1}. {option.text}
        </option>)}
      </select></label>
      <label>해설<textarea required maxLength={2000} value={fields.explanation}
        onChange={(event) => update("explanation", event.target.value)} /></label>
      {fields.sources.map((source, index) => <fieldset className="quiz-stack" key={index}>
        <legend>근거 {index + 1}</legend>
        <label>페이지<input required type="number" min={1} step={1} value={source.pageNumber || ""}
          onChange={(event) => update("sources", fields.sources.map((item, position) => position === index
            ? { ...item, pageNumber: Number(event.target.value) } : item))} /></label>
        <label>원문 인용<textarea required maxLength={2000} value={source.quote}
          onChange={(event) => update("sources", fields.sources.map((item, position) => position === index
            ? { ...item, quote: event.target.value } : item))} /></label>
        <button type="button" onClick={() => update("sources", fields.sources.filter((_, position) => position !== index))}>근거 삭제</button>
      </fieldset>)}
      <button type="button" disabled={fields.sources.length >= 10}
        onClick={() => update("sources", [...fields.sources, { pageNumber: 1, quote: "" }])}>근거 추가</button>
    </fieldset>
    {quest.validationErrors.length > 0 && <div className="quiz-error" role="alert">
      <p>저장된 문항의 선지와 원문 근거를 확인해 주세요.</p>
      <ul>{quest.validationErrors.map((error, index) => <li key={index}>{error}</li>)}</ul>
    </div>}
    {action.failure && <Failure error={action.failure.error} />}
    {action.busy && <Notice>서버에 저장하고 있습니다…</Notice>}
    {status && <Notice>{status}</Notice>}
    <div className="quiz-actions">
      <button type="submit" className={dirty ? "primary" : undefined} disabled={!dirty || action.busy}>수정 저장</button>
      {action.failure && <button type="button" disabled={action.busy} onClick={() => {
        if (!dirty || window.confirm("저장하지 않은 변경을 버리고 서버 문항을 다시 불러올까요?")) refresh();
      }}>서버 문항 다시 불러오기</button>}
      {quest.status === "draft" && <button type="button" className={dirty ? undefined : "primary"} disabled={dirty || action.busy || !!quest.validationErrors.length}
        onClick={() => void action.run((signal) => api.approve(quest.questId, quest.version, signal),
          (saved) => apply(saved, "문항을 승인했습니다. 풀이에서 확인할 수 있습니다."))}>문항 승인</button>}
    </div>
    <dialog ref={dialog} aria-labelledby="quiz-discard-title" onCancel={(event) => {
      event.preventDefault();
      dialog.current?.close();
      blocker.reset?.();
    }}>
      <h2 id="quiz-discard-title">저장하지 않은 변경이 있습니다</h2>
      <div className="quiz-actions">
        <button type="button" className="primary" onClick={() => { dialog.current?.close(); blocker.reset?.(); }}>계속 편집</button>
        <button type="button" onClick={() => { dialog.current?.close(); blocker.proceed?.(); }}>변경을 버리고 이동</button>
      </div>
    </dialog>
  </form>;
}
