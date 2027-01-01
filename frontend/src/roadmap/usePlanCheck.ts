import { useEffect, useState } from "react";
import { useAcademicsKey, useSessionResource } from "../session/SessionProvider";
import type { CheckOptions, CheckResult, Roadmap } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

/** 고치는 동안 요청을 모으는 시간. */
const WAIT_MS = 400;

export type PlanCheck = {
  /** 마지막으로 받은 결과. 다시 점검하는 동안에는 바로 전 계획의 결과다. */
  result: CheckResult | null;
  checking: boolean;
  /** 점검하지 못한 까닭. 없으면 null. */
  error: unknown;
  reload(): void;
};

/** 마지막으로 바뀌고 잠시 지난 값. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), WAIT_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/** 저장본(options.items가 없을 때)이나 편집본을 서버로 점검한다. 저장본은 바로, 편집본은 고치기를 잠시 멈추면 점검한다. */
export function usePlanCheck(roadmap: Roadmap, options: CheckOptions): PlanCheck {
  const roadmapApi = useRoadmapApi();
  const wanted = JSON.stringify(options);
  const settled = useSettled(wanted);
  const body = options.items ? settled : wanted;
  const check = useSessionResource(
    (signal) => roadmapApi.check(roadmap.roadmapId, JSON.parse(body) as CheckOptions, signal),
    [roadmap.roadmapId, roadmap.version, roadmap.maxCredits ?? null, body, useAcademicsKey()],
  );
  const [result, setResult] = useState<CheckResult | null>(null);
  if (check.status === "ready" && check.value !== result) setResult(check.value);
  return {
    result: check.status === "ready" ? check.value : result,
    checking: body !== wanted || check.status === "loading" || check.status === "idle",
    error: check.status === "error" ? check.error : null,
    reload: check.reload,
  };
}
