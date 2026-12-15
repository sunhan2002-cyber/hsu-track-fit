# 트랙 fit 프런트엔드 (실행골격)

담당: 신기훈 · 작업ID `W1R2-GH-01` · 보고서 [W1R2-GH-01.md](../docs/week-01/submissions/gihoon/v2/W1R2-GH-01.md)

> **상태:** 화면 경로와 공통 틀만 연결된 실행골격입니다. 데이터·서버 연결, 로드맵 편집, 업로드, 문항 기능은 아직 없습니다.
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

- 서버 연결: API 기본 주소, FastAPI 개발 서버 프록시, 세션 처리는 GH-02에서 김재겸과 정한 뒤 넣습니다. 서버가 준비되지 않은 부분은 화면에 "개발용 mock"으로 표시한 adapter만 씁니다.
- 공통 디자인(버튼·카드·색): 김우영 WY-01. 지금 스타일은 경로 확인용 최소 스타일입니다.
- 비밀값: 프런트에는 두지 않습니다. `VITE_`로 시작하는 환경변수는 빌드 결과에 그대로 들어가 공개됩니다.
