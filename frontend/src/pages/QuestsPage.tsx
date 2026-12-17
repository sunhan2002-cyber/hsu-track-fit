import { usePageTitle } from "../app/usePageTitle";
import { QuestScreen } from "../features/quests/QuestScreen";
import { QuestSession } from "../features/quests/QuestSession";

export function QuestsPage() {
  const title = "문항 검수·풀이";
  usePageTitle(title);
  return <section className="quiz">
    <h1>{title}</h1>
    <QuestSession>{(api) => <QuestScreen api={api} />}</QuestSession>
  </section>;
}
