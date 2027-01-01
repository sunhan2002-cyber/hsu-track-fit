import { Page } from "../components/Page";
import { ResultsScreen } from "../features/quests/ResultsScreen";
import { QuestSession } from "../features/quests/QuestSession";

export function ResultsPage() {
  return <Page title="결과·기록">
    <QuestSession>{(api) => <ResultsScreen api={api} />}</QuestSession>
  </Page>;
}
