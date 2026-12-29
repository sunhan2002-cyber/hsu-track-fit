import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type HandDetector, type Landmark } from "./hand";
import { InputExperiment } from "./InputExperiment";

/** 브라우저 인식기 대역. 사건을 시험에서 직접 일으킨다. */
class FakeRecognition extends EventTarget {
  static current: FakeRecognition;
  lang = "";
  start = vi.fn();
  abort = vi.fn();
  constructor() {
    super();
    FakeRecognition.current = this;
  }
  emit(type: string, data: object = {}) {
    act(() => { this.dispatchEvent(Object.assign(new Event(type), data)); });
  }
  say(transcript: string) {
    this.emit("result", { resultIndex: 0, results: [[{ transcript }]] });
    this.emit("end");
  }
}

beforeEach(() => {
  vi.stubGlobal("SpeechRecognition", FakeRecognition);
});
/** jsdom에 없는 장비 API를 넣는다. */
const provide = (name: "clipboard" | "mediaDevices", value: object) =>
  Object.defineProperty(navigator, name, { configurable: true, value });

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(navigator, "mediaDevices");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const option = (number: number) => screen.getByRole("radio", { name: `${number}번 보기` }) as HTMLInputElement;
const picked = () => [1, 2, 3].filter((number) => option(number).checked);
const rows = () => screen.queryAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));

/** 동의하고 음성 단추를 누른다. 권한을 받은 것까지 진행하려면 이어서 emit("start")를 부른다. */
function listen() {
  const agree = screen.getByRole("checkbox") as HTMLInputElement;
  if (!agree.checked) fireEvent.click(agree);
  fireEvent.click(button("음성으로 고르기"));
  return FakeRecognition.current;
}

it("음성은 전송될 수 있음을 확인해야 켤 수 있다", () => {
  render(<InputExperiment />);
  expect(button("음성으로 고르기").disabled).toBe(true);
  const recognition = listen();
  expect(recognition.start).toHaveBeenCalledOnce();
  expect(recognition.lang).toBe("ko-KR");
  screen.getByText("마이크 권한을 확인하고 있습니다…");
  recognition.emit("start");
  screen.getByText("듣고 있습니다…");
});

it("음성은 고르기만 하고, 제출은 단추로만 된다", () => {
  render(<InputExperiment />);
  listen().say("두 번째");
  expect(picked()).toEqual([2]);
  screen.getByText("2번을 골랐습니다(음성). 아직 제출하지 않았습니다.");
  expect(rows()[0].slice(0, 4)).toEqual(["2번", "음성", "두 번째", "2번"]);

  fireEvent.click(button("답안 제출"));
  screen.getByText("2번으로 제출했습니다. 실험이라 서버에 저장하지 않습니다.");
  expect(button("음성으로 고르기").disabled).toBe(true);
  expect(option(1).matches(":disabled")).toBe(true);
});

it.each([
  ["안녕하세요", /번호를 찾지 못했습니다/],
  ["5번", /5번 보기는 없습니다\. 1번부터 3번까지/],
])("음성이 “%s”이면 고르지 않고 이유를 알린다", (transcript, message) => {
  render(<InputExperiment />);
  listen().say(transcript);
  expect(picked()).toEqual([]);
  screen.getByText(message);
  expect(rows()[0].slice(1, 4)).toEqual(["음성", transcript, "고르지 않음"]);
});

it.each([
  ["error", { error: "not-allowed" }, /사이트 설정에서 마이크를 허용/],
  ["error", { error: "audio-capture" }, /마이크를 찾지 못했습니다/],
  ["error", { error: "network" }, /음성 인식 서버에 연결하지 못했습니다/],
  ["error", { error: "aborted" }, /입력을 읽지 못했습니다\(aborted\)/],
  ["end", {}, /말을 알아듣지 못했습니다/],
  ["result", { resultIndex: 0, results: [[{ transcript: "" }]] }, /말을 알아듣지 못했습니다/],
])("음성이 %s %o로 끝나도 클릭으로 고르고 제출할 수 있다", (type, data, message) => {
  render(<InputExperiment />);
  listen().emit(type, data);
  screen.getByText(message);
  expect(button("음성으로 고르기").disabled).toBe(false);
  fireEvent.click(option(2));
  fireEvent.click(button("답안 제출"));
  screen.getByText(/2번으로 제출했습니다/);
});

it("음성 인식이 없는 브라우저에서는 이유를 알리고 클릭으로 고른다", () => {
  vi.stubGlobal("SpeechRecognition", undefined);
  render(<InputExperiment />);
  screen.getByText(/이 브라우저는 음성 인식을 지원하지 않습니다/);
  expect(screen.queryByRole("button", { name: "음성으로 고르기" })).toBeNull();
  fireEvent.click(option(3));
  expect(picked()).toEqual([3]);
});

