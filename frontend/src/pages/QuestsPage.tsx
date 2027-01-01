import { Page } from "../components/Page";
import { QuestScreen } from "../features/quests/QuestScreen";
import { QuestSession } from "../features/quests/QuestSession";

export function QuestsPage() {
  return <Page title="문항 검수·풀이">
    <QuestSession>{(api) => <QuestScreen api={api} />}</QuestSession>
  </Page>;
}
