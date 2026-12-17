import { type PlayQuest, type Selection } from "./contracts";

type SelectableQuest = Pick<PlayQuest, "questId" | "version" | "options">;

/** 클릭·키보드와 후속 손·음성 입력의 공통 진입점. 유효한 선택만 전달한다. */
export function applySelection(quest: SelectableQuest, event: Selection, accept: (selection: Selection) => void) {
  if (event.questId !== quest.questId || event.version !== quest.version) return;
  if (quest.options.some((option) => option.optionId === event.optionId)) accept(event);
}
