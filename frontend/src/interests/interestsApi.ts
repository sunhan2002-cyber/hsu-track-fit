import { studentChanged, type ApiClient } from "../api/client";
import type { TrackName } from "../tracks/tracksApi";

/**
 * 진로 검사 API (server/interests.py). 문항과 트랙의 순서는 서버(선한 도메인 domain/planning/interests.py)가 정하고 화면은 받은 값만 보여 준다.
 * 답은 서버에 저장하지 않는다.
 */
export type Question = { id: string; text: string; /** 내 이력의 관심 분야에 넣을 이름. */ interest: string };
export type Questions = {
  studentId: string;
  items: Question[];
  /** 결과를 보려면 골라야 하는 끌리는 일의 수. */
  minLiked: number;
  /** 학교 누리집에서 트랙 안내를 확인한 날. */
  checkedOn: string;
  official: { title: string; url: string; message: string };
};
export type Match = TrackName & {
  college: string;
  introUrl: string | null;
  /** 이 트랙과 이어진 끌리는 일의 관심 분야 이름. */
  interests: string[];
  /** 견준 공식 진로·역량의 수와, 그 가운데 끌리는 일·별로인 일과 이어진 이름. */
  total: number;
  liked: string[];
  disliked: string[];
};
export type Result = {
  studentId: string;
  /** 지금 쓰는 제1·제2트랙. 아직 고르지 않았으면 비어 있다. */
  held: TrackName[];
  /** 많이 이어지는 순서. */
  tracks: Match[];
  /** 어떤 조합으로도 고를 수 없어 뺀 트랙과, 안내에 진로가 없어 나올 수 없는 트랙. */
  closed: string[];
  unlisted: string[];
};
export type Feeling = "liked" | "disliked";
/** 문항 번호마다 고른 답. 고르지 않은 문항은 없다. */
export type Answers = Record<string, Feeling>;

export const answered = (answers: Answers, feeling: Feeling) => Object.keys(answers).filter((id) => answers[id] === feeling);

export function createInterestsApi(client: ApiClient, studentId: string) {
  const mine = <T extends { studentId: string }>(value: T): T => {
    if (value.studentId !== studentId) throw studentChanged();
    return value;
  };
  return {
    questions: async (signal?: AbortSignal) => mine(await client.request<Questions>("/interest-test", { signal })),
    result: async (answers: Answers, signal?: AbortSignal) =>
      mine(await client.request<Result>("/interest-test", { method: "POST", body: { studentId, liked: answered(answers, "liked"), disliked: answered(answers, "disliked") }, signal })),
  };
}
