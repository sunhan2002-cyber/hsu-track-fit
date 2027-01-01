import { useRef, useState } from "react";
import { isApiError, STUDENT_CHANGED } from "../api/client";
import { useSession } from "./SessionProvider";

/**
 * 고르는 대로 저장한다. 고른 것을 화면에 먼저 적고 하나씩 차례로 보내며, 보내는 사이 또 바꾼 것은 마지막 것을 이어서 보낸다.
 * 저장하지 못하면 고른 것을 그대로 두고 다시 보낼 수 있게 한다. 다시 보내도 안 되는 것(refused)만 버리고 나머지는 이어서 보낸다.
 */
export function useSaveQueue<Saved, Change>(loaded: Saved, save: (change: Change) => Promise<Saved>, refused: readonly string[]) {
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const [saved, setSaved] = useState(loaded);
  const queue = useRef(new Map<string, Change>());
  const [waiting, setWaiting] = useState<ReadonlyMap<string, Change>>(queue.current);
  const [error, setError] = useState<unknown>(null);
  const sending = useRef(false);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    while (queue.current.size > 0) {
      const [key, change] = [...queue.current][0]!;
      try {
        const next = await save(change);
        if (!isCurrentEpoch(epoch)) break;
        setSaved(next);
      } catch (e) {
        if (!isCurrentEpoch(epoch)) break;
        if (isApiError(e, STUDENT_CHANGED)) verifyWithServer();
        setError(e);
        if (!refused.some((code) => isApiError(e, code))) break;
      }
      if (queue.current.get(key) === change) queue.current.delete(key);
      setWaiting(new Map(queue.current));
    }
    sending.current = false;
  };

  return {
    /** 서버가 마지막으로 저장한 것. */
    saved,
    /** 아직 서버에 닿지 않은 것. */
    waiting,
    error,
    /** 같은 key로 또 넣으면 마지막 것만 남는다. */
    put(key: string, change: Change) {
      queue.current.set(key, change);
      setWaiting(new Map(queue.current));
      void send();
    },
    retry: () => void send(),
  };
}
