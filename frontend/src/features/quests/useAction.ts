import { isAbortError } from "../../api/client";
import { useEffect, useRef, useState } from "react";

export function useAction() {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown }>();
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  async function run<T>(request: (signal: AbortSignal) => Promise<T>, succeed: (value: T) => void) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setFailure(undefined);
    try {
      const value = await request(controller.signal);
      if (!controller.signal.aborted) succeed(value);
    } catch (error) {
      if (!controller.signal.aborted && !isAbortError(error)) setFailure({ error });
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  return { busy, failure, run };
}
