import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { isApiError, STUDENT_CHANGED } from "../api/client";
import { useSession } from "../session/SessionProvider";
import { isReady, type Advice, type Question } from "./advice";
import { addPast, readPast, type PastAsk } from "./past";

/** 질문 하나와 그 답. 답도 오류도 없으면 기다리는 중이다. */
export type Turn = { id: number; question: Question; ai: boolean; advice: Advice | null; error: unknown };
type Ask = {
  turns: readonly Turn[];
  busy: boolean;
  /** fresh면 새 상담을 시작하고, 아니면 지금 상담에 이어 묻는다. 답을 기다리는 동안에는 받지 않는다. */
  ask(question: Question, options: { ai: boolean; fresh?: boolean }): void;
  past: readonly PastAsk[];
  /** 지난 상담을 저장해 둔 답 그대로 다시 연다. */
  open(past: PastAsk): void;
};

const AskContext = createContext<Ask | null>(null);
type State = { owner: string; turns: readonly Turn[]; past: readonly PastAsk[] };

export function AskProvider({ children }: { children: ReactNode }) {
  const { api, state, epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const studentId = state.status === "active" ? state.student.studentId : "";
  const owner = `${studentId}:${epoch}`;
  const [all, setAll] = useState<State>(() => ({ owner, turns: [], past: [] }));
  const mine = all.owner === owner ? all : { owner, turns: [], past: studentId ? readPast(studentId) : [] };
  if (all.owner !== owner) setAll(mine);
  const waiting = useRef<string | null>(null); // 화면이 다시 그려지기 전에 두 번 눌려도 한 번만 묻는다
  const sequence = useRef(0);

  const ask = useCallback<Ask["ask"]>(
    (question, { ai, fresh = false }) => {
      if (waiting.current === owner || !studentId || !isReady(question)) return;
      waiting.current = owner;
      const turn: Turn = { id: ++sequence.current, question: { ...question, text: question.text.trim() }, ai, advice: null, error: null };
      const settle = (change: Partial<Turn>, past?: readonly PastAsk[]) => {
        if (waiting.current === owner) waiting.current = null;
        if (!isCurrentEpoch(epoch)) return;
        setAll((current) =>
          current.owner !== owner ? current : { ...current, turns: current.turns.map((other) => (other.id === turn.id ? { ...other, ...change } : other)), past: past ?? current.past },
        );
      };
      setAll((current) => ({ owner, past: current.owner === owner ? current.past : [], turns: [...(fresh || current.owner !== owner ? [] : current.turns), turn] }));
      const { text, goals, focus } = turn.question;
      api.request<Advice>("/advice", { method: "POST", body: { studentId, text, goals, focus, useAi: ai }, timeoutMs: 75000 }).then(
        (advice) => settle({ advice }, isCurrentEpoch(epoch) ? addPast(studentId, { question: turn.question, advice, at: new Date().toISOString() }) : undefined),
        (error: unknown) => {
          settle({ error });
          if (isApiError(error, STUDENT_CHANGED)) verifyWithServer();
        },
      );
    },
    [api, studentId, owner, epoch, isCurrentEpoch, verifyWithServer],
  );
  const open = useCallback<Ask["open"]>(
    ({ question, advice }) => {
      const turn: Turn = { id: ++sequence.current, question, ai: advice.mode !== "rules", advice, error: null };
      setAll((current) => ({ ...current, turns: [turn] }));
    },
    [],
  );
  const { turns, past } = mine;
  const value = useMemo(() => ({ turns, past, ask, open, busy: turns.some((turn) => turn.advice === null && turn.error === null) }), [turns, past, ask, open]);
  return <AskContext value={value}>{children}</AskContext>;
}

export function useAsk(): Ask {
  const ask = use(AskContext);
  if (!ask) throw new Error("AskProvider 안에서만 쓸 수 있습니다.");
  return ask;
}
