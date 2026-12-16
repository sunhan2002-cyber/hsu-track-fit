# 신기훈 — 1주차 숙제검사 후 수정 보고

기준 문서: main `d3c1d1e`의 [기훈 AI 수정지시](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/d3c1d1e/%EC%88%99%EC%A0%9C%EA%B2%80%EC%82%AC-%EB%AF%B8%EC%99%84%EB%A3%8C%ED%95%AD%EB%AA%A9/%EA%B8%B0%ED%9B%88_AI_%EC%88%98%EC%A0%95%EC%A7%80%EC%8B%9C.md). 수정 항목 W1-FIX-GH-01~06 중 이 보고서에 적은 항목만 작업했다. 나머지는 **미착수**다.

| 수정 항목 | 원과제 | 상태 |
|---|---|---|
| [W1-FIX-GH-01](#w1-fix-gh-01) 공통 client·가상학생 세션 | W1R2-GH-02 (GH-07의 세션 복원 부분) | 자체 판정 완료 — 아래 근거, 팀장 판정 전 |
| W1-FIX-GH-02 로드맵 편집·점검·today | GH-03·04·07 | 미착수 |
| W1-FIX-GH-03 PDF 업로드·작업 상태 | GH-05 | 미착수 |
| W1-FIX-GH-04 우영 퀴즈 컨트롤러 연결 | GH-06·07 | 미착수 |
| W1-FIX-GH-05 공통선택·키보드·장비 실험 | GH-08 | 미착수 |
| W1-FIX-GH-06 실제 브라우저 E2E·통합 배포 | GH-01·09·10 | 미착수 |

## W1-FIX-GH-01

- 담당 / 작업ID: 신기훈 / W1-FIX-GH-01 (원과제 `W1R2-GH-02`, `W1R2-GH-07` 중 세션 복원)
- 브랜치·커밋: `w1/gihoon/app-skeleton`(PR #2), 구현 커밋 `894d4c9` (`894d4c9a89e7589ac5fb94261da0809bc0098c37`). 기준 `61a0c24`(PR #2의 GH-01) 위 작업
- 연결한 서버: 김재겸 PR #3 `0d74bcb3f96007e7f22fa7009469051fa0bd7d0b`(main 미병합). 경로·오류 형식은 그 브랜치의 `docs/contracts/week1-v1`과 실제 응답으로 확인했다.
- 변경 파일:
  - 신규: `frontend/src/api/client.ts`, `frontend/src/session/{sessionApi.ts, SessionProvider.tsx, StudentPicker.tsx, CurrentStudent.tsx, SessionBadge.tsx, studentText.ts}`, `frontend/src/components/ErrorNotice.tsx`, `frontend/src/test/fakeServer.ts`, 테스트 2개(`api/client.test.ts`, `session/session.test.tsx`)
  - 수정: `frontend/src/pages/HomePage.tsx`(placeholder → 세션 화면), `frontend/src/app/router.tsx`(SessionProvider·client 주입), `AppLayout.tsx`(머리글 세션 표시·배너 문구), `vite.config.ts`(`/api` 프록시), `styles.css`, `router.test.tsx`, `frontend/README.md`
  - 다른 담당 파일(우영 `features/quests/*`, 서버, PDF 엔진)은 수정하지 않았다.

### 구현 내용

- **공통 client** `api.request(path, {method, body, signal})`
  - `credentials: "include"`, `cache: "no-store"`, 15초 시간 초과.
  - 실패는 모두 `ApiError{kind, status, code, message, requestId, details}`로 던진다.
    - 서버 오류 본문 `{code, message, requestId, details}`는 그대로 옮긴다.
    - 계약 형식이 아닌 오류는 `HTTP_<status>`. 502~504는 "API 서버에 연결하지 못했습니다"로 표시한다.
    - 연결 실패는 `NETWORK_ERROR`, 시간 초과는 `CLIENT_TIMEOUT`, 해석 불가는 `INVALID_RESPONSE`.
  - 호출한 쪽이 취소하면 AbortError를 던지고, fetch가 취소를 무시하고 늦게 끝나도 값을 돌려주지 않는다.
  - 어떤 요청이든 401 `SESSION_REQUIRED`를 받으면 세션 만료 리스너를 부른다.
- **세션**
  - **복원:** 시작 시 `GET /api/demo/sessions/current`로 복원한다.
  - **새 세션:** **401일 때만** 학생을 골라 `POST /api/demo/sessions`로 만든다. 서버 계약상 POST는 항상 새 소유자라 기존 자료를 잃는다. 그래서 네트워크 실패·500·502에서는 새 세션을 만들지 않고 실패 화면과 "다시 시도"를 보여 준다.
  - **전환:** `PUT /api/demo/sessions/current`. 시작·전환은 한 번에 하나만 처리한다(중복 클릭·동시 전환 차단).
  - **만료:** 사용 중 401을 받으면 "세션 만료" 안내와 함께 학생 선택으로 돌아간다.
- **늦은 응답 차단:** 학생이 바뀌거나 전환이 시작되면 epoch(세대 번호)를 올리고 진행 중 요청을 취소한다. 응답이 늦게 와도 epoch가 다르면 버린다(`useSessionResource`).
  - 전환 응답을 못 받으면(네트워크·시간 초과) 서버의 현재 학생을 다시 조회해 맞춘다.
  - 다른 탭이 학생을 바꿨을 수 있으므로 화면으로 돌아올 때(visibilitychange) 다시 확인한다.
  - 응답 학생이 화면 학생과 다르면 그 자료를 보여 주지 않고 서버 학생으로 맞춘다.
- **표시**
  - 학적 프로필은 `GET /api/students/me`에서 받는다. 목표 직무가 null이면 "미정 (목표 직무 없이 시작)", 트랙이 빈 배열이면 "아직 선택하지 않음"으로 적는다.
  - 머리글에 현재 학생을 항상 표시한다.
  - 세션 유지(쿠키 30일)·전환·종료 정책을 화면에 안내한다. 서버에 종료 API가 없어서 종료 버튼은 만들지 않았다.
- `ownerId`는 서버가 HttpOnly 쿠키로만 다루며 프런트는 보지도 저장하지도 않는다. 프런트가 다루는 것은 `studentId`(학적 프로필)뿐이다.
- 우영 PR #4의 `createQuestApi(request)`에 `createQuestApi(toPathRequest(api))`로 같은 client를 넣을 수 있는 변환 함수를 제공했다. **실제 교체는 하지 않았다**(우영 파일, W1-FIX-GH-04에서 합의).

### 완료조건 대조

| 완료조건 | 입력·조작 | 예상 | 실제 | 근거 | 판정 |
|---|---|---|---|---|---|
| goal=null 시작 | 세션 없음(401) → `SYN-STU-01` 선택 → 시작 | 201, 목표 "미정"으로 표시 | `POST /demo/sessions` 201, 목표 "미정 (목표 직무 없이 시작)", 트랙 "아직 선택하지 않음" | 실제 서버·브라우저, 자동검사 | 완료 |
| 새로고침 동일 세션 복원 | 세션 시작 후 새로고침 | `GET current` 200, POST 없음 | 200, 같은 학생, POST 0건 | 실제 브라우저 네트워크 기록, 자동검사 | 완료 |
| 서버 재시작 후 복원 | 세션 시작 → API 서버 중지 → 새로고침 → 서버 재시작 → 다시 시도 | 중지 중에는 실패 표시·POST 없음, 재시작 후 같은 학생 | 502 → "API 서버에 연결하지 못했습니다"(문구는 확인 후 개선), POST 0건 → 재시작 후 `SYN-STU-02` 복원 | 실제 서버·브라우저 | 완료 |
| A 지연 → B 전환 시 A가 B를 덮어쓰지 않음 | A의 `/students/me` 응답 전달을 늦춘 채 B로 전환 → A 응답 도착 | 화면·머리글 모두 B 유지 | 실제: A 응답이 6초 뒤 도착한 뒤에도 머리글 "학생 SYN-STU-02", 카드 SYN-STU-02. 자동: 같은 결과 | 실제 서버 + 페이지 안에서 응답 전달만 지연, 자동검사(취소를 무시하는 가짜 fetch) | 완료 |
| 401을 성공으로 표시하지 않음 | 사용 중 서버 세션 삭제 → 전환 클릭 | 만료 안내·학생 선택, 자동 POST 없음 | `PUT` 401 → "세션이 만료되었거나 끝났습니다", 머리글 "세션 만료 — 다시 시작" | 실제 서버(임시 DB에서 세션 행 삭제), 자동검사 | 완료 |
| 404를 성공으로 표시하지 않음 | `/students/me` 404 | 실패 표시·다시 시도 | 오류 코드·다시 시도 표시, 카드 없음 | 자동검사만(실제 서버에서 이 404를 만들 수 없음) | 완료 (자동검사) |
| 네트워크 실패를 성공으로 표시하지 않음 | 세션 확인 중 연결 실패 / 500 | 실패 표시, 새 세션 생성 없음 | 오류 코드 표시, POST 0건, 다시 시도로 복원 | 실제(서버 중지 → 프록시 502), 자동검사(연결 실패·500) | 완료 |
| 오류코드·requestId | 잘못된 학생으로 시작(400) | 코드·요청 ID 표시, 선택 화면 유지 | `UNKNOWN_STUDENT`·요청 ID 표시 | 자동검사, 실제 서버 응답 형식 curl 확인 | 완료 |
| 학생 전환·동시 전환 차단 | 전환 중 다시 전환 | PUT 1번 | 1번 | 자동검사, 실제 전환 여러 번 정상 | 완료 |
| 종료 정책 표시 | 시작 화면 | 유지·전환·종료 안내 | 표시. 서버 종료 API 없음을 명시 | 실제 화면 | 완료 (표시만) |

### 자동 검사

- 명령: `cd frontend && npm run verify` (Windows 11, Node 24.15.0, npm 11.12.1, 2026-12-16 10:55 KST)
- 결과:
  - 타입 오류 0
  - 테스트 36개 통과: 경로 14, client 9, 세션 13
  - 빌드 성공, 경로 10개 200, 실험 번들 분리 유지
  - 같은 테스트를 8번 연속 실행해 모두 통과(흔들림 없음 확인)
- 검사 자체 확인: 보호 장치를 일부러 빼면 해당 테스트가 실패하는 것을 확인했다.
  - client의 "취소 뒤 값 반환 금지"를 빼면 client 테스트 1개가 실패했다.
  - `useSessionResource`의 epoch·취소 검사를 빼면 "늦게 온 A 응답" 테스트가 실패했다.
- 고친 흔들림: "사용 중 401" 테스트가 학생 목록 재조회를 기다리지 않아 간헐적으로 실패했다. 테스트를 기다리게 고쳤다(앱 동작 문제 아님).
- 테스트의 서버 응답은 `src/test/fakeServer.ts`의 가짜 응답이다. 실제 서버 검증은 아래에 따로 적는다.

### 실제 서버·브라우저 실행

- 환경: API 서버 = PR #3 `0d74bcb` 소스를 작업 폴더 밖에 풀어 Python 3.12.14 가상환경에서 `requirements-server.txt`(FastAPI 0.168.1, pypdf 6.6.0)로 실행. 데이터는 임시 폴더, `python -m server.seed`(학생 2·과목 4). 화면 = `npm run dev`(Vite 프록시 `/api` → `localhost:8000`). 브라우저 = Claude 데스크톱 앱 내장 브라우저(Chromium 계열). 2026-12-16 10:40~10:55 KST.
- 확인한 흐름:
  1. 세션 없음 401 → 선택 화면
  2. `SYN-STU-01` 시작(201)
  3. 새로고침 → `GET current` 200, POST 없음
  4. 전환 B→A→B
  5. 늦은 응답 검사(아래)
  6. 임시 DB에서 세션 삭제 → `PUT` 401 → 만료 안내
  7. `SYN-STU-02`로 새 세션
  8. API 서버 중지 → 새로고침 → 502 실패 표시, POST 없음
  9. 서버 재시작 → 다시 시도 → `SYN-STU-02` 복원
- 늦은 응답 검사 방법: 페이지 안에서 `fetch`를 감싸, 서버가 A의 `/students/me`를 즉시 처리하되 응답 전달만 6초 늦췄다. 화면 조작은 JS 클릭이다. A 응답이 늦게 도착한 뒤에도 머리글·카드가 B로 유지됐다. **서버 처리 순서는 실제이고, 지연은 주입한 것이다.**
- 360px 폭: 머리글·세션 표시·학적 카드가 깨지지 않음.
- 콘솔: 브라우저가 남기는 401·502 상태 기록 외 스크립트 오류 없음. 개발 모드(StrictMode)는 첫 요청을 한 번 취소하므로 네트워크 기록에 `ERR_ABORTED`가 보인다. 정상이다.

### 통합 확인

- 우영 PR #4(`3e5c05b`, 기준 브랜치가 내 PR #2) 위에 이 변경을 얹는 시험 병합을 작업 폴더 밖에서 했다.
  - 양쪽이 함께 바꾼 파일은 `AppLayout.tsx` 하나이고 충돌은 0이다. 배너 문구를 우영과 같은 문장으로 맞췄다.
  - 합친 코드에서 `npm ci && npm run verify`를 돌려 테스트 39개(내 36 + 우영 3), 빌드, 경로 검사가 통과했다.
- **통합 완료가 아니다.**
  - PR #3·#4가 main에 병합되지 않았다.
  - 같은 통합 SHA에서 서버+화면을 함께 검사하지 않았다.
  - 우영의 `SessionGate`는 아직 자체 client로 세션을 확인한다. 공통 client로 바꾸는 일은 W1-FIX-GH-04에서 우영과 합의한다.

### 남은 것·의존

- 배포 URL 실행: 없음(W1-FIX-GH-06, 호스팅 미정).
- 다른 팀원 PC·다른 브라우저: 확인 안 함.
- 서버 계약 의존: 쿠키 30일·종료 API 없음·`POST`는 새 소유자 — 재겸 계약이 바뀌면 화면 안내와 복원 규칙을 함께 고쳐야 한다.
- GH-07(기록·전역 상태 복원)은 세션 부분만 했다. 로드맵·문서·결과 상태 복원은 W1-FIX-GH-02~04에서 한다.

### 판정

- 자체 판정: **완료** — 완료조건을 PR #3 실제 서버와 로컬 브라우저에서 확인했다. 404만 자동검사로 확인했다.
- 개별 완료이며 통합 완료·배포 완료는 아니다.
- 검수자 판정·근거·검수시각: (팀장 기입)
