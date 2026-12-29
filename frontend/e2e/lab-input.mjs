// 손·음성 입력 실험(/lab/input)을 설치된 Chrome에서 확인한다. 서버와 DB는 필요 없다.
// 사용: npm run build 후 node e2e/lab-input.mjs [--out <폴더>] [--chrome <실행 파일>]
//
// 실제 마이크와 카메라는 열지 않는다.
// - 음성: Windows의 한국어 합성 음성을 마이크 대신 인식기에 넣는다. 그 소리는 Chrome의 음성 인식 서버로 전송된다(인터넷 필요).
// - 손: 그린 손(drawn-hand.mjs)을 Chrome의 가짜 카메라에 넣고 실제 MediaPipe로 읽는다.
//   빌드하기 전에 node scripts/get-hand-files.mjs로 파일을 받아 두어야 한다.
// 합성 음성이나 손 인식 파일이 없으면 그 검사는 통과가 아니라 skipped로 남긴다.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { handVideo } from "./drawn-hand.mjs";

const frontend = fileURLToPath(new URL("..", import.meta.url));
const { values: options } = parseArgs({ options: { out: { type: "string" }, chrome: { type: "string" } } });
const out = path.resolve(options.out ?? path.join(frontend, "e2e/out/lab-input"));
fs.mkdirSync(out, { recursive: true });

const SPEECH = { first: "첫 번째", second: "두 번째", third: "세 번째", sentence: "이번 주에 할 일", corrected: "일번 아니 삼번" };
const git = (...args) => execFileSync("git", args, { cwd: frontend, encoding: "utf8" }).trim();
const results = [];

