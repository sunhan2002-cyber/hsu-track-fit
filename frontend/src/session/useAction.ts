import { useRef, useState } from "react";
import { isAbortError, isApiError, STUDENT_CHANGED } from "../api/client";
import { useSession } from "./SessionProvider";

/**
 * 단추 하나로 서버에 보내는 일. 두 번 눌러도 한 번만 보내고, 그사이 학생이 바뀌었으면 늦은 답을 버린다.
 * 다른 학생의 자료라 거부됐으면 서버의 현재 학생으로 다시 맞춘다.
 */
export function useAction() {
  const { epoch, isCurrentEpoch, verifyWithServer } = useSession();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false); // 화면이 다시 그려지기 전에 두 번 눌린 것도 막는다
  const run = async <T>(send: () => Promise<T>, done: (value: T) => void) => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      const value = await send();
      if (isCurrentEpoch(epoch)) done(value);
    } catch (e) {
      if (isAbortError(e) || !isCurrentEpoch(epoch)) return;
      setError(e);
      if (isApiError(e, STUDENT_CHANGED) || (isApiError(e) && e.status === 404)) verifyWithServer();
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };
  return { working, error, run, clear: () => setError(null) };
}
