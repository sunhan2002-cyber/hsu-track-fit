# 트랙 fit 프런트엔드

담당: 신기훈 · 보고서 [W1R2-GH-01 실행골격](../docs/week-01/submissions/gihoon/v2/W1R2-GH-01.md), [W1-FIX-GH-01 공통 client·세션](../docs/week-01/submissions/gihoon/v2/revision-after-review.md#w1-fix-gh-01), [W1-FIX-GH-02 로드맵·today](../docs/week-01/submissions/gihoon/v2/revision-after-review.md#w1-fix-gh-02), [W1-FIX-GH-03 PDF 업로드·작업 상태](../docs/week-01/submissions/gihoon/v2/revision-after-review.md#w1-fix-gh-03)

> **상태:** 화면 경로·공통 틀, 공통 API client, 가상 학생 세션(시작·복원·전환·만료), 로드맵 편집·점검, 이번 주 할 일, 학습 자료(PDF 업로드·추출 작업 상태)가 실제 API 서버(PR #3)와 연결되어 있습니다. 문항 화면(김우영 PR #4) 연결은 아직 없습니다.
> **도구는 제안 단계입니다.** 프런트 도구는 [DECISIONS](../docs/week-01/DECISIONS.md)에서 아직 미정이고, 아래 구성은 기획 후보(React·TypeScript)로 만든 제안입니다. 폴더 이름 `frontend/`와 `package.json`·`package-lock.json` 소유도 D1 합의 전입니다.

## 실행 방법

필요: Node.js 22.22 이상(확인한 버전 24.15.0, [`.nvmrc`](.nvmrc)), npm.

```bash
cd frontend
npm ci            # package-lock.json 그대로 설치
npm run dev       # 개발 서버 http://localhost:5173
```

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (포트 5173 고정, 사용 중이면 실패) |
| `npm run typecheck` | TypeScript 타입 검사 |
| `npm test` | 경로 테스트 (Vitest + jsdom) |
| `npm run build` | 타입 검사 후 `dist/`에 배포용 빌드 |
| `npm run preview` | `dist/`를 http://localhost:4173 으로 띄움 |
| `npm run check:routes` | `dist/`를 띄워 모든 경로의 직접 접속(200)과 실험 번들 분리를 검사 |
| `npm run verify` | 위 검사 전부 (typecheck → test → build → check:routes) |

## API 서버와 함께 실행

화면은 `/api`로 요청하고, 개발 서버(`npm run dev`, 5173)와 `npm run preview`(4173)는 이를 API 서버로 넘깁니다(Vite 프록시). 화면과 API가 같은 주소로 보여서 세션 쿠키(HttpOnly, `path=/api`)가 그대로 붙고 CORS 설정이 필요 없습니다.

1. API 서버(김재겸, PR #3)를 [server/README](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/w1/jaegyeom/server/server/README.md) 순서대로 띄웁니다. 기본 주소 `http://localhost:8000`.
2. `npm run dev` 후 http://localhost:5173 을 엽니다.
3. API 서버 주소가 다르면 `TRACKFIT_API_TARGET=http://localhost:9000 npm run dev`처럼 지정합니다.

API 서버가 꺼져 있으면 화면은 "API 서버에 연결하지 못했습니다 (HTTP 502)"를 보여 주고 새 세션을 만들지 않습니다.

## 공통 API client·세션 (W1R2-GH-02)

- 서버 요청은 [`src/api/client.ts`](src/api/client.ts)의 `api.request(path, { method, body, signal })`로 보냅니다. 오류는 `ApiError`(`kind`·`status`·`code`·`requestId`)로 오고, 화면 분기는 `code`로 합니다. 호출한 쪽이 취소하면 `ApiError`가 아니라 AbortError가 오니 무시하면 됩니다.
- 학생별 자료는 [`useSessionResource`](src/session/SessionProvider.tsx)로 불러옵니다. 학생이 바뀌거나 전환 중이면 이전 요청을 취소하고, 늦게 온 응답은 버립니다.
- 김우영 `createQuestApi(request)`에는 `createQuestApi(toPathRequest(api))`로 같은 client를 넣을 수 있습니다.
- 세션 규칙: 시작 시 `GET /api/demo/sessions/current`로 복원하고, **401일 때만** 학생을 골라 `POST`로 새 세션을 만듭니다(POST는 항상 새 소유자라 기존 자료를 잃기 때문). 전환은 `PUT`. 세션 종료 API는 서버에 아직 없습니다.
- 세션 범위 표식(GH-R3-01, **제안·재겸 합의 전**): 세션 응답에 비밀이 아닌 `scopeId`가 오면 화면은 그것으로 "같은 범위로 돌아왔는지"를 판단합니다. 없으면 `null`이고 같은 범위인지 모르는 것으로 봅니다. 형식이 틀리면(문자열이 아니거나 빈 값) 계약 위반 오류로 처리합니다. 쿠키·ownerId·토큰 해시는 화면에 오지 않고 읽지도 않습니다.

## 로드맵·이번 주 할 일 (W1R2-GH-03·04)

- 코드는 [`src/roadmap/`](src/roadmap/)에 있습니다. 학점 합계·필수과목·준비량·행동 순서는 **서버(김선한 도메인)가 계산**하고 화면은 표시만 합니다.
- 편집은 편집본([`draft.ts`](src/roadmap/draft.ts))에만 반영하고, 학생이 "변경 확인 → 확인하고 저장"을 눌러야 `PATCH`(전체 items + `expectedVersion`)를 보냅니다. 새 항목은 `itemId` 없이, 기존 항목은 서버 `itemId` 그대로 보내며 `recognitionStatus`는 보내지 않습니다.
- 409 `VERSION_CONFLICT`면 서버 최신본을 보여 주고, 학생이 "서버 최신본에 내 변경 다시 적용"을 고른 뒤 다시 저장합니다. 자동으로 덮어쓰지 않습니다.
- 저장·불러오기에 실패해도 편집본은 남습니다. 점검은 저장된 version 기준이며, 남은 학기·최대 학점은 학생이 입력한 값만 보냅니다.

## 학습 자료 (W1R2-GH-05)

- 코드는 [`src/documents/`](src/documents/)에 있습니다. PDF가 맞는지, 쪽마다 글자가 있는지, 추출 성공·실패는 **서버(김원광 엔진)가 판정**하고 화면은 결과만 보여 줍니다.
- 과목을 고르고 PDF 1개를 올립니다. 브라우저에서는 확장자·빈 파일·10MiB 초과만 먼저 막고, 나머지는 서버 응답(오류 `code`)으로 안내합니다. 상한 값은 [`pdfRules.ts`](src/documents/pdfRules.ts)에 서버 정책 파일 값을 옮겨 적은 것이라 정책이 바뀌면 같이 고쳐야 합니다.
- 업로드 응답(202)의 `jobId`를 2초 간격으로 조회해 `ready`·`failed`를 표시합니다. 조회가 실패하면 자료를 실패로 바꾸지 않고 "상태 다시 확인"을 보여 줍니다. 3분이 지나면 자동 조회를 멈춥니다.
- "다시 시도"는 서버가 `canRetry=true`로 준 실패(TIMEOUT 등)에만 나옵니다. 처리 중에는 새 업로드·삭제를 막습니다(서버도 한 번에 하나만 처리).
- 문항 생성 요청은 추출이 끝난(`ready`) 자료에서 쪽을 골라야만 보낼 수 있습니다. 요청이 접수되면 문항 검수 화면(`/quests?courseId&documentId&jobId`)으로 가는 링크를 보여 줍니다.
- 학습 자료 화면의 요청이 404를 받으면 다른 탭에서 학생이 바뀌었을 수 있어 서버의 현재 학생을 다시 확인합니다.
- 열어 둔 자료는 주소(`/documents?documentId=…`)에 남아 새로고침·다른 화면에서 바로 열 수 있습니다. 그 자료가 현재 학생 것이 아니면 열지 않고 알립니다. 자료 패널에서 "이 자료로 만든 문항 검수하기"로 `/quests?courseId&documentId`에 갑니다.

## 문항·결과 화면 연결 (W1-FIX-GH-04)

문항 검수·풀이·결과 화면과 그 컨트롤러는 **김우영 담당**(`src/features/quests/`)이고, 기훈 쪽은 공통 client·세션을 넣어 주고 다른 화면에서 들어가는 길을 맞춥니다. 아래는 두 쪽이 지키는 약속입니다. 바꿀 때는 두 담당이 합의하고 이 표를 고칩니다.

**주입 순서**: `QuestsPage`·`ResultsPage` → 우영 `QuestSession` → 기훈 `RequireSession`(세션 없음·만료·오류 화면) → 우영 `VerifiedScope` → `createQuestApi(toPathRequest(api), scope.signal, () => isCurrentEpoch(epoch))`.

| 약속 | 내용 |
|---|---|
| 요청 함수 | `toPathRequest(api)`는 우영 컨트롤러의 `(path, signal, method, body)` 순서를 공통 client의 `request(path, { signal, method, body })`로 바꿉니다. 쿠키·`/api` 접두어·응답 대기 상한은 공통 client가 맡습니다. |
| 오류 | 서버 오류는 `ApiError`(`kind`·`status`·`code`·`requestId`·`details`)입니다. 화면 분기는 `code`로 합니다: 409 `VERSION_CONFLICT`(문항 버전 충돌), 422 `QUEST_INVALID`(`details.errors`에 근거·선지 문제, 예: `SOURCE_QUOTE_NOT_FOUND`), 404(다른 학생 자료이거나 없음). |
| 401 | 어느 화면이든 401이면 공통 세션이 "세션 만료"로 바꾸고 학생 선택으로 돌려보냅니다. 우영 화면이 따로 처리하지 않습니다. |
| 취소 | 호출한 쪽이 취소하면 `ApiError`가 아니라 AbortError가 옵니다(`isAbortError`). 오류로 표시하지 않고 버립니다. |
| epoch | 공통 세션은 **범위가 바뀔 때만** `epoch`를 올립니다: 학생이 바뀔 때, 같은 학생이어도 서버 범위 표식 `scopeId`가 바뀔 때(새 소유자), 다른 탭이 새 세션을 시작했다는 신호를 받을 때, 401로 만료될 때. `isCurrentEpoch(epoch)`가 거짓이면 그 응답은 버립니다. `VerifiedScope`는 `[epoch, studentId]`를 key로 써서 범위가 바뀌면 문항·선택·편집·결과·생성 추적을 모두 비우고 새로 그립니다. |
| 서버 재확인 | `revalidateScope(epoch, signal)`은 서버의 현재 세션을 다시 묻고 결과 `ScopeCheck`를 돌려줍니다(GH-R3-01). `same`: 같은 학생·같은 `scopeId` → 편집·선택을 그대로 둬도 됩니다. `changed`: 학생이나 `scopeId`가 바뀜 → 공통 세션이 이미 `epoch`를 올렸습니다. `unverified`: 서버가 `scopeId`를 주지 않아(지금 서버 `0d74bcb`) 같은 범위인지 모름 → 민감한 화면은 지금처럼 다시 불러옵니다. studentId만 같다고 `same`이라 하지 않습니다. 우영 화면이 이 결과를 쓰는 방법은 [인계 패치](../docs/week-01/submissions/gihoon/v2/handover/GH-R3-01-quest-scope.patch)로 제안했습니다(우영 확인 전, 적용하지 않음). |
| 탭 사이 신호 | 시작·전환에 성공하면 `announceSessionChange(kind)`(kind는 `start` 또는 `switch`)가 같은 브라우저의 다른 탭에 신호만 보냅니다(학생·소유자 정보 없음). 공통 세션은 `onSessionChange(listener, { ignoreOwn: true })`로 받아 서버에 다시 묻고, `start`면 학생이 같아도 새 소유자이므로 범위 변경으로 봅니다. listener는 `{ kind }`를 받으며 인자를 쓰지 않는 기존 listener도 그대로 동작합니다. 창을 나란히 띄워 `visibilitychange`가 오지 않을 때도 맞추기 위해서입니다. |
| 화면 주소 | `/quests`: `mode=play`(없으면 검수), `courseId`, `documentId`, `questId`, `jobId`(생성 작업 추적). `/results`: `courseId`, `attemptId`. `/documents`: `documentId`. |
| 들어가는 길 | 이번 주 할 일의 학습 행동 → `/quests?mode=play&courseId=…`(과목 없으면 `mode=play`만). 자료 패널 → `/quests?courseId&documentId`(검수). 생성 요청 접수 → `…&jobId=…`. 풀이 제출 → 우영 화면의 "채점 결과 보기" → `/results?courseId&attemptId`. |
| 선택 이벤트 | 답 고르기는 우영 `contracts.ts`의 `Selection { questId, version, optionId, inputMode }`로 전달하고 `applySelection`이 현재 문항·버전이 아니면 버립니다. 음성·손 입력도 같은 길을 씁니다. 지금은 `/lab/input` 실험에만 있고 실제 풀이 화면에는 연결하지 않았습니다(GH-08). |

- 정답·해설은 풀이 목록 응답(`GET /api/courses/{id}/quests`)에 없습니다. 제출 뒤 결과(`GET /api/attempts/{id}`)에만 옵니다(서버 계약).
- 이 화면들의 검증 실행 기록은 [수정 보고 W1-FIX-GH-04](../docs/week-01/submissions/gihoon/v2/revision-after-review.md#w1-fix-gh-04)에 있습니다.


## 경로

| 경로 | 화면 | 기능 구현 담당 |
|---|---|---|
| `/` | 시작하기 (가상 학생 선택 자리) | 신기훈 GH-02, 김재겸 JG-03 |
| `/roadmap` | 로드맵 | 신기훈 GH-03, 김선한 SH-03·04, 김재겸 JG-04 |
| `/today` | 이번 주 할 일 | 신기훈 GH-04, 김선한 SH-05·06 |
| `/documents` | 학습 자료(PDF 업로드) | 신기훈 GH-05, 김재겸 JG-05, 김원광 WG-02·03 |
| `/quests` | 문항 검수·풀이 | 김우영 WY-03·04·05 (화면·컨트롤러), 신기훈 GH-06 (공통 세션·client 주입, 진입 링크) |
| `/results` | 결과·기록 | 김우영 WY-06 (화면·컨트롤러), 신기훈 GH-07 (공통 세션·client 주입) |
| `/lab`, `/lab/3d-mirror`, `/lab/input` | 실험 경로 | 김우영 WY-08, 신기훈 GH-08 |
| 그 밖 | 404 | — |

경로 문자열은 [`src/app/paths.ts`](src/app/paths.ts)에만 둡니다. 다른 파일에서는 `paths.roadmap`처럼 가져다 씁니다.

## 실제 서버 E2E (GH-R3-03)

[`e2e/run.mjs`](e2e/run.mjs)는 새 임시 DB로 재겸 서버를 띄우고(가짜 모델·고정 시계, [`e2e/fixture_app.py`](e2e/fixture_app.py)), 같은 서버가 이 저장소의 `dist`를 제공하게 한 뒤 시스템 Chrome으로 실제 화면을 조작합니다. 응답을 꾸며 내지 않습니다(저장 1회 네트워크 실패 주입과 실제 응답 지연만 씀). 실제 OpenAI는 부르지 않습니다.

```bash
# 서버 저장소(server/app.py가 있는 폴더)와 그 의존성을 설치한 python이 필요합니다. Chrome은 설치된 것을 씁니다.
npm run e2e -- --server-root ../../hsu-track-fit-server --python ../../venv/bin/python
# 같은 저장소에 server/가 함께 있으면 --server-root를 생략할 수 있습니다.
```

- 옵션: `--chrome <경로>`(없으면 설치된 Chrome), `--out <폴더>`(기본 `e2e/out/<시각>`, Git 제외), `--skip-build`, `--headed`, `--keep-data`, `--only ID,ID`, `--clock <ISO>`. 환경 변수 `TRACKFIT_E2E_SERVER_ROOT`·`_PYTHON`·`_CHROME`·`_OUT`도 받습니다.
- 결과: `results.json`(검사별 pass/fail·근거·SHA·버전), `server.log`, 실패 화면 PNG. 로컬 절대 경로는 `<repo>`·`<tmp>` 같은 표시어로 바꿔 기록합니다. 쿠키·토큰은 기록하지 않습니다.
- 종료 코드: 검사 하나라도 실패하면 1, 빌드·서버 시작 같은 준비 실패는 2. 끝나면 서버 프로세스 트리·브라우저를 닫고 임시 DB를 지웁니다.
- `--prototype-scope-marker`: GH-R3-01 제안 계약(세션 응답의 `scopeId`) 시연용입니다. 서버 코드는 그대로 두고 fixture가 세션 응답에만 표식을 덧붙입니다. **재겸 서버 구현이 아니며** 기본 실행·완료 판정에 쓰지 않습니다.
- 검사 목록과 최근 결과: [GH-R3 보고](../docs/week-01/submissions/gihoon/v2/revision-20261218.md#gh-r3-03).

## 실험 경로 분리

- `/lab` 아래 화면은 [`src/lab/`](src/lab/)에 두고 동적 import로만 불러옵니다. 빌드하면 첫 화면 번들과 다른 파일(`LabPages-*.js`)이 되고, `/lab`에 들어갈 때만 내려받습니다. `npm run check:routes`가 이를 검사합니다.
- 실험 모듈을 불러오지 못하면 오류가 실험 자리에만 표시되고 메뉴와 본 흐름은 그대로 동작합니다(테스트 있음).
- 빌드할 때 `VITE_ENABLE_LAB=false`로 두면 실험 메뉴가 사라지고 `/lab`은 404가 됩니다. 기본은 표시입니다.
- 실험 기능(카메라·3D·손·음성)을 넣을 때도 `src/lab/` 밖의 본 흐름 파일에서 직접 import하지 않습니다.
- `/lab/input`은 말이나 손으로 번호를 고르는 실험입니다. 고르기만 하고 제출은 단추로 합니다. 결과와 남은 일: [손·음성 입력 실험 보고](../docs/week-01/submissions/gihoon/v2/independent-now/gihoon-input-experiment.md).
- 손으로 고르기는 인식 파일(22MB)을 받아야 켜집니다. `node scripts/get-hand-files.mjs`를 한 번 실행한 뒤 `npm run dev`나 `npm run build`를 하세요. 파일은 Git에 올리지 않으며, 없으면 화면에 안내만 나옵니다. 손을 처음 쓸 때 개발 서버 창에 source map 경고가 나와도 동작에는 영향이 없습니다.
- 손을 쓰면 그 탭에서는 새로 고칠 때까지 다른 주소로 가는 요청이 막힙니다. MediaPipe가 사용 통계를 구글로 보내지 못하게 하기 위해서입니다. 화면이 외부 주소를 직접 부르게 되면 [`handLandmarker.ts`](src/lab/input/handLandmarker.ts)의 정책도 함께 고쳐야 합니다.
- 이 실험은 빌드한 뒤 `node e2e/lab-input.mjs`로 설치된 Chrome에서 확인합니다. 실제 마이크와 카메라는 열지 않습니다. 음성은 Windows 합성 음성을 Chrome의 음성 인식 서버로 보내므로 인터넷이 필요하고, 손은 그린 손을 가짜 카메라에 넣습니다.

## 배포할 때 알아야 할 것 (미검증)

이 앱은 주소창 경로를 브라우저에서 처리하는 SPA입니다. 배포 호스트가 **없는 파일 경로 요청에 `index.html`을 돌려주도록(SPA fallback)** 설정되어야 `/roadmap` 같은 경로에서 새로고침해도 404가 나지 않습니다. `vite preview`는 이 동작을 하므로 로컬 검사는 통과하지만, 실제 배포 호스트(ADR-DEPLOY 미정)에서는 아직 확인하지 않았습니다.

## 아직 없는 것

- 실제 문항 생성(OpenAI 호출)은 키·비용 승인이 없어 확인하지 않았습니다. 문항 흐름은 서버의 가짜 모델로만 끝까지 돌려 봤습니다(W1-FIX-GH-04 보고 참고). 서버가 준비되지 않은 부분이 생기면 화면에 "개발용 mock"으로 표시한 adapter만 씁니다.
- 실제 풀이 화면의 음성·손 입력: GH-08(연결 방법 결정 전). 통합 배포·HTTPS·실모델: GH-R3-04. E2E 러너의 CI 연결: 재겸 CI에 제안(합의 전).
- 공통 디자인(버튼·카드·색): 김우영 WY-01. 지금 스타일은 경로 확인용 최소 스타일입니다.
- 비밀값: 프런트에는 두지 않습니다. `VITE_`로 시작하는 환경변수는 빌드 결과에 그대로 들어가 공개됩니다.
