import { useEffect, useEffectEvent, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Icon } from "../components/Icon";

/** 손잡이를 잡은 자리. */
export type GrabPoint = { pointerId: number; x: number; y: number };

/** 잡아 끌고 있는 과목이나 활동. */
export type Grabbed = GrabPoint & {
  name: string;
  /** 이 학기에 놓았을 때. */
  onDrop(term: string): void;
  /** 끌지 않고 누르기만 했을 때. */
  onPress?(): void;
};

/** 잡아 끄는 손잡이. 학기를 옮기는 일은 줄의 단추로도 할 수 있어 화면낭독기에는 읽히지 않는다. */
export function Grip({ locked, onGrab }: { locked: boolean; onGrab(point: GrabPoint): void }) {
  const [held, setHeld] = useState(false);
  const grab = ({ button, pointerId, clientX, clientY, currentTarget }: ReactPointerEvent) => {
    if (locked || button !== 0) return;
    // 끄는 동안 지나가는 단추들이 반응하지 않게 한다.
    currentTarget.setPointerCapture(pointerId);
    setHeld(true);
    onGrab({ pointerId, x: clientX, y: clientY });
  };
  return (
    <span className="grip" aria-hidden="true" data-locked={locked} data-held={held} onPointerDown={grab} onLostPointerCapture={() => setHeld(false)}>
      <Icon name="grip" />
    </span>
  );
}

/** 이만큼 움직이기 전에는 누르기만 한 것으로 본다. */
const SLACK = 5;

/** 포인터 아래에 있는 학기. 놓을 수 있는 곳에는 학기를 data-drop으로 적어 둔다. */
const termAt = ({ clientX, clientY }: PointerEvent) =>
  document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? null;

/**
 * 끄는 동안만 그린다. 포인터를 따라다니는 이름과, 카드가 없거나 화면 밖에 있는 학기에도 놓을 수 있게 아래에 붙인 학기 줄이 있다.
 * 마우스와 손가락에서 같다. Esc를 누르거나 학기가 아닌 곳에 놓으면 아무것도 바뀌지 않는다.
 */
export function DragLayer({ grabbed, terms, target, onTarget, onEnd }: {
  grabbed: Grabbed;
  terms: readonly { term: string; amount: string }[];
  /** 지금 포인터 아래에 있는 학기. */
  target: string | null;
  onTarget(term: string | null): void;
  onEnd(): void;
}) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const move = useEffectEvent((event: PointerEvent) => {
    if (event.pointerId !== grabbed.pointerId) return;
    // 창 밖에서 손을 뗐으면 놓았다는 신호 없이 돌아온다.
    if (event.buttons === 0) return onEnd();
    const { clientX: x, clientY: y } = event;
    if (at === null && Math.hypot(x - grabbed.x, y - grabbed.y) < SLACK) return;
    setAt({ x, y });
    onTarget(termAt(event));
  });
  const release = useEffectEvent((event: PointerEvent) => {
    if (event.pointerId !== grabbed.pointerId) return;
    onEnd();
    if (at === null) return grabbed.onPress?.();
    const term = termAt(event);
    if (term !== null) grabbed.onDrop(term);
  });
  const cancel = useEffectEvent((event: PointerEvent) => {
    if (event.pointerId === grabbed.pointerId) onEnd();
  });
  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape") onEnd();
  });
  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    window.addEventListener("pointermove", move, { signal });
    window.addEventListener("pointerup", release, { signal });
    window.addEventListener("pointercancel", cancel, { signal });
    window.addEventListener("keydown", escape, { signal });
    return () => stop.abort();
  }, []);

  if (at === null) return null;
  return (
    <>
      <div className="drop-terms" aria-hidden="true" data-testid="drop-terms">
        <p>놓을 학기</p>
        <ul>
          {terms.map(({ term, amount }) => (
            <li key={term} data-drop={term} data-target={target === term}>
              <b>{term}</b>
              <small>{amount}</small>
            </li>
          ))}
        </ul>
      </div>
      <p className="drag-name" aria-hidden="true" style={{ translate: `clamp(96px, ${at.x}px, 100vw - 96px) ${at.y}px` }}>
        <span>{grabbed.name}</span>
      </p>
    </>
  );
}
