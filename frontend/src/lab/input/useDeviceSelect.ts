import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { type PlayQuest, type Selection } from "../../features/quests/contracts";

/** 장비가 한 번 읽은 결과. text는 들은 말이나 본 손 모양이고, number는 거기서 읽은 번호다. */
export type Reading = { text: string; number: number | null } | { error: string };

/**
 * 장비를 켜고 한 번 읽는다. ready는 권한을 받아 읽기 시작할 때, done은 끝날 때 한 번만 부른다.
 * 돌려준 함수를 부르면 장비를 끄고, 그 뒤에 나온 결과는 버린다.
 */
export type OpenDevice = (on: { ready: () => void; done: (reading: Reading) => void }) => () => void;

export type InputRecord = {
  mode: Selection["inputMode"];
  read: string;
  picked: number | null;
  ms: number | null;
};

export type DeviceSelectProps = {
  quest: Pick<PlayQuest, "questId" | "version" | "options">;
  /** 제출한 뒤처럼 더 고를 수 없는 상태. 켜 둔 장비도 끈다. */
  disabled: boolean;
  /** 클릭이나 키보드로 고른 횟수. 직접 고르면 장비를 꺼서, 뒤늦게 읽은 번호가 그 답을 바꾸지 않게 한다. */
  manualPicks: number;
  /** QuestionCard에 주는 것과 같은 선택 처리기. 고르기만 하고 제출하지 않는다. */
  onSelect: (event: Selection) => void;
  onRecord: (record: InputRecord) => void;
};

/** 손·음성으로 번호 하나를 고르는 공통 흐름. 못 읽으면 고르지 않고 이유를 알린다. */
export function useDeviceSelect(
  mode: "hand" | "voice",
  errors: Record<string, string>,
  { quest, disabled, manualPicks, onSelect, onRecord }: DeviceSelectProps,
) {
  const [phase, setPhase] = useState<"idle" | "asking" | "reading">("idle");
  const [message, setMessage] = useState("");
  const close = useRef<(() => void) | null>(null);
  const { questId, version, options } = quest;

  const cancel = useCallback(() => {
    close.current?.();
    close.current = null;
    setPhase("idle");
    setMessage("");
  }, []);

  // 문항이 바뀌거나, 직접 골랐거나, 제출했거나, 탭을 숨기거나, 화면을 떠나면 장비를 끈다.
  // 지난 문항에서 한 말이 새 문항의 답이 되지 않게 하고, 안 보는 동안 듣거나 찍지 않기 위해서다.
  // 새 문항이 그려지기 전에 꺼야 그 사이에 온 결과도 막을 수 있어 layout effect를 쓴다.
  useLayoutEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") cancel();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      cancel();
    };
  }, [cancel, questId, version, disabled, manualPicks]);

  function start(open: OpenDevice) {
    cancel();
    setPhase("asking");
    let since = performance.now();
    const finish = (read: string, picked: number | null, text: string) => {
      close.current = null;
      setPhase("idle");
      setMessage(text);
      onRecord({ mode, read, picked, ms: Math.round(performance.now() - since) });
    };
    close.current = open({
      ready: () => {
        since = performance.now();
        setPhase("reading");
      },
      done: (reading) => {
        if ("error" in reading) {
          finish(reading.error, null, `${errors[reading.error] ?? `입력을 읽지 못했습니다(${reading.error}).`} 다시 시도하거나 클릭으로 골라 주세요.`);
          return;
        }
        const { text, number } = reading;
        const option = number === null ? undefined : options[number - 1];
        if (!option) {
          finish(text, null, number === null
            ? `“${text}”에서 번호를 찾지 못했습니다. 번호만 다시 알려 주세요.`
            : `${number}번 보기는 없습니다. 1번부터 ${options.length}번까지 고를 수 있습니다.`);
          return;
        }
        onSelect({ questId, version, optionId: option.optionId, inputMode: mode });
        finish(text, number, `“${text}”로 읽고 ${number}번을 골랐습니다. 맞는지 확인하고 제출해 주세요.`);
      },
    });
  }

  return { phase, message, start, cancel };
}
