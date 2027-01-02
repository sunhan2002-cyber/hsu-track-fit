import { type OpenDevice, type Reading } from "./useDeviceSelect";

/** 같은 손가락 수를 이만큼 보여야 고른 것으로 본다. 손을 펴는 동안 지나가는 수를 고르지 않는다. */
const HOLD_MS = 800;
/** 카메라가 켜진 뒤 손을 기다리는 시간. */
const WATCH_LIMIT_MS = 10_000;

/** 손 하나의 관절 21개. 순서는 MediaPipe Hand Landmarker와 같다(0 손목, 8·12·16·20 손끝). */
export type Landmark = { x: number; y: number; z: number };

export type HandDetector = {
  /** 영상의 지금 장면에서 손을 찾는다. 손이 없으면 null. */
  detect(video: HTMLVideoElement, now: number): Landmark[] | null;
  close(): void;
};
export type LoadHandDetector = () => Promise<HandDetector>;

/** 브라우저가 주는 오류 이름에 "load"(인식 도구를 받지 못함), "ended"(쓰는 중에 카메라가 끊김), "timeout"을 더했다. */
export const handErrors: Record<string, string> = {
  NotAllowedError: "카메라를 쓸 수 없습니다. 주소창의 사이트 설정에서 카메라를 허용해 주세요.",
  NotFoundError: "카메라를 찾지 못했습니다.",
  NotReadableError: "다른 프로그램이 카메라를 쓰고 있어 켜지 못했습니다.",
  load: "손 인식 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.",
  ended: "카메라 연결이 끊겼습니다.",
  timeout: "10초 동안 번호를 읽지 못해 카메라를 껐습니다.",
};

const WRIST = 0;
/** 검지·중지·약지·새끼손가락의 [가운데 마디, 손끝]. 엄지는 접었는지 가리기 어려워 세지 않는다. */
const FINGERS = [[6, 8], [10, 12], [14, 16], [18, 20]];

/**
 * 검지부터 차례로 편 손가락 수. 손끝이 가운데 마디보다 손목에서 멀면 편 것이며, 손을 기울여도 결과가 같다.
 * 중간을 건너뛴 모양은 0으로 본다. 느슨하게 쥔 주먹이 새끼손가락만 편 것으로 읽힐 때가 있어서다.
 */
export function countFingers(hand: Landmark[]): number {
  const reach = (joint: number) => Math.hypot(
    hand[joint].x - hand[WRIST].x, hand[joint].y - hand[WRIST].y, hand[joint].z - hand[WRIST].z,
  );
  const extended = FINGERS.map(([middle, tip]) => reach(tip) > reach(middle));
  const count = extended.filter(Boolean).length;
  return extended.slice(0, count).every(Boolean) ? count : 0;
}

export function createHold() {
  let count = 0;
  let since = 0;
  return (next: number, now: number): number | null => {
    if (next !== count) {
      count = next;
      since = now;
    }
    return count > 0 && now - since >= HOLD_MS ? count : null;
  };
}

/** 편 손가락 수를 한 번 읽는다. 영상은 화면과 인식에만 쓰고 저장하거나 보내지 않는다. */
export const watchOnce = (video: HTMLVideoElement, load: LoadHandDetector): OpenDevice => ({ ready, done }) => {
  let closed = false;
  let frame = 0;
  let timer: number | undefined;
  let stream: MediaStream | undefined;
  let detector: HandDetector | undefined;

  const close = () => {
    closed = true;
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    detector?.close();
    stream = undefined;
    detector = undefined;
    video.srcObject = null;
  };
  const finish = (reading: Reading) => {
    if (closed) return;
    close();
    done(reading);
  };

  const fail = (error: unknown) => finish({ error: (error as Error).name });

  const open = async () => {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
    // 권한 창이 떠 있는 동안 그만뒀으면 방금 켜진 카메라를 바로 끈다.
    if (closed) return close();
    stream.getVideoTracks()[0].addEventListener("ended", () => finish({ error: "ended" }));
    video.srcObject = stream;
    await video.play();
    const loaded = detector = await load().catch(() => undefined);
    if (closed) return close();
    if (!loaded) return finish({ error: "load" });

    const hold = createHold();
    const look = () => {
      const now = performance.now();
      try {
        const hand = loaded.detect(video, now);
        const number = hold(hand ? countFingers(hand) : 0, now);
        if (number === null) frame = requestAnimationFrame(look);
        else finish({ text: `손가락 ${number}개`, number });
      } catch (error) {
        fail(error);
      }
    };
    timer = window.setTimeout(() => finish({ error: "timeout" }), WATCH_LIMIT_MS);
    ready();
    look();
  };
  open().catch(fail);
  return close;
};
