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

## 경로

| 경로 | 화면 | 기능 구현 담당 |
|---|---|---|
| `/` | 시작하기 (가상 학생 선택 자리) | 신기훈 GH-02, 김재겸 JG-03 |
| `/roadmap` | 로드맵 | 신기훈 GH-03, 김선한 SH-03·04, 김재겸 JG-04 |
| `/today` | 이번 주 할 일 | 신기훈 GH-04, 김선한 SH-05·06 |
| `/documents` | 학습 자료(PDF 업로드) | 신기훈 GH-05, 김재겸 JG-05, 김원광 WG-02·03 |
| `/quests` | 문항 검수·풀이 | 김우영 WY-03·04·05, 신기훈 GH-06 |
| `/results` | 결과·기록 | 김우영 WY-06, 신기훈 GH-07 |
| `/lab`, `/lab/3d-mirror`, `/lab/input` | 실험 경로 | 김우영 WY-08, 신기훈 GH-08 |
| 그 밖 | 404 | — |

경로 문자열은 [`src/app/paths.ts`](src/app/paths.ts)에만 둡니다. 다른 파일에서는 `paths.roadmap`처럼 가져다 씁니다.

## 실험 경로 분리

- `/lab` 아래 화면은 [`src/lab/`](src/lab/)에 두고 동적 import로만 불러옵니다. 빌드하면 첫 화면 번들과 다른 파일(`LabPages-*.js`)이 되고, `/lab`에 들어갈 때만 내려받습니다. `npm run check:routes`가 이를 검사합니다.
- 실험 모듈을 불러오지 못하면 오류가 실험 자리에만 표시되고 메뉴와 본 흐름은 그대로 동작합니다(테스트 있음).
- 빌드할 때 `VITE_ENABLE_LAB=false`로 두면 실험 메뉴가 사라지고 `/lab`은 404가 됩니다. 기본은 표시입니다.
- 실험 기능(카메라·3D·손·음성)을 넣을 때도 `src/lab/` 밖의 본 흐름 파일에서 직접 import하지 않습니다.

## 배포할 때 알아야 할 것 (미검증)

이 앱은 주소창 경로를 브라우저에서 처리하는 SPA입니다. 배포 호스트가 **없는 파일 경로 요청에 `index.html`을 돌려주도록(SPA fallback)** 설정되어야 `/roadmap` 같은 경로에서 새로고침해도 404가 나지 않습니다. `vite preview`는 이 동작을 하므로 로컬 검사는 통과하지만, 실제 배포 호스트(ADR-DEPLOY 미정)에서는 아직 확인하지 않았습니다.

## 아직 없는 것

- 화면 기능: 문항·결과 화면은 김우영 PR #4와 연결 전입니다(W1-FIX-GH-04). 실제 문항 생성(OpenAI 호출)은 키·비용 승인이 없어 확인하지 않았습니다. 서버가 준비되지 않은 부분이 생기면 화면에 "개발용 mock"으로 표시한 adapter만 씁니다.
- 공통 디자인(버튼·카드·색): 김우영 WY-01. 지금 스타일은 경로 확인용 최소 스타일입니다.
- 비밀값: 프런트에는 두지 않습니다. `VITE_`로 시작하는 환경변수는 빌드 결과에 그대로 들어가 공개됩니다.
