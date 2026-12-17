import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isAbortError, toPathRequest } from "../../api/client";
import { RequireSession } from "../../session/RequireSession";
import { onSessionChange } from "../../session/scopeEvents";
import { useSession } from "../../session/SessionProvider";
import { createQuestApi } from "./api";
import { type QuestApi } from "./contracts";
import { Failure, Notice } from "./QuizUi";

type Props = { children: (api: QuestApi) => ReactNode };

export function QuestSession({ children }: Props) {
  return <RequireSession>{(student, epoch) =>
    <VerifiedScope key={JSON.stringify([epoch, student.studentId])} epoch={epoch}>{children}</VerifiedScope>
  }</RequireSession>;
}

function VerifiedScope({ children, epoch }: Props & { epoch: number }) {
  const { api, isCurrentEpoch, revalidateScope } = useSession();
  const verified = useRef<AbortController | null>(null);
  const active = useRef<AbortController | null>(null);
  const [scope, setScope] = useState<AbortController>();
  const [failure, setFailure] = useState<{ error: unknown }>();

  const check = useCallback(async () => {
    if (active.current || !isCurrentEpoch(epoch)) return;
    // 동일 학적이라도 쿠키의 소유자는 바뀔 수 있다. 서버 확인 중 기존 자료를 숨긴다.
    verified.current?.abort();
    verified.current = null;
    setScope(undefined);
    setFailure(undefined);
    const controller = new AbortController();
    active.current = controller;
    try {
      await revalidateScope(epoch, controller.signal);
      if (!controller.signal.aborted && isCurrentEpoch(epoch)) {
        verified.current = controller;
        setScope(controller);
      }
    } catch (error) {
      if (!controller.signal.aborted && isCurrentEpoch(epoch) && !isAbortError(error)) setFailure({ error });
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [epoch, isCurrentEpoch, revalidateScope]);

  useEffect(() => {
    // 첫 진입에서는 공통 세션이 이미 복원됐다. 이후 화면 복귀 때 다시 확인한다.
    const initial = new AbortController();
    verified.current = initial;
    setScope(initial);
    const onReturn = () => {
      if (document.visibilityState === "visible") void check();
    };
    const unsubscribe = onSessionChange(() => void check());
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    // 일부 창 전환은 focus/visibility 이벤트를 보내지 않는다. 현재 학적의 변경만
    // 보조 확인하며, 같은 학적이 계속 활성 상태면 편집 중인 화면을 그대로 둔다.
    const monitor = new AbortController();
    let checking = false;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible" || !verified.current || active.current || checking) return;
      checking = true;
      try {
        await revalidateScope(epoch, monitor.signal);
      } catch {
        // 401은 공통 세션에서 처리한다. 그 밖의 실패는 다음 확인에서 다시 시도한다.
      } finally {
        checking = false;
      }
    }, 3000);
    return () => {
      window.clearInterval(timer);
      monitor.abort();
      unsubscribe();
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      active.current?.abort();
      active.current = null;
      verified.current?.abort();
      verified.current = null;
    };
  }, [check, epoch, revalidateScope]);

  const questApi = useMemo(() => {
    if (!scope) return null;
    return createQuestApi(toPathRequest(api), scope.signal, () => isCurrentEpoch(epoch));
  }, [api, epoch, isCurrentEpoch, scope]);

  if (failure) return <Failure error={failure.error} retry={() => void check()} />;
  if (!questApi) return <Notice>현재 학생 세션을 확인하고 있습니다…</Notice>;
  return <>{children(questApi)}</>;
}
