import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { Icon } from "../components/Icon";
import { areas, conditions, isReady, MAX_GOALS, type Area, type Goal, type Question } from "./advice";

const EMPTY: Question = { text: "", goals: [], focus: "any" };

/** 질문을 적는 칸. 적기 어려우면 조건을 골라도 된다. 둥근 단추는 AI에게, '바로 찾기'는 AI 없이 묻는다. */
export function AskBox({ placeholder, busy, onAsk }: { placeholder: string; busy: boolean; onAsk(question: Question, ai: boolean): void }) {
  const id = useId();
  const [question, setQuestion] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const { text, goals, focus } = question;
  const change = (next: Partial<Question>) => setQuestion((current) => ({ ...current, ...next }));
  const chosen = goals.length + (focus === "any" ? 0 : 1);
  const ready = isReady(question) && !busy;
  const send = (ai: boolean) => {
    if (!ready) return;
    onAsk(question, ai);
    setQuestion(EMPTY);
    setOpen(false);
  };
  const onEnter = (event: KeyboardEvent) => {
    // 한글을 조합하는 중의 Enter는 글자를 정하는 키라서 보내지 않는다.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send(true);
  };
  return (
    <form
      className="ask-box"
      aria-label="물어보기"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        send(true);
      }}
    >
      <label htmlFor={id} className="sr-only">
        원하는 것 적기
      </label>
      <textarea id={id} rows={2} maxLength={300} value={text} placeholder={placeholder} onChange={(event) => change({ text: event.target.value })} onKeyDown={onEnter} />
      {open && (
        <div className="ask-more" id={`${id}-more`}>
          <fieldset>
            <legend>어떤 과목이면 좋을까요? (최대 {MAX_GOALS}개)</legend>
            <div className="choice-chips">
              {(Object.keys(conditions) as Goal[]).map((goal) => (
                <label key={goal}>
                  <input
                    type="checkbox"
                    checked={goals.includes(goal)}
                    disabled={!goals.includes(goal) && goals.length >= MAX_GOALS}
                    onChange={() => change({ goals: goals.includes(goal) ? goals.filter((other) => other !== goal) : [...goals, goal] })}
                  />
                  <span>{conditions[goal]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>찾을 범위</legend>
            <div className="choice-chips">
              {(Object.keys(areas) as Area[]).map((area) => (
                <label key={area}>
                  <input type="radio" name={`${id}-area`} checked={focus === area} onChange={() => change({ focus: area })} />
                  <span>{areas[area]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      )}
      <div className="ask-send">
        <button type="button" className="bare" aria-expanded={open} aria-controls={`${id}-more`} onClick={() => setOpen(!open)}>
          조건 고르기{chosen > 0 && ` · ${chosen}개`}
        </button>
        <button type="button" disabled={!ready} onClick={() => send(false)}>
          AI 없이 바로 찾기
        </button>
        <button type="submit" className="send" disabled={!ready} aria-label={busy ? "답을 기다리는 중" : "AI에게 물어보기"}>
          <Icon name="up" size={22} />
        </button>
      </div>
    </form>
  );
}
