import { usePageTitle } from "../app/usePageTitle";
import { questApi } from "../features/quests/api";
import { QuestScreen } from "../features/quests/QuestScreen";
import { SessionGate } from "../features/quests/SessionGate";

export function QuestsPage() {
  const title = "문항 검수·풀이";
  usePageTitle(title);
  return <section className="quiz">
    <h1>{title}</h1>
    <SessionGate>{(scope) => <QuestScreen key={scope} api={questApi} />}</SessionGate>
  </section>;
}
