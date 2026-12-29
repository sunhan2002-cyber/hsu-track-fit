import { isAbortError, isApiError, studentChanged, type ApiClient } from "../../api/client";

export type RecommendationBasis = {
  studentId: string;
  historyVersion: number;
  roadmapId?: string | null;
  roadmapVersion?: number | null;
  catalogs?: Readonly<Record<string, string>>;
};

export type GraduationArea = {
  areaId: string;
  label: string;
  ruleId: string | null;
  metric: string | null;
  status: string;
  remaining: number | null;
  projectedRemaining: number | null;
  reason: string;
  sourceStatus: string;
  sources: readonly string[];
};

export type GraduationPanel = { status: "ready"; areas: readonly GraduationArea[] }
  | { status: "mismatch" | "unavailable" };

type GraduationResponse = { basis: RecommendationBasis; areas: GraduationArea[] };

function sameBasis(a: RecommendationBasis, b: RecommendationBasis) {
  if (a.studentId !== b.studentId || a.historyVersion !== b.historyVersion ||
      a.roadmapId === undefined || a.roadmapVersion === undefined ||
      a.roadmapId !== b.roadmapId || a.roadmapVersion !== b.roadmapVersion ||
      !a.catalogs || !b.catalogs) return false;
  const keys = Object.keys(a.catalogs);
  return keys.length === Object.keys(b.catalogs).length && keys.every((key) => a.catalogs?.[key] === b.catalogs?.[key]);
}

export async function loadGraduationPanel(client: ApiClient, basis: RecommendationBasis, studentId: string, signal: AbortSignal): Promise<GraduationPanel> {
  if (basis.studentId !== studentId) throw studentChanged();
  const query = basis.roadmapId ? `?roadmapId=${encodeURIComponent(basis.roadmapId)}` : "";
  try {
    const result = await client.request<GraduationResponse>(`/graduation${query}`, { signal });
    if (!result?.basis || !Array.isArray(result.areas)) return { status: "unavailable" };
    if (result.basis.studentId !== studentId) throw studentChanged();
    if (!sameBasis(basis, result.basis)) return { status: "mismatch" };
    return { status: "ready", areas: result.areas };
  } catch (error) {
    if (signal.aborted || isAbortError(error) || isApiError(error, "STUDENT_CHANGED") || isApiError(error, "SESSION_REQUIRED")) throw error;
    return { status: "unavailable" };
  }
}