it("권한을 받은 뒤 10초 동안 알아들은 말이 없으면 마이크를 끈다", () => {
  vi.useFakeTimers();
  render(<InputExperiment />);
  const recognition = listen();
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(recognition.abort).not.toHaveBeenCalled(); // 권한 창이 떠 있는 동안은 세지 않는다
  recognition.emit("start");
  act(() => { vi.advanceTimersByTime(10_000); });
  expect(recognition.abort).toHaveBeenCalled();
  screen.getByText(/10초 동안 알아들은 말이 없어/);
  recognition.say("두 번째");
  expect(picked()).toEqual([]);
});

it("문항을 넘기면 마이크를 끄고, 지난 문항에서 한 말을 새 문항에 쓰지 않는다", () => {
  render(<InputExperiment />);
  const recognition = listen();
  recognition.emit("start");
  fireEvent.click(button("다음 문항"));
  expect(recognition.abort).toHaveBeenCalled();
  recognition.say("두 번째");
  screen.getByText("3번 보기를 골라 보세요.");
  expect(picked()).toEqual([]);
  expect(rows()).toEqual([]);
});

it("듣는 중에 직접 고르면 마이크를 끄고, 뒤늦은 말이 그 답을 바꾸지 않는다", () => {
  render(<InputExperiment />);
  const recognition = listen();
  recognition.emit("start");
  fireEvent.click(option(3));
  expect(recognition.abort).toHaveBeenCalled();
  recognition.say("첫 번째");
  expect(picked()).toEqual([3]);
});

it("듣는 중에 제출하면 마이크를 끄고, 뒤늦은 말이 제출한 답을 바꾸지 않는다", () => {
  render(<InputExperiment />);
  fireEvent.click(option(2));
  const recognition = listen();
  recognition.emit("start");
  fireEvent.click(button("답안 제출"));
  expect(recognition.abort).toHaveBeenCalled();
  recognition.say("첫 번째");
  expect(picked()).toEqual([2]);
});

it("탭을 숨기거나, 그만 듣기를 누르거나, 화면을 떠나면 마이크를 끈다", () => {
  const view = render(<InputExperiment />);
  const hidden = listen();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  expect(hidden.abort).toHaveBeenCalled();
  visibility.mockRestore();

  const stopped = listen();
  fireEvent.click(button("그만 듣기"));
  expect(stopped.abort).toHaveBeenCalled();

  const left = listen();
  view.unmount();
  expect(left.abort).toHaveBeenCalled();
});

it("목표와 다르게 고른 것을 기록에서 구분하고, 기록을 복사할 수 있다", async () => {
  const writeText = vi.fn(async (_text: string) => {});
  provide("clipboard", { writeText });
  render(<InputExperiment />);
  listen().say("3번");
  expect(rows()[0][3]).toBe("3번 (목표와 다름)");
  fireEvent.click(button("기록 복사"));
  await screen.findByText("기록을 복사했습니다.");
  expect(writeText.mock.calls[0][0]).toContain("| 2번 | 음성 | 3번 | 3번 (목표와 다름) |");
});

// ---- 손: 아래는 모두 손 좌표를 만들어 넣은 모의 시험이다. 실제 인식 도구나 카메라는 쓰지 않는다.

/** 검지부터 count개를 편 손. */
function hand(count: number): Landmark[] {
  const joints: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  for (let finger = 0; finger < 4; finger += 1) {
    joints[6 + finger * 4] = { x: finger / 10, y: 1, z: 0 };
    joints[8 + finger * 4] = { x: finger / 10, y: finger < count ? 1.5 : 0.7, z: 0 };
  }
  return joints;
}

function camera() {
  vi.useFakeTimers();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const track = Object.assign(new EventTarget(), { stop: vi.fn() });
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const getUserMedia = vi.fn(async (): Promise<unknown> => stream);
  provide("mediaDevices", { getUserMedia });
  const detector = { detect: vi.fn<HandDetector["detect"]>(() => hand(2)), close: vi.fn() };
  const load = vi.fn(async (): Promise<HandDetector> => detector);
  return { track, stream, getUserMedia, detector, load };
}
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it("손 인식 도구가 없으면 카메라를 묻지 않고 클릭을 안내한다", () => {
  const { getUserMedia } = camera();
  render(<InputExperiment loadDetector={null} />);
  screen.getByText(/손 인식 도구를 아직 연결하지 않아/);
  expect(screen.queryByRole("button", { name: "손으로 고르기" })).toBeNull();
  expect(getUserMedia).not.toHaveBeenCalled();
});

