import { useId, type ReactNode } from "react";
import { messageOf, type Attempt, type PlayQuest, type Selection } from "./contracts";

export function Notice({ children }: { children: ReactNode }) {
  return <p className="quiz-notice" role="status">{children}</p>;
}

export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div className="quiz-error" role="alert">
    <p>{messageOf(error)}</p>
    {retry && <button type="button" onClick={retry}>다시 불러오기</button>}
  </div>;
}

export function QuestionCard({ quest, selected, onSelect, disabled }: {
  quest: Pick<PlayQuest, "questId" | "version" | "prompt" | "options">;
  selected: string;
  onSelect: (event: Selection) => void;
  disabled?: boolean;
}) {
  const group = useId();
  return <fieldset className="quiz-options" disabled={disabled}>
    <legend>{quest.prompt}</legend>
    {quest.options.map((option) => <label className="quiz-option" key={option.optionId}>
      <input type="radio" name={group} value={option.optionId} checked={selected === option.optionId}
        onChange={(event) => onSelect({
          questId: quest.questId,
          version: quest.version,
          optionId: option.optionId,
          inputMode: event.nativeEvent instanceof MouseEvent && event.nativeEvent.detail > 0 ? "click" : "keyboard",
        })} />
      <span>{option.text}</span>
    </label>)}
  </fieldset>;
}

export function Feedback({ attempt, onSource }: { attempt: Attempt; onSource: (page: number) => void }) {
  return <div className="quiz-stack">
    <p className="quiz-verdict" role="status">{attempt.isCorrect ? "정답입니다." : "오답입니다."}</p>
    <p>내 답 · {attempt.options.find((option) => option.optionId === attempt.selectedOptionId)?.text}</p>
    <p>정답 · {attempt.options.find((option) => option.optionId === attempt.correctOptionId)?.text}</p>
    <p>{attempt.feedback}</p>
    {attempt.sources.map((source, index) => <blockquote key={index}>
      <p>{source.quote}</p>
      <button type="button" onClick={() => onSource(source.pageNumber)}>{source.pageNumber}쪽 본문 보기</button>
    </blockquote>)}
  </div>;
}

export function History({ attempts, open }: { attempts: Attempt[]; open: (attempt: Attempt) => ReactNode }) {
  if (!attempts.length) return <Notice>저장된 풀이 기록이 없습니다.</Notice>;
  return <ul className="quiz-list">
    {attempts.map((attempt) => <li key={attempt.attemptId}>
      {open(attempt)}
      <p>{attempt.isCorrect ? "정답" : "오답"} · {attempt.attemptNumber}번째 시도 · 버전 {attempt.questVersion}</p>
    </li>)}
  </ul>;
}
