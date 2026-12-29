const DIGIT_WORDS: Record<string, number> = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5 };
const COUNT_WORDS: Record<string, number> = { 하나: 1, 둘: 2, 셋: 3, 넷: 4, 다섯: 5 };
const ORDER_WORDS: Record<string, number> = { 첫: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 };

const COMMAND = new RegExp(
  "^(?:" +
    `(?<digits>\\d{1,2})(?:번째|번)?|(?<digit>${Object.keys(DIGIT_WORDS).join("|")})번` +
    `|(?<count>${Object.keys(COUNT_WORDS).join("|")})|(?<order>${Object.keys(ORDER_WORDS).join("|")})번째` +
    ")(?:이요|요|입니다|이에요|예요)?(?:선택(?:해줘|해주세요|할게요)?)?$",
);

/**
 * 인식한 말에서 번호를 읽는다. 말 전체가 번호 명령일 때만 인정한다.
 * "이번 주에 할 일", "1번 아니 3번"처럼 번호가 섞인 문장을 골라 버리지 않기 위해서다.
 */
export function spokenNumber(transcript: string): number | null {
  const groups = COMMAND.exec(transcript.replace(/[\s.,!?~]/g, ""))?.groups;
  if (!groups) return null;
  if (groups.digits) return Number(groups.digits);
  return DIGIT_WORDS[groups.digit ?? ""] ?? COUNT_WORDS[groups.count ?? ""] ?? ORDER_WORDS[groups.order ?? ""] ?? null;
}
