import { usePageTitle } from "../app/usePageTitle";
import { questApi } from "../features/quests/api";
import { ResultsScreen } from "../features/quests/ResultsScreen";
import { SessionGate } from "../features/quests/SessionGate";

export function ResultsPage() {
  const title = "결과·기록";
  usePageTitle(title);
  return <section className="quiz">
    <h1>{title}</h1>
    <SessionGate>{(scope) => <ResultsScreen key={scope} api={questApi} />}</SessionGate>
  </section>;
}
