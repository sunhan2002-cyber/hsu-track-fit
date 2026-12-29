import { spokenNumber } from "./spokenNumber";
import { type OpenDevice, type Reading } from "./useDeviceSelect";

/** 권한을 받은 뒤 말을 기다리는 시간. */
const LISTEN_LIMIT_MS = 10_000;

// TypeScript의 DOM 정의에는 음성 인식이 없어 쓰는 부분만 적는다.
interface Recognition extends EventTarget {
  lang: string;
  start(): void;
  abort(): void;
}
type RecognitionResult = Event & { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> };
type RecognitionFailure = Event & { error: string };

function recognitionConstructor(): (new () => Recognition) | undefined {
  const scope = window as unknown as Partial<Record<"SpeechRecognition" | "webkitSpeechRecognition", new () => Recognition>>;
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

export const voiceSupported = () => recognitionConstructor() !== undefined;

/** 브라우저 오류 코드에 "no-result"(말을 글자로 바꾸지 못함)와 "timeout"을 더했다. */
export const voiceErrors: Record<string, string> = {
  "not-allowed": "마이크를 쓸 수 없습니다. 주소창의 사이트 설정에서 마이크를 허용해 주세요.",
  "service-not-allowed": "이 브라우저가 음성 인식을 허용하지 않습니다.",
  "audio-capture": "마이크를 찾지 못했습니다.",
  "language-not-supported": "이 브라우저는 한국어 음성 인식을 지원하지 않습니다.",
  network: "음성 인식 서버에 연결하지 못했습니다.",
  "no-speech": "말소리를 듣지 못했습니다.",
  "no-result": "말을 알아듣지 못했습니다.",
  timeout: "10초 동안 알아들은 말이 없어 마이크를 껐습니다.",
};

/** 말 한 번을 듣는다. */
export const listenOnce: OpenDevice = ({ ready, done }) => {
  const Recognition = recognitionConstructor();
  if (!Recognition) throw new Error("음성 인식을 지원하지 않는 브라우저입니다");
  const recognition = new Recognition();
  recognition.lang = "ko-KR";

  const listeners = new AbortController();
  const { signal } = listeners;
  let timer: number | undefined;
  const close = () => {
    listeners.abort();
    window.clearTimeout(timer);
    recognition.abort();
  };
  const finish = (reading: Reading) => {
    close();
    done(reading);
  };

  // start는 권한을 받은 뒤에 온다. 권한을 묻는 동안은 시간을 재지 않는다.
  recognition.addEventListener("start", () => {
    timer = window.setTimeout(() => finish({ error: "timeout" }), LISTEN_LIMIT_MS);
    ready();
  }, { signal });
  recognition.addEventListener("result", (event) => {
    const { results, resultIndex } = event as RecognitionResult;
    const text = results[resultIndex][0].transcript.trim();
    // Edge는 말소리를 듣고도 빈 글자를 결과로 보낼 때가 있다.
    finish(text ? { text, number: spokenNumber(text) } : { error: "no-result" });
  }, { signal });
  recognition.addEventListener("error", (event) => finish({ error: (event as RecognitionFailure).error }), { signal });
  // Chrome은 짧은 말을 놓치면 결과도 오류도 없이 end만 보낸다.
  recognition.addEventListener("end", () => finish({ error: "no-result" }), { signal });
  recognition.start();
  return close;
};
