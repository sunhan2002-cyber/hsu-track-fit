import { useMemo } from "react";
import { useSession } from "../session/SessionProvider";
import { createRoadmapApi, type RoadmapApi } from "./roadmapApi";

/** 세션의 공통 client로 만든 로드맵 API. */
export function useRoadmapApi(): RoadmapApi {
  const { api } = useSession();
  return useMemo(() => createRoadmapApi(api), [api]);
}
