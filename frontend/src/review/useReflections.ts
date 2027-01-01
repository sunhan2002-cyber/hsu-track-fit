import { useRef, useState } from "react";
import { isApiError, STUDENT_CHANGED } from "../api/client";
import { useSession } from "../session/SessionProvider";
import { courseKey, type CourseId, type Reflection, type Reflections, type ReviewApi } from "./reviewApi";

type Change = { course: CourseId; reflection: Reflection | null };

/**
 * 소감을 고르는 대로 저장한다. 고른 것을 화면에 먼저 적고 한 과목씩 차례로 보내며, 보내는 사이 또 바꾼 과목은 마지막 것을 이어서 보낸다.
 * 저장하지 못하면 고른 것을 그대로 두고 다시 보낼 수 있게 한다.
 */
export function useReflections(api: ReviewApi, loaded: Reflections) {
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
        const next = await api.save(change.course, change.reflection);
        if (!isCurrentEpoch(epoch)) break;
        setSaved(next);
      } catch (e) {
        if (!isCurrentEpoch(epoch)) break;
        if (isApiError(e, STUDENT_CHANGED)) verifyWithServer();
        setError(e);
        if (!isApiError(e, "UNKNOWN_COURSE")) break; // 다시 보내도 안 되는 과목만 버리고 나머지는 이어서 보낸다
      }
      if (queue.current.get(key) === change) queue.current.delete(key);
      setWaiting(new Map(queue.current));
    }
    sending.current = false;
  };

  return {
    version: saved.version,
    courses: saved.courses.map((course) => ({ ...course, reflection: (waiting.get(courseKey(course)) ?? course).reflection })),
    /** 아직 서버에 닿지 않은 과목 수. */
    unsent: waiting.size,
    error,
    change(course: CourseId, reflection: Reflection | null) {
      queue.current.set(courseKey(course), { course, reflection });
      setWaiting(new Map(queue.current));
      void send();
    },
    retry: () => void send(),
  };
}