/** 한국어 합성 음성을 만든다. Windows가 아니거나 한국어 음성이 없으면 이유를 돌려준다. */
function synthesize() {
  if (process.platform !== "win32") return { reason: "Windows 합성 음성이 필요함" };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trackfit-speech-"));
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Speech
    $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, 'Sixteen', 'Mono')
    $speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $speaker.SelectVoiceByHints('NotSet', 'NotSet', 0, [Globalization.CultureInfo]'ko-KR')
    if ($speaker.Voice.Culture.Name -ne 'ko-KR') { throw 'no Korean voice' }
    foreach ($item in ($env:TRACKFIT_SPEECH | ConvertFrom-Json).PSObject.Properties) {
      $speaker.SetOutputToWaveFile((Join-Path $env:TRACKFIT_SPEECH_DIR "$($item.Name).wav"), $format)
      $speaker.SpeakSsml("<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='ko-KR'><break time='700ms'/>$($item.Value)<break time='1200ms'/></speak>")
    }
    $speaker.Dispose()`;
  try {
    execFileSync("powershell", ["-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
      env: { ...process.env, TRACKFIT_SPEECH: JSON.stringify(SPEECH), TRACKFIT_SPEECH_DIR: dir }, stdio: "pipe",
    });
    return { audio: Object.fromEntries(Object.keys(SPEECH).map((key) => [key, fs.readFileSync(path.join(dir, `${key}.wav`)).toString("base64")])) };
  } catch {
    return { reason: "이 PC에 한국어 합성 음성이 없음" };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** 화면이 부르는 start()에 마이크 대신 합성 음성을 넣는다. window.speech에 넣은 소리를 한 번 재생한다. */
function speakInsteadOfMicrophone() {
  const { start } = SpeechRecognition.prototype;
  const audio = new AudioContext();
  SpeechRecognition.prototype.start = function startWithSpeech() {
    const output = audio.createMediaStreamDestination();
    const source = audio.createBufferSource();
    source.buffer = window.speech;
    source.connect(output);
    start.call(this, output.stream.getAudioTracks()[0]);
    source.start();
  };
  window.prepareSpeech = async (base64) => {
    window.speech = base64
      ? await audio.decodeAudioData(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer)
      : audio.createBuffer(1, audio.sampleRate * 12, audio.sampleRate); // 무음 12초
  };
}

/** 화면이 켠 카메라와 브라우저가 막은 주소를 적어 둔다. 카메라를 여는 방식은 그대로다. */
function watchCameraAndRequests() {
  const { getUserMedia } = MediaDevices.prototype;
  window.cameras = [];
  window.blocked = [];
  MediaDevices.prototype.getUserMedia = async function open(constraints) {
    const stream = await getUserMedia.call(this, constraints);
    window.cameras.push(...stream.getTracks());
    return stream;
  };
  document.addEventListener("securitypolicyviolation", (event) => window.blocked.push(event.blockedURI));
}

const speech = synthesize();
const handFiles = fs.readdirSync(path.join(frontend, "dist/assets")).some((name) => name.endsWith(".task"));
const noHandFiles = !handFiles && "손 인식 파일 없이 빌드함";
const cameraDir = fs.mkdtempSync(path.join(os.tmpdir(), "trackfit-camera-"));
const cameraFile = path.join(cameraDir, "camera.y4m");
/** 카메라 앞의 모습을 바꾼다. Chrome은 카메라를 켤 때마다 파일을 새로 읽는다. */
const showHand = (count) => fs.writeFileSync(cameraFile, handVideo(count));
const server = await preview({ root: frontend, logLevel: "silent", preview: { port: 0, strictPort: false } });
const base = server.resolvedUrls.local[0];
let browserVersion = null;
let support = null;

/** 이 브라우저가 무엇을 지원하는지 묻는다. 기록만 하고 통과로 세지 않는다. */
const askSupport = (page) => page.evaluate(async () => ({
  userAgent: navigator.userAgent,
  speechRecognition: "SpeechRecognition" in window || "webkitSpeechRecognition" in window,
  koreanSpeechByServer: await window.SpeechRecognition?.available?.({ langs: ["ko-KR"], processLocally: false }) ?? "알 수 없음",
  koreanSpeechOnDevice: await window.SpeechRecognition?.available?.({ langs: ["ko-KR"], processLocally: true }) ?? "알 수 없음",
  microphonePermission: (await navigator.permissions.query({ name: "microphone" })).state,
  cameraPermission: (await navigator.permissions.query({ name: "camera" })).state,
  builtInDetectors: ["FaceDetector", "BarcodeDetector", "TextDetector", "XRHand"].filter((name) => name in window),
  vrHeadset: await navigator.xr?.isSessionSupported("immersive-vr") ?? false,
}));

/** Chrome은 음성 인식을 한 번에 하나만 하므로 묶음마다 브라우저를 따로 띄운다. */
async function group(checks, { init, args = ["--deny-permission-prompts"], skip } = {}) {
  if (skip) {
    for (const [id] of checks) results.push({ id, status: "skipped", detail: skip });
    return;
  }
  const browser = await chromium.launch({
    ...(options.chrome ? { executablePath: options.chrome } : { channel: "chrome" }),
    args: ["--autoplay-policy=no-user-gesture-required", ...args],
  });
  browserVersion = browser.version();
  try {
    for (const [id, check, { viewport = { width: 1280, height: 900 }, skip: skipCheck } = {}] of checks) {
      if (skipCheck) {
        results.push({ id, status: "skipped", detail: skipCheck });
        continue;
      }
      const page = await browser.newPage({ viewport });
      const crashes = [];
      page.on("pageerror", (error) => crashes.push(error.message));
      page.setDefaultTimeout(15_000); // 컴퓨터가 바쁘면 단추 하나도 몇 초 걸릴 수 있다
      page.setDefaultNavigationTimeout(30_000);
      try {
        await page.route("**/api/**", (route) => route.fulfill({ status: 401, json: { code: "SESSION_REQUIRED", message: "세션 없음", requestId: "lab", details: {} } }));
        if (init) await page.addInitScript(init);
        await page.goto(new URL("/lab/input", base).href);
        if (!init) support ??= await askSupport(page);
        const detail = await check(lab(page));
        if (crashes.length) throw new Error(`화면에서 처리하지 못한 오류: ${crashes.join(" / ")}`);
        results.push({ id, status: "pass", detail });
      } catch (error) {
        await page.screenshot({ path: path.join(out, `fail-${id}.png`), fullPage: true }).catch(() => {});
        // Playwright 오류는 셋째 줄에 무엇을 기다렸는지 적혀 있다.
        const reason = stripVTControlCharacters(error.message).split("\n").slice(0, 3).map((line) => line.trim());
        results.push({ id, status: "fail", detail: reason.join(" ") });
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

/** 화면을 사람이 쓰듯 다루는 짧은 이름들. */
function lab(page) {
  const self = {
    page,
    press: (name) => page.getByRole("button", { name, exact: true }).click(),
    option: (number) => page.getByRole("radio", { name: `${number}번 보기` }),
    see: (text) => page.getByText(text).first().waitFor(),
    picked: () => page.getByRole("radio").evaluateAll((all) => all.findIndex((radio) => radio.checked) + 1),
    rows: () => page.locator(".data-table tbody tr").evaluateAll((all) => all.map((row) => Array.from(row.cells, (cell) => cell.textContent))),
    target: async () => Number((await page.locator("legend").textContent()).match(/\d/)[0]),
    shot: (name) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true }),
    agree: () => page.getByRole("checkbox").check(),
    /** 합성 음성을 준비하고 음성 단추를 누른다. */
    say: async (key) => {
      await page.evaluate((data) => window.prepareSpeech(data), key ? speech.audio[key] : null);
      await self.press("음성으로 고르기");
    },
    cameras: () => page.evaluate(() => ({ opened: window.cameras.length, on: window.cameras.filter((track) => track.readyState === "live").length })),
  };
  return self;
}
const expect = (ok, message) => { if (!ok) throw new Error(message); };

await Promise.all([
  group([
    ["INPUT-VOICE-REAL-RECOGNIZER", async (ui) => {
      await ui.agree();
      for (const key of ["second", "third", "first"]) {
        const target = await ui.target();
        await ui.say(key);
        await ui.page.getByText(/을 골랐습니다\. 맞는지/).waitFor();
        expect(await ui.picked() === target, `“${SPEECH[key]}”에 ${await ui.picked()}번을 골랐습니다(목표 ${target}번).`);
        await ui.see(`${target}번을 골랐습니다(음성). 아직 제출하지 않았습니다.`);
        if (key === "second") await ui.shot("voice-selected");
        await ui.press("답안 제출");
        await ui.see(`${target}번으로 제출했습니다.`);
        if (key !== "first") await ui.press("다음 문항");
      }
      const rows = await ui.rows();
      expect(rows.length === 3 && rows.every((row) => row[1] === "음성" && row[3] === row[0]), `기록이 다릅니다: ${JSON.stringify(rows)}`);
      return `목표 → 인식한 말 → 고른 번호: ${rows.map((row) => `${row[0]} → ${row[2]} → ${row[3]} (${row[4]})`).join(", ")}`;
    }],
    ["INPUT-VOICE-SENTENCE", async (ui) => {
      await ui.agree();
      for (const key of ["sentence", "corrected"]) {
        await ui.say(key);
        await ui.page.getByText(/번호를 찾지 못했습니다|을 골랐습니다\. 맞는지/).waitFor();
        expect(await ui.picked() === 0, `“${SPEECH[key]}”에 ${await ui.picked()}번을 골랐습니다.`);
      }
      return `인식한 말: ${(await ui.rows()).map((row) => row[2]).join(" / ")}, 모두 고르지 않음`;
    }],
    ["INPUT-VOICE-NEXT-QUESTION", async (ui) => {
      await ui.agree();
      await ui.say("second");
      await ui.see("듣고 있습니다…");
      await ui.press("다음 문항");
      await ui.page.waitForTimeout(4000); // 끊지 않았다면 결과가 왔을 시간
      expect(await ui.picked() === 0, "지난 문항에서 한 말이 새 문항의 답이 됐습니다.");
      expect((await ui.rows()).length === 0, "지난 문항의 결과가 기록됐습니다.");
      // 인식기가 원래 못 알아들어 조용했던 것이 아님을 확인한다.
      await ui.say("third");
      await ui.page.getByText("3번을 골랐습니다(음성).").waitFor();
      return "듣는 중에 문항을 넘김, 4초 뒤에도 새 문항은 고르지 않은 상태. 새 문항에서 다시 말하면 3번을 고름";
    }],
  ], { init: speakInsteadOfMicrophone, skip: speech.reason }),
  group([
    ["INPUT-VOICE-SILENCE", async (ui) => {
      await ui.agree();
      await ui.say(null);
      await ui.page.getByText(/말소리를 듣지 못했습니다|말을 알아듣지 못했습니다|알아들은 말이 없어/).waitFor();
      expect(await ui.picked() === 0, "소리가 없는데 답을 골랐습니다.");
      const [row] = await ui.rows();
      return `무음 입력, 브라우저가 준 코드 ${row[2]} (${row[4]})`;
    }],
  ], { init: speakInsteadOfMicrophone, skip: speech.reason }),
  group([
    ["INPUT-HAND-REAL-DETECTOR", async (ui) => {
      const outside = [];
      await ui.page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(base).origin, (route) => {
        outside.push(route.request().url());
        return route.abort(); // 화면이 막지 못했더라도 이 검사에서는 내보내지 않는다
      });
      for (const round of [1, 2, 3]) {
        const target = await ui.target();
        showHand(target);
        await ui.press("손으로 고르기");
        await ui.page.getByText(/을 골랐습니다\. 맞는지/).waitFor();
        expect(await ui.picked() === target, `손가락 ${target}개에 ${await ui.picked()}번을 골랐습니다.`);
        await ui.see(`${target}번을 골랐습니다(손). 아직 제출하지 않았습니다.`);
        const { opened, on } = await ui.cameras();
        expect(opened === round && on === 0, `번호를 읽은 뒤 카메라 ${opened}개 중 ${on}개가 켜져 있습니다.`);
        if (round === 1) await ui.shot("hand-selected");
        await ui.press("답안 제출");
        await ui.see(`${target}번으로 제출했습니다.`);
        if (round < 3) await ui.press("다음 문항");
      }
      await ui.page.waitForTimeout(1000); // 인식기를 닫을 때 통계를 보내려 하므로 조금 기다린다
      expect(outside.length === 0, `다른 주소로 요청을 보냈습니다: ${outside.join(", ")}`);
      const rows = await ui.rows();
      expect(rows.length === 3 && rows.every((row) => row[1] === "손" && row[3] === row[0]), `기록이 다릅니다: ${JSON.stringify(rows)}`);
      const blocked = [...new Set(await ui.page.evaluate(() => window.blocked))];
      return `목표 → 읽은 손 → 고른 번호: ${rows.map((row) => `${row[0]} → ${row[2]} → ${row[3]} (${row[4]})`).join(", ")}. `
        + `고를 때마다 카메라가 꺼짐. 다른 주소로 나간 요청 0건, 브라우저가 막은 주소: ${blocked.join(", ") || "없음"}`;
    }],
    ["INPUT-HAND-NOT-SEEN-360", async (ui) => {
      showHand(null);
      await ui.press("손으로 고르기");
      await ui.page.locator("video").waitFor();
      const width = await ui.page.evaluate(() => document.documentElement.scrollWidth);
      expect(width <= 360, `카메라 화면이 보일 때 가로로 ${width}px까지 넘칩니다.`);
      await ui.page.getByText(/10초 동안 번호를 읽지 못해 카메라를 껐습니다/).waitFor();
      const { opened, on } = await ui.cameras();
      expect(opened === 1 && on === 0, `시간이 지난 뒤 카메라 ${opened}개 중 ${on}개가 켜져 있습니다.`);
      expect(await ui.picked() === 0, "손이 없는데 답을 골랐습니다.");
      await ui.option(2).click();
      await ui.press("답안 제출");
      await ui.see("2번으로 제출했습니다.");
      return `손 없는 벽만 보임, 10초 뒤 카메라가 꺼짐. 이어서 클릭으로 고르고 제출함. 360px 창에서 문서 너비 ${width}px`;
    }, { viewport: { width: 360, height: 800 } }],
  ], {
    init: watchCameraAndRequests,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${cameraFile}`],
    skip: noHandFiles,
  }),
  group([
    ["INPUT-MIC-DENIED", async (ui) => {
      await ui.agree();
      await ui.press("음성으로 고르기");
      await ui.see(/사이트 설정에서 마이크를 허용/);
      expect(await ui.picked() === 0, "권한을 거부했는데 답을 골랐습니다.");
      await ui.shot("microphone-denied");
      await ui.option(2).click();
      await ui.press("답안 제출");
      await ui.see("2번으로 제출했습니다.");
      return `브라우저가 준 코드 ${(await ui.rows())[0][2]}, 이어서 클릭으로 고르고 제출함`;
    }],
    ["INPUT-CLICK-AND-KEYBOARD", async (ui) => {
      await ui.option(1).click();
      await ui.see("1번을 골랐습니다(클릭).");
      await ui.page.keyboard.press("ArrowDown");
      await ui.see("2번을 골랐습니다(키보드).");
      expect(await ui.picked() === 2, "키보드로 고른 번호가 다릅니다.");
      return "클릭 1번, 이어서 아래 화살표로 2번";
    }],
    ["INPUT-CAMERA-DENIED", async (ui) => {
      const downloads = [];
      ui.page.on("request", (request) => { if (/\.(wasm|task)$/.test(request.url())) downloads.push(request.url()); });
      await ui.press("손으로 고르기");
      await ui.see(/사이트 설정에서 카메라를 허용/);
      expect(await ui.picked() === 0, "권한을 거부했는데 답을 골랐습니다.");
      expect(downloads.length === 0, "카메라를 쓸 수 없는데 인식 모델을 받았습니다.");
      await ui.shot("camera-denied");
      await ui.option(2).click();
      await ui.press("답안 제출");
      await ui.see("2번으로 제출했습니다.");
      return `브라우저가 준 코드 ${(await ui.rows())[0][2]}, 모델을 받지 않음. 이어서 클릭으로 고르고 제출함`;
    }, { skip: noHandFiles }],
    ["INPUT-HAND-NOT-CONNECTED", async (ui) => {
      await ui.see(/손 인식 도구를 아직 연결하지 않아/);
      expect(await ui.page.getByRole("button", { name: "손으로 고르기" }).count() === 0, "쓸 수 없는 손 단추가 보입니다.");
      return "안내만 보이고 카메라를 켜는 단추가 없음";
    }, { skip: handFiles && "손 인식 파일을 넣고 빌드함" }],
    ["INPUT-LAYOUT-360", async (ui) => {
      await ui.option(2).click();
      const width = await ui.page.evaluate(() => document.documentElement.scrollWidth);
      expect(width <= 360, `가로로 ${width}px까지 넘칩니다.`);
      await ui.shot("layout-360");
      return `360px 창에서 문서 너비 ${width}px`;
    }, { viewport: { width: 360, height: 800 } }],
  ]),
  group([
    ["INPUT-VOICE-UNSUPPORTED", async (ui) => {
      await ui.see(/이 브라우저는 음성 인식을 지원하지 않습니다/);
      await ui.option(3).click();
      await ui.press("답안 제출");
      await ui.see("3번으로 제출했습니다.");
      return "음성 인식 객체를 없앤 상태에서 안내가 보이고 클릭으로 제출함";
    }],
  ], { init: () => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; } }),
]).finally(() => {
  fs.rmSync(cameraDir, { recursive: true, force: true });
  return server.close();
});

const count = (status) => results.filter((result) => result.status === status).length;
const summary = { pass: count("pass"), fail: count("fail"), skipped: count("skipped") };
fs.writeFileSync(path.join(out, "results.json"), `${JSON.stringify({
  sha: git("rev-parse", "HEAD"),
  dirtyFiles: git("status", "--porcelain", "--", "src", "e2e", "package.json").split("\n").filter(Boolean),
  finishedAt: new Date().toISOString(),
  environment: { browser: browserVersion, node: process.version, os: `${os.type()} ${os.release()}`, support },
  input: "합성 음성과 그린 손(실제 마이크·카메라는 쓰지 않음)",
  summary,
  results,
}, null, 2)}\n`);
for (const { id, status, detail } of results) console.log(`${status.padEnd(7)} ${id}: ${detail}`);
console.log(`\npass ${summary.pass} / fail ${summary.fail} / skipped ${summary.skipped}`);
process.exitCode = summary.fail ? 1 : 0;
