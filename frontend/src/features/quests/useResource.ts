import { isAbortError } from "../../api/client";
import { useEffect, useState } from "react";

type State<T> = { value: T; error?: never } | { value?: never; error: unknown };

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; revision: number; state: State<T> }>();
  useEffect(() => {
    const controller = new AbortController();
    const finish = (state: State<T>) => {
      if (!controller.signal.aborted) setResult({ load, revision, state });
    };
    load(controller.signal).then((value) => finish({ value }), (error: unknown) => { if (!isAbortError(error)) finish({ error }); });
    return () => controller.abort();
  }, [load, revision]);

  return {
    state: result?.load === load && result.revision === revision ? result.state : undefined,
    retry: () => setRevision((previous) => previous + 1),
  };
}
