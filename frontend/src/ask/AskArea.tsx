import { useHeadline } from "../components/Page";
import { usePicks } from "../plan/PlanProvider";
import { useSession } from "../session/SessionProvider";
import { AskBox } from "./AskBox";
import { useAsk } from "./AskProvider";
import { Conversation } from "./Conversation";

/** 추천 화면 맨 위의 상담. 질문과 답이 이어지고, 적는 칸은 상담을 읽는 동안 화면 아래에 붙어 있다. */
export function AskArea({ studentId }: { studentId: string }) {
  const { api } = useSession();
  const { turns, busy, ask } = useAsk();
  const picks = usePicks();
  const talking = turns.length > 0;
  useHeadline(talking ? "" : "어떤 과목을 찾고 있나요?");
  return (
    <div className="ask-area" data-talking={talking}>
      <Conversation client={api} studentId={studentId} picks={picks} />
      <AskBox placeholder={talking ? "이어서 물어보세요" : "예: 발표가 적고 데이터 분석을 배우는 전공 과목"} busy={busy} onAsk={(question, ai) => ask(question, { ai })} />
      {!talking && <p className="sub">학번과 성적, 이수내역은 AI에 보내지 않아요.</p>}
    </div>
  );
}
