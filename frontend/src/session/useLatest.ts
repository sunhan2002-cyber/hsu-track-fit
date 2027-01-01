import { useState } from "react";
import type { ResourceState } from "./SessionProvider";

/** 다시 불러오는 동안에도 화면이 비지 않게 마지막으로 받은 값을 보여 준다. */
export function useLatest<T>(state: ResourceState<T>): T | null {
  const [kept, setKept] = useState<T | null>(null);
  const value = state.status === "ready" ? state.value : kept;
  if (value !== kept) setKept(value);
  return value;
}
