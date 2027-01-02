import { expect, it } from "vitest";
import { countFingers, createHold, type Landmark } from "./hand";
import { spokenNumber } from "./spokenNumber";

it.each([
  // Chrome 159의 한국어 인식기가 합성 음성에 실제로 돌려준 글자
  ["1번", 1], ["3번", 3], ["12번", 12], ["첫 번째", 1], ["두 번째", 2], ["세 번째", 3],
  ["2번이요", 2], ["3번 선택", 3],
  // 숫자를 글자로 적는 인식기
  ["일번", 1], ["이 번", 2], ["둘", 2], ["2 번째요.", 2],
])("번호만 말하면 읽는다: %s → %i", (transcript, number) => {
  expect(spokenNumber(transcript)).toBe(number);
});

it.each(["1번 아니 3번", "이번 주에 할 일", "3분", "일본 아니 3번", "안녕하세요", ""])(
  "번호가 섞인 말이나 다른 말에서는 번호를 고르지 않는다: %s", (transcript) => {
    expect(spokenNumber(transcript)).toBeNull();
  },
);

/** 손목이 원점인 손. extended는 검지부터 새끼손가락까지 폈는지, turn은 손을 기울인 각도(도)다. */
function hand(extended: boolean[], turn = 0): Landmark[] {
  const joints: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  extended.forEach((open, finger) => {
    const angle = ((finger * 12 - 18 + turn) * Math.PI) / 180;
    const at = (length: number) => ({ x: Math.sin(angle) * length, y: -Math.cos(angle) * length, z: 0 });
    joints[6 + finger * 4] = at(1);
    joints[8 + finger * 4] = at(open ? 1.5 : 0.7);
  });
  joints[4] = { x: 2, y: 0, z: 0 }; // 엄지는 펴도 세지 않는다
  return joints;
}

it("검지부터 차례로 편 손가락을 세고, 손을 기울여도 같게 센다", () => {
  expect(countFingers(hand([false, false, false, false]))).toBe(0);
  expect(countFingers(hand([true, true, true, true]))).toBe(4);
  for (const turn of [0, 45, -90]) {
    expect(countFingers(hand([true, false, false, false], turn))).toBe(1);
    expect(countFingers(hand([true, true, true, false], turn))).toBe(3);
  }
});

it.each([
  [[false, false, false, true]],
  [[true, false, false, true]],
  [[false, true, true, true]],
])("차례로 펴지 않은 손 모양은 세지 않는다: %j", (extended) => {
  expect(countFingers(hand(extended))).toBe(0);
});

it("같은 개수를 0.8초 보여야 읽고, 펴는 동안 지나간 개수는 읽지 않는다", () => {
  const hold = createHold();
  expect(hold(1, 0)).toBeNull();
  expect(hold(1, 700)).toBeNull();
  expect(hold(2, 750)).toBeNull();
  expect(hold(2, 1500)).toBeNull();
  expect(hold(2, 1550)).toBe(2);
});

it("손이 없으면 오래 기다려도 읽지 않는다", () => {
  const hold = createHold();
  hold(0, 0);
  expect(hold(0, 5000)).toBeNull();
});
