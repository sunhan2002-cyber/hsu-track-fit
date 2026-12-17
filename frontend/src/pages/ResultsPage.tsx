import { usePageTitle } from "../app/usePageTitle";
import { ResultsScreen } from "../features/quests/ResultsScreen";
import { QuestSession } from "../features/quests/QuestSession";

export function ResultsPage() {
  const title = "결과·기록";
  usePageTitle(title);
  return <section className="quiz">
    <h1>{title}</h1>
    <QuestSession>{(api) => <ResultsScreen api={api} />}</QuestSession>
  </section>;
}
