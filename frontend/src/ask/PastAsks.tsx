import { useNavigate } from "react-router";
import { paths } from "../app/paths";
import { questionText } from "./advice";
import { useAsk } from "./AskProvider";

const day = (date: Date) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" }).format(date);
const when = (at: string) => {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? "" : day(date) === day(new Date()) ? "오늘" : day(date);
};

/** 이 브라우저에서 물어본 최근 상담. 저장해 둔 답을 다시 열 뿐 AI를 부르지 않는다. */
export function PastAsks({ count = 3 }: { count?: number }) {
  const { past, open } = useAsk();
  const navigate = useNavigate();
  if (past.length === 0) return null;
  return (
    <section className="past" aria-labelledby="past-title">
      <h2 id="past-title">지난 상담</h2>
      {past.slice(0, count).map((item) => (
        <button
          key={item.at}
          type="button"
          onClick={() => {
            open(item);
            void navigate(paths.recommendations);
          }}
        >
          <span>{questionText(item.question)}</span>
          <small>{when(item.at)}</small>
        </button>
      ))}
    </section>
  );
}
