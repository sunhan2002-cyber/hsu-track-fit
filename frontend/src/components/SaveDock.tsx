import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePlan } from "../plan/PlanProvider";

/** 아직 저장하지 않은 바뀐 내용 한 줄. */
export type PendingChange = { key: string; title: string; note: string; undo: string; onUndo(): void };

/**
 * 저장할 것과 저장 단추. 오른쪽 '내 계획' 패널(좁은 화면은 아래 막대)에 놓여 어디까지 내려가 있어도 보인다.
 * 저장 결과·충돌·오류도 여기에서 알려 학생이 찾으러 올라가지 않게 한다. 패널이 없는 곳에서는 그 자리에 그린다.
 */
export function SaveDock({ changes = [], locked = false, children }: {
  changes?: readonly PendingChange[];
  /** 저장하는 중이거나 충돌을 고르는 중이라 바꿀 수 없는지. */
  locked?: boolean;
  children: ReactNode;
}) {
  const plan = usePlan();
  const setDocked = plan?.setDocked;
  useEffect(() => {
    setDocked?.(true);
    return () => setDocked?.(false);
  }, [setDocked]);
  const dock = (
    <div className="save-dock" data-testid="save-dock">
      {children}
    </div>
  );
  if (!plan) return dock;
  return (
    <>
      {plan.dock && createPortal(dock, plan.dock)}
      {plan.changes && changes.length > 0 && createPortal(<ChangeList title={`바꾼 내용 ${changes.length}개`} changes={changes} locked={locked} />, plan.changes)}
    </>
  );
}

const SHOWN = 5;

/** 바꾼 내용. 하나씩 되돌릴 수 있다. */
export function ChangeList({ title, changes, locked = false }: { title: string; changes: readonly PendingChange[]; locked?: boolean }) {
  return (
    <section className="change-list" aria-label={title}>
      <h3>{title}</h3>
      <ul>
        {changes.slice(0, SHOWN).map(({ key, title: name, note, undo, onUndo }) => (
          <li key={key}>
            <span>
              <b>{name}</b>
              <small>{note}</small>
            </span>
            <button type="button" className="small" disabled={locked} onClick={onUndo} aria-label={`${name} ${undo}`}>
              {undo}
            </button>
          </li>
        ))}
      </ul>
      {changes.length > SHOWN && <p>이 밖에 {changes.length - SHOWN}개가 더 있습니다.</p>}
    </section>
  );
}
