// 빌드 결과(dist)를 vite preview로 띄워 직접 경로 접속과 실험 경로 분리를 확인한다.
// 사용: npm run build 후 npm run check:routes  (npm run verify 에 포함)
import { readFile, readdir } from "node:fs/promises";
import { preview } from "vite";

const ROUTES = [
  "/",
  "/mypage",
  "/history",
  "/review",
  "/portfolio",
  "/recommendations",
  "/interests",
  "/roadmap",
  "/explore",
  "/tracks",
  "/consultation",
  "/today",
  "/progress",
  "/documents",
  "/quests",
  "/results",
  "/operations",
  "/materials",
  "/lab",
  "/lab/3d-mirror",
  "/lab/input",
  "/no-such-page",
];
const LAB_MARKER = "data-lab-root";
const dist = new URL("../dist/", import.meta.url);

let failures = 0;
const fail = (message) => {
  failures += 1;
  console.log(`FAIL ${message}`);
};

const server = await preview({ logLevel: "silent" });
try {
  const base = server.resolvedUrls?.local?.[0];
  if (!base) throw new Error("preview 서버 주소를 알 수 없습니다");

  // 1) 직접 경로·새로고침: 모든 경로가 200과 앱 HTML(index.html)을 돌려줘야 한다.
  for (const route of ROUTES) {
    // keep-alive 소켓이 남으면 Windows에서 종료 시 libuv assertion이 날 수 있어 연결을 매번 닫는다.
    const response = await fetch(new URL(route, base), { headers: { connection: "close" } });
    const html = await response.text();
    if (response.status === 200 && html.includes('<div id="root"></div>')) {
      console.log(`OK   ${route} -> ${response.status}`);
    } else {
      fail(`${route} -> ${response.status}`);
    }
  }

  // 2) 실험 경로 분리: 첫 화면이 불러오는 entry 번들에 실험 화면 코드가 없어야 한다.
  const indexHtml = await readFile(new URL("index.html", dist), "utf8");
  const entryName = indexHtml.match(/src="\/assets\/([^"]+\.js)"/)?.[1];
  if (!entryName) {
    fail("dist/index.html 에서 entry 스크립트를 찾지 못함");
  } else {
    const assets = (await readdir(new URL("assets/", dist))).filter((name) => name.endsWith(".js"));
    const withMarker = [];
    for (const name of assets) {
      const code = await readFile(new URL(`assets/${name}`, dist), "utf8");
      if (code.includes(LAB_MARKER)) withMarker.push(name);
    }
    if (withMarker.includes(entryName)) fail(`entry ${entryName} 에 실험 화면 코드가 포함됨`);
    else if (withMarker.length === 0) fail("실험 화면 번들을 찾지 못함");
    else console.log(`OK   실험 화면은 별도 번들(${withMarker.join(", ")}), entry(${entryName})와 분리됨`);
  }
} catch (error) {
  // 예외(빌드 결과 없음 등)도 실패로 집계한다. 그대로 던지면 Windows에서 종료 시 assertion이 날 수 있다.
  fail(`검사 중 예외: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await server.close();
}

console.log(failures === 0 ? "\n경로 검사 통과" : `\n경로 검사 실패 ${failures}건`);
// process.exit()로 강제 종료하지 않고 종료 코드만 정해 둔다(열린 핸들이 정리된 뒤 자연 종료).
process.exitCode = failures === 0 ? 0 : 1;