it("카메라를 쓸 수 없는 브라우저나 주소에서는 이유를 알리고 클릭으로 고른다", () => {
  render(<InputExperiment loadDetector={vi.fn()} />); // jsdom에는 mediaDevices가 없다
  screen.getByText(/카메라를 쓸 수 없습니다\(https 주소가 필요합니다\)/);
  expect(screen.queryByRole("button", { name: "손으로 고르기" })).toBeNull();
  fireEvent.click(option(2));
  expect(picked()).toEqual([2]);
});

it("손가락 수를 유지하면 그 번호를 고르고 카메라를 끈다", async () => {
  const { track, detector, load } = camera();
  render(<InputExperiment loadDetector={load} />);
  fireEvent.click(button("손으로 고르기"));
  await pass(500);
  screen.getByText("손을 보고 있습니다…");
  expect(picked()).toEqual([]);
  await pass(500);
  expect(picked()).toEqual([2]);
  screen.getByText("2번을 골랐습니다(손). 아직 제출하지 않았습니다.");
  expect(track.stop).toHaveBeenCalled();
  expect(detector.close).toHaveBeenCalledOnce();
});

it("카메라를 거부하면 인식 도구를 불러오지 않고 클릭으로 고르게 한다", async () => {
  const { getUserMedia, load } = camera();
  getUserMedia.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
  render(<InputExperiment loadDetector={load} />);
  fireEvent.click(button("손으로 고르기"));
  await pass(0);
  screen.getByText(/사이트 설정에서 카메라를 허용/);
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(option(1));
  expect(picked()).toEqual([1]);
});

it("권한 창이 떠 있는 동안 그만두면 뒤늦게 켜진 카메라도 끈다", async () => {
  const { track, stream, getUserMedia, load } = camera();
  let allow = (_stream: unknown) => {};
  getUserMedia.mockReturnValue(new Promise((resolve) => { allow = resolve; }));
  render(<InputExperiment loadDetector={load} />);
  fireEvent.click(button("손으로 고르기"));
  fireEvent.click(button("카메라 끄기"));
  allow(stream);
  await pass(0);
  expect(track.stop).toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
});

it("손을 보는 중에 문항을 넘기면 카메라를 끄고, 새 문항에서 고르지 않는다", async () => {
  const { track, load } = camera();
  render(<InputExperiment loadDetector={load} />);
  fireEvent.click(button("손으로 고르기"));
  await pass(500);
  fireEvent.click(button("다음 문항"));
  expect(track.stop).toHaveBeenCalled();
  await pass(2000);
  screen.getByText("3번 보기를 골라 보세요.");
  expect(picked()).toEqual([]);
  expect(rows()).toEqual([]);
});

it("인식 도구를 불러오지 못하면 카메라를 끄고 이유를 알린다", async () => {
  const { track, load } = camera();
  load.mockRejectedValue(new TypeError("Failed to fetch"));
  render(<InputExperiment loadDetector={load} />);
  fireEvent.click(button("손으로 고르기"));
  await pass(0);
  screen.getByText(/손 인식 도구를 불러오지 못했습니다/);
  expect(track.stop).toHaveBeenCalled();
});

it("인식 도구를 불러오는 동안 그만두면 카메라를 끄고, 뒤늦게 온 도구도 닫는다", async () => {
  const { track, detector, load } = camera();
  let arrive = (_detector: HandDetector) => {};
  load.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
  render(<InputExperiment loadDetector={load} />);
  fireEvent.click(button("손으로 고르기"));
  await pass(0);
  fireEvent.click(button("카메라 끄기"));
  expect(track.stop).toHaveBeenCalled();
  arrive(detector);
  await pass(1000);
  expect(detector.close).toHaveBeenCalledOnce();
  expect(detector.detect).not.toHaveBeenCalled();
  expect(picked()).toEqual([]);
});

it.each([
  ["인식 도구가 도중에 실패해도", ({ detector }: ReturnType<typeof camera>) => detector.detect.mockImplementation(() => { throw new TypeError("고장"); }), /입력을 읽지 못했습니다\(TypeError\)/],
  ["카메라 연결이 끊겨도", ({ track, detector }: ReturnType<typeof camera>) => detector.detect.mockImplementation(() => { track.dispatchEvent(new Event("ended")); return null; }), /카메라 연결이 끊겼습니다/],
  ["10초 동안 손이 없어도", ({ detector }: ReturnType<typeof camera>) => detector.detect.mockReturnValue(null), /10초 동안 번호를 읽지 못해/],
])("%s 카메라를 끄고 이유를 알린다", async (_name, spoil, message) => {
  const device = camera();
  spoil(device);
  render(<InputExperiment loadDetector={device.load} />);
  fireEvent.click(button("손으로 고르기"));
  await pass(10_100);
  screen.getByText(message);
  expect(picked()).toEqual([]);
  expect(device.track.stop).toHaveBeenCalled();
  expect(device.detector.close).toHaveBeenCalledOnce();
});
