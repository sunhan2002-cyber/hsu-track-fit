// 손 입력 실험(/lab/input)에 쓰는 MediaPipe 파일을 받아 src/lab/input/mediapipe에 둔다. 이 폴더는 Git에 올리지 않는다.
// 사용: node scripts/get-hand-files.mjs  (인터넷 필요)
//
// 버전을 바꾸려면 주소와 해시를 함께 바꾼다. 해시가 하나라도 다르면 아무 파일도 두지 않는다.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const LIBRARY = {
  url: "https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.5.0.tgz",
  integrity: "sha512-xO/MMBsBGxJAdFMWOh4B95tPC4sP1p7qIYL3M3Is69r/h7/Vc0dfYAj4+MQRXQDG8TwwPzflgldiH/2FGrX6EQ==",
};
const LIBRARY_FILES = ["vision_bundle.mjs", "wasm/vision_wasm_internal.js", "wasm/vision_wasm_internal.wasm", "LICENSE", "NOTICE"];
const MODEL = {
  url: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  integrity: "sha256-+8KjAIDDxVcJO13fwzRpgTLrNBBEzO4yLM+LzzYHzeE=",
};

async function download({ url, integrity }) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  const [algorithm] = integrity.split("-");
  const actual = `${algorithm}-${createHash(algorithm).update(body).digest("base64")}`;
  if (actual !== integrity) throw new Error(`${url}: 해시가 다릅니다(${actual}).`);
  return body;
}

/** npm 묶음(.tgz)에서 이름이 같은 파일을 꺼낸다. */
function unpack(tgz, names) {
  const tar = gunzipSync(tgz);
  const files = new Map();
  for (let at = 0; tar[at];) {
    const field = (from, to) => tar.toString("latin1", at + from, at + to).split("\0")[0];
    const name = field(0, 100).replace("package/", "");
    const size = parseInt(field(124, 136), 8);
    if (names.includes(name)) files.set(path.basename(name), tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  if (files.size !== names.length) throw new Error(`묶음에 없는 파일이 있습니다. 찾은 파일: ${[...files.keys()].join(", ")}`);
  return files;
}

const [tgz, model] = await Promise.all([download(LIBRARY), download(MODEL)]);
const files = unpack(tgz, LIBRARY_FILES).set("hand_landmarker.task", model);
const folder = fileURLToPath(new URL("../src/lab/input/mediapipe/", import.meta.url));
await fs.mkdir(folder, { recursive: true });
for (const [original, body] of files) {
  const name = path.extname(original) ? original : `${original}.txt`; // LICENSE와 NOTICE
  await fs.writeFile(path.join(folder, name), body);
  console.log(`${(body.length / 1e6).toFixed(1).padStart(5)}MB  ${name}`);
}
console.log(`\n${folder}에 두었습니다. npm run dev나 npm run build를 다시 하면 손 입력이 켜집니다.`);
