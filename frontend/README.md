# 트랙 fit 프런트엔드

담당: 신기훈 · 보고서 [W1R2-GH-01 실행골격](../docs/week-01/submissions/gihoon/v2/W1R2-GH-01.md), [W1-FIX-GH-01 공통 client·세션](../docs/week-01/submissions/gihoon/v2/revision-after-review.md#w1-fix-gh-01), [W1-FIX-GH-02 로드맵·today](../docs/week-01/submissions/gihoon/v2/revision-after-review.md#w1-fix-gh-02), [W1-FIX-GH-03 PDF 업로드·작업 상태](../docs/week-01/submissions/gihoon/v2/revision-after-review.md#w1-fix-gh-03), [W2-GH 이력·계획·추천 승인·E2E](../docs/week-02/submissions/gihoon/verification.md)

> **상태:** 1주차 통합본에서 세션, 로드맵, 이번 주 할 일, 학습 자료, 문항 검수·풀이·결과가 실제 API 서버와 연결되어 있습니다. 2주차에 내 이력, 추천 승인, 졸업 점검을 더했습니다. 이 화면들은 김재겸의 `week2-v1` 서버([PR #8](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/8), 병합 전)에 연결됩니다. **그 기능이 없는 서버에서는** 저장 단추 대신 안내를 보이거나 해당 구역을 숨기고, 저장하는 척하지 않습니다. 과목 추천 엔진(김원광)은 아직 연결되지 않았습니다.
> **도구는 제안 단계입니다.** 프런트 도구는 [DECISIONS](../docs/week-01/DECISIONS.md)에서 아직 미정이고, 아래 구성은 기획 후보(React·TypeScript)로 만든 제안입니다. 폴더 이름 `frontend/`와 `package.json`·`package-lock.json` 소유도 D1 합의 전입니다.

## 실행 방법

필요: Node.js 22.22 이상(확인한 버전 24.15.0, [`.nvmrc`](.nvmrc)), npm. **Windows에서는 24.16.0 이상을 권합니다.** 24.15.0에는 TCP 연결 중 드물게 스스로 종료하는 [결함](https://github.com/libuv/libuv/pull/5107)이 있어, E2E가 결과 파일 없이 끊길 수 있습니다(종료 코드 `3221226505`, Git Bash에서는 `127`).

```bash
cd frontend
npm ci            # package-lock.json 그대로 설치
npm run dev       # 개발 서버 http://localhost:5173
```

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (포트 5173 고정, 사용 중이면 실패) |
| `npm run typecheck` | TypeScript 타입 검사 |
| `npm test` | 화면·로직 테스트 (Vitest + jsdom, 가짜 서버 응답) |
| `npm run build` | 타입 검사 후 `dist/`에 배포용 빌드 |
| `npm run preview` | `dist/`를 http://localhost:4173 으로 띄움 |
| `npm run check:routes` | `dist/`를 띄워 모든 경로의 직접 접속(200)과 실험 번들 분리를 검사 |
| `npm run verify` | 위 검사 전부 (typecheck → test → build → check:routes) |

## API 서버와 함께 실행

화면은 `/api`로 요청하고, 개발 서버(`npm run dev`, 5173)와 `npm run preview`(4173)는 이를 API 서버로 넘깁니다(Vite 프록시). 화면과 API가 같은 주소로 보여서 세션 쿠키(HttpOnly, `path=/api`)가 그대로 붙고 CORS 설정이 필요 없습니다.

1. API 서버(김재겸)를 [server/README](../server/README.md) 순서대로 띄웁니다. 기본 주소 `http://localhost:8000`.
2. `npm run dev` 후 http://localhost:5173 을 엽니다.
3. API 서버 주소가 다르면 `TRACKFIT_API_TARGET=http://localhost:9000 npm run dev`처럼 지정합니다.

API 서버가 꺼져 있으면 화면은 "API 서버에 연결하지 못했습니다 (HTTP 502)"를 보여 주고 새 세션을 만들지 않습니다.

## 공통 API client·세션 (W1R2-GH-02)

- 서버 요청은 [`src/api/client.ts`](src/api/client.ts)의 `api.request(path, { method, body, signal })`로 보냅니다. 오류는 `ApiError`(`kind`·`status`·`code`·`requestId`)로 오고, 화면 분기는 `code`로 합니다. 호출한 쪽이 취소하면 `ApiError`가 아니라 AbortError가 오니 무시하면 됩니다.
- 학생별 자료는 [`useSessionResource`](src/session/SessionProvider.tsx)로 불러옵니다. 학생이 바뀌거나 전환 중이면 이전 요청을 취소하고, 늦게 온 응답은 버립니다.
- 김우영 `createQuestApi(request)`에는 `createQuestApi(toPathRequest(api))`로 같은 client를 넣을 수 있습니다.
- 세션 규칙: 시작 시 `GET /api/demo/sessions/current`로 복원하고, **401일 때만** 학생을 골라 `POST`로 새 세션을 만듭니다(POST는 항상 새 소유자라 기존 자료를 잃기 때문). 전환은 `PUT`. 세션 종료 API는 서버에 아직 없습니다.
- 세션 범위 표식(GH-R3-01): 화면은 세션 응답의 비밀이 아닌 `scopeId`로 "같은 범위로 돌아왔는지"를 판단합니다([서버 계약](../docs/contracts/week1-v1/README.md)). 없으면 `null`이고 같은 범위인지 모르는 것으로 봅니다. 형식이 틀리면(문자열이 아니거나 빈 값) 계약 위반 오류로 처리합니다. 쿠키·ownerId·토큰 해시는 화면에 오지 않고 읽지도 않습니다.

## 로드맵·이번 주 할 일 (W1R2-GH-03·04)

- 코드는 [`src/roadmap/`](src/roadmap/)에 있습니다. 학점 합계·필수과목·준비량·행동 순서는 **서버(김선한 도메인)가 계산**하고 화면은 표시만 합니다.
- 편집은 편집본([`draft.ts`](src/roadmap/draft.ts))에만 반영하고, 학생이 "변경 확인 → 확인하고 저장"을 눌러야 `PATCH`(전체 items + `expectedVersion`)를 보냅니다. 새 항목은 `itemId` 없이, 기존 항목은 서버 `itemId` 그대로 보내며 `recognitionStatus`는 보내지 않습니다.
- 409 `VERSION_CONFLICT`면 서버 최신본을 보여 주고, 학생이 "서버 최신본에 내 변경 다시 적용"을 고른 뒤 다시 저장합니다. 자동으로 덮어쓰지 않습니다.
- 저장·불러오기에 실패해도 편집본은 남습니다. 점검은 저장된 version 기준이며, 남은 학기·최대 학점은 학생이 입력한 값만 보냅니다.
- 새로 넣거나 고친 학기는 **2027-1부터**, `YYYY-1`·`YYYY-2`만 받습니다([`terms.ts`](src/roadmap/terms.ts), W2-GH-02). 학기별 보기는 주소(`?term=2027-2`)에 남아 새로고침해도 같습니다.
- 개설 여부는 저장하지 않고 볼 때마다 과목 자료에서 읽습니다([`offering.ts`](src/roadmap/offering.ts)). 계획한 학기의 공식 근거가 있을 때만 "개설 확인"이고, 2026-2 같은 지난 개설은 참고로만 적습니다.
- 비교과·교외 활동 계획은 과목과 같은 version으로 한 번에 저장합니다. 서버의 로드맵 응답에 `activities`가 있을 때만 편집할 수 있고, 없으면 안내 문구가 나옵니다.
- **졸업 점검**([`GraduationSection.tsx`](src/roadmap/GraduationSection.tsx))은 `GET /api/graduation` 결과를 그대로 보여 줍니다. 확정 잔여와 예상 잔여는 다른 칸에 적고, 서버가 `null`로 준 값은 0이 아니라 "확인 필요"로 적습니다. 계산한 항목을 모두 충족해도 "졸업 가능"이라고 하지 않습니다. 이 조회가 없는 서버에서는 구역이 나오지 않습니다.
- 저장 1회 보장, 늦은 응답 버리기, 409 처리는 [`useGuardedSave`](src/session/useGuardedSave.ts) 하나를 로드맵·이력·추천 승인이 함께 씁니다. 저장하지 않은 편집이 있으면 [`UnsavedGuard`](src/components/UnsavedGuard.tsx)가 다른 메뉴로 가기 전에 묻습니다.

## 내 이력 (W2-GH-01)

- 코드는 [`src/history/`](src/history/)에 있습니다. 과목, 활동·자격증·포트폴리오, 관심·목표를 직접 적거나 CSV로 가져와 한 편집본에 모으고, 확인한 뒤 한 번에 저장합니다. 모두 비워 두어도 추천과 로드맵을 시작할 수 있습니다.
- CSV는 **브라우저에서만** 읽습니다. 필요한 열은 학기, 과목코드, 과목명, 학점, 이수구분, 트랙, 상태이고(예: [합성 표본](../fixtures/week-02/gihoon-history.csv)), 다른 열은 읽지 않고 이름만 알려 줍니다. 틀린 행은 미리보기에서 고칠 수 있고, 취소하면 아무것도 바뀌지 않습니다.
- 인정 여부·학점 합계·졸업 판정은 하지 않습니다. 역량도 학생이 직접 고른 것만 추천 근거로 넘깁니다.
- 저장은 `PATCH /api/history`에 이력 전체와 `expectedVersion`, 지금 학생의 `studentId`를 보냅니다. 서버에 `/api/history`가 없으면(404) 저장 단추 대신 안내가 나옵니다. API 계약은 [PR #8](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/8)의 `docs/contracts/week2-v1`이고, CSV 양식과 화면이 지키는 약속은 [인계 문서](../docs/week-02/submissions/gihoon/handover/server-contract.md)에 있습니다.

## 추천 승인 (W2-GH-03)

- 코드는 [`src/approval/`](src/approval/)에 있습니다. 후보를 고르는 화면은 **김우영** `Recommendations`(`src/features/recommendations/`)를 그대로 쓰고, 확인한 미리보기(`onConfirmPreview`)를 받아 승인 절차를 붙입니다.
- 과목 후보와 졸업 잔여는 **지금 학생으로 서버에 조회한 결과뿐**입니다([`recommendationsApi.ts`](src/approval/recommendationsApi.ts), `GET /api/recommendations`). 엔진이 연결되기 전에는 졸업 규칙이 고른 필수 과목만 나옵니다. 화면을 확인하려고 "합성 표본 과목도 보기"를 켰을 때만 김우영 표본을 더하며, 엔진이 답하거나 실패한 상태에서는 켤 수 없습니다.
- 승인 화면을 열 때와 승인할 때 서버의 현재 학생을 다시 확인하고, 방금 받은 최신 로드맵과 비교합니다. 승인 전에는 저장 요청이 없고, 승인하면 고른 것만 `PATCH` 한 번으로 보냅니다. 409면 다시 비교하고 다시 승인받습니다. 추천의 근거가 된 이력 version(`expectedHistoryVersion`)도 함께 보내서, 그 사이 이력이 바뀌었으면(409 `HISTORY_CHANGED`) 저장하지 않고 추천부터 다시 받습니다.
- 저장할 수 없는 항목(과목 목록에 없는 과목, 이미 있는 계획, 마감된 비교과 등)은 이유를 적고 빼 둡니다.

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
| 서버 재확인 | `revalidateScope(epoch, signal)`은 서버의 현재 세션을 다시 묻고 결과 `ScopeCheck`를 돌려줍니다(GH-R3-01). `same`: 같은 학생·같은 `scopeId` → 편집·선택을 그대로 둬도 됩니다. `changed`: 학생이나 `scopeId`가 바뀜 → 공통 세션이 이미 `epoch`를 올렸습니다. `unverified`: 서버가 `scopeId`를 주지 않아 같은 범위인지 모름 → 민감한 화면은 다시 불러옵니다. studentId만 같다고 `same`이라 하지 않습니다. 우영 문항 화면과 추천 승인 화면이 이 결과를 씁니다. |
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
| `/history` | 내 이력 (직접 입력·CSV 가져오기) | 신기훈 W2-GH-01, 김재겸 W2-JG-02 (저장, PR #8) |
| `/recommendations` | 추천과 승인 | 김우영 W2-WY-03 (후보 화면), 신기훈 W2-GH-03 (서버 조회·승인·저장), 김재겸 W2-JG-03 (추천 API, PR #8), 김원광 W2-WG-04 (과목 추천 엔진, 아직 없음) |
| `/roadmap` | 로드맵과 졸업 점검 | 신기훈 GH-03·W2-GH-02, 김선한 SH-03·04·W2-SH-02 (졸업 규칙), 김재겸 JG-04·W2-JG-03 (졸업 API, PR #8) |
| `/today` | 이번 주 할 일 | 신기훈 GH-04, 김선한 SH-05·06 |
| `/documents` | 학습 자료(PDF 업로드) | 신기훈 GH-05, 김재겸 JG-05, 김원광 WG-02·03 |
| `/quests` | 문항 검수·풀이 | 김우영 WY-03·04·05 (화면·컨트롤러), 신기훈 GH-06 (공통 세션·client 주입, 진입 링크) |
| `/results` | 결과·기록 | 김우영 WY-06 (화면·컨트롤러), 신기훈 GH-07 (공통 세션·client 주입) |
| `/lab`, `/lab/3d-mirror`, `/lab/input` | 실험 경로 | 김우영 WY-08, 신기훈 GH-08 |
| 그 밖 | 404 | — |

경로 문자열은 [`src/app/paths.ts`](src/app/paths.ts)에만 둡니다. 다른 파일에서는 `paths.roadmap`처럼 가져다 씁니다.

## 실제 서버 E2E (GH-R3-03, W2-GH-04)

[`e2e/run.mjs`](e2e/run.mjs)는 새 임시 DB로 재겸 서버를 띄우고(가짜 모델·고정 시계, [`e2e/fixture_app.py`](e2e/fixture_app.py)), 같은 서버가 이 저장소의 `dist`를 제공하게 한 뒤 시스템 Chrome으로 실제 화면을 조작합니다. 응답을 꾸며 내지 않습니다(저장 1회 네트워크 실패 주입과 실제 응답 지연만 씀). 실제 OpenAI는 부르지 않습니다.

| `--flow` | 내용 |
|---|---|
| `week1` | 세션 → 로드맵 → PDF 업로드 → 문항 검수 → 풀이 → 결과, 서버 재시작, 학생·소유자 격리 |
| `week2` | [`week2.mjs`](e2e/week2.mjs): 목표 없는 학생의 직접 입력, 합성 CSV 가져오기, 학적이 불명확한 예외 학생, 서버가 준 실제 후보의 승인, 이력 보호, 공식 규칙의 승인된 면제, 추천 엔진이 답할 때(원광 엔진·대역)와 실패할 때(대역), 그 상태의 PDF 흐름, 360px 에뮬레이션 |
| (생략) | 둘 다 차례로 |

```bash
# requirements-server-dev.txt를 설치한 python이 필요합니다. Chrome은 설치된 것을 씁니다.
npm run e2e -- --python <venv의 python>
# 다른 폴더의 서버로 돌리려면 --server-root <server/app.py가 있는 폴더>를 더합니다. PR #8이 병합되기 전에는 그 브랜치의 폴더를 줍니다.
```

- 옵션: `--chrome <경로>`(없으면 설치된 Chrome), `--out <폴더>`(기본 `e2e/out/<시각>`, Git 제외), `--skip-build`, `--headed`, `--keep-data`, `--only ID,ID`, `--clock <ISO>`. 환경 변수 `TRACKFIT_E2E_SERVER_ROOT`·`_PYTHON`·`_CHROME`·`_OUT`도 받습니다.
- **skipped는 통과가 아닙니다.** 서버에 `week2-v1` 기능(이력·비교과 저장, 졸업 점검, 추천 조회)이 없어 실행하지 못한 검사이며 이유를 함께 적습니다. 있는지는 `/api/health`의 migration 목록으로 판단합니다.
- **추천 엔진:** 서버가 정한 엔진 자리에 [`fixture_app.py`](e2e/fixture_app.py)가 넣고 서버를 다시 띄워 확인합니다. 서버 폴더에 원광 엔진(`trackfit_courses`)이 있으면 그대로 연결해 확인하고, 없으면 그 검사는 skipped입니다. 대역 `stand_in`(정해 둔 답)과 `fail`(`TimeoutError`)은 원광 엔진·실제 AI의 결과가 아닙니다.
- `SYN-STU-E2E-*` 다섯 명은 [`seed_students.py`](e2e/seed_students.py)가 임시 DB에만 넣는 지어낸 학적입니다. 공식 졸업 규칙을 확인하는 세 명은 가상 표시를 껐지만 실제 학생 기록이 아닙니다.
- 결과: `results.json`(검사별 pass/fail/skipped·근거·SHA·버전), `server.log`, 실패 화면 PNG. 로컬 절대 경로는 `<repo>`·`<tmp>` 같은 표시어로 바꿔 기록합니다. 쿠키·토큰은 기록하지 않습니다.
- 종료 코드: 검사 하나라도 실패하면 1, 빌드·서버 시작 같은 준비 실패는 2. `results.json`이 없으면 통과가 아닙니다. 끝나면 서버 프로세스 트리·브라우저를 닫고 임시 DB를 지웁니다. 지우지 못하면 폴더 이름을 알리고, 검사 결과는 그대로 남깁니다.
- `--prototype-scope-marker`: `scopeId`가 없던 1주차 서버(`0d74bcb`)용 시제품입니다. 지금 서버는 `scopeId`를 직접 주므로 쓰지 않습니다.
- 검사 목록과 최근 결과: [1주차 GH-R3 보고](../docs/week-01/submissions/gihoon/v2/revision-20261218.md#gh-r3-03), [2주차 보고](../docs/week-02/submissions/gihoon/verification.md).

## 실험 경로 분리

- `/lab` 아래 화면은 [`src/lab/`](src/lab/)에 두고 동적 import로만 불러옵니다. 빌드하면 첫 화면 번들과 다른 파일(`LabPages-*.js`)이 되고, `/lab`에 들어갈 때만 내려받습니다. `npm run check:routes`가 이를 검사합니다.
- 실험 모듈을 불러오지 못하면 오류가 실험 자리에만 표시되고 메뉴와 본 흐름은 그대로 동작합니다(테스트 있음).
- 빌드할 때 `VITE_ENABLE_LAB=false`로 두면 실험 메뉴가 사라지고 `/lab`은 404가 됩니다. 기본은 표시이고, 배포 이미지(`Dockerfile`)는 꺼서 빌드합니다.
- 실험 기능(카메라·3D·손·음성)을 넣을 때도 `src/lab/` 밖의 본 흐름 파일에서 직접 import하지 않습니다.
- `/lab/input`은 말이나 손으로 번호를 고르는 실험입니다. 고르기만 하고 제출은 단추로 합니다. 결과와 남은 일: [손·음성 입력 실험 보고](../docs/week-01/submissions/gihoon/v2/independent-now/gihoon-input-experiment.md).
- 손으로 고르기는 인식 파일(22MB)을 받아야 켜집니다. `node scripts/get-hand-files.mjs`를 한 번 실행한 뒤 `npm run dev`나 `npm run build`를 하세요. 파일은 Git에 올리지 않으며, 없으면 화면에 안내만 나옵니다. 손을 처음 쓸 때 개발 서버 창에 source map 경고가 나와도 동작에는 영향이 없습니다.
- 손을 쓰면 그 탭에서는 새로 고칠 때까지 다른 주소로 가는 요청이 막힙니다. MediaPipe가 사용 통계를 구글로 보내지 못하게 하기 위해서입니다. 화면이 외부 주소를 직접 부르게 되면 [`handLandmarker.ts`](src/lab/input/handLandmarker.ts)의 정책도 함께 고쳐야 합니다.
- 이 실험은 빌드한 뒤 `node e2e/lab-input.mjs`로 설치된 Chrome에서 확인합니다. 실제 마이크와 카메라는 열지 않습니다. 음성은 Windows 합성 음성을 Chrome의 음성 인식 서버로 보내므로 인터넷이 필요하고, 손은 그린 손을 가짜 카메라에 넣습니다.

## 배포할 때 알아야 할 것

이 앱은 주소창 경로를 브라우저에서 처리하는 SPA입니다. 배포 호스트가 **없는 파일 경로 요청에 `index.html`을 돌려주도록(SPA fallback)** 설정되어야 `/roadmap` 같은 경로에서 새로고침해도 404가 나지 않습니다. 1주차 HTTPS 배포본에서는 팀장이 직접 경로 5개를 확인했습니다([기록](../docs/week-01/https-verification-20261219/README.md)). 2주차에 더한 `/history`·`/recommendations`는 배포본에서 아직 확인하지 않았습니다.

## 아직 없는 것

- 이 폴더의 테스트와 E2E는 실제 OpenAI를 부르지 않습니다(서버의 가짜 모델). 실제 생성은 위 1주차 HTTPS 배포본 기록에만 있습니다.
- 과목 추천 엔진(원광 W2-WG-02·04)은 아직 병합되지 않았습니다. 그 전의 서버가 주는 과목 후보는 졸업 규칙이 고른 필수 과목이고, AI 설명(W2-WG-03)은 연결 전입니다. 비교과·진로 후보는 김우영의 자료입니다.
- 이력·비교과 저장, 졸업 점검, 추천 조회는 PR #8이 병합되기 전의 main에는 없습니다. 실제 학교 과목의 개설·졸업 자료는 저장소에 없고, E2E는 합성 자료만 씁니다.
- 실제 풀이 화면의 음성·손 입력: GH-08(연결 방법 결정 전).
- 비밀값: 프런트에는 두지 않습니다. `VITE_`로 시작하는 환경변수는 빌드 결과에 그대로 들어가 공개됩니다.
