# SH01 기술·계약 확인 회신 — 기훈(프런트·공통 client·세션·로드맵·E2E)

[회신 양식](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/main/docs/week-01/sh01/ACK-TEMPLATE.md)을 복사해 채웠다. 이 회신은 AI의 **기술 확인**이다. 신기훈 본인의 확인, 선한·재겸의 확인, 팀장 승인을 대신하지 않는다.

- 담당자 / 작성 AI 여부: 신기훈 담당 / 작성 AI(Claude). 사람 담당자 검토 여부는 별도로 기록한다(작성 시점 미기록).
- 확인일시(KST): 2026-12-18 16:00~16:40 (코드 대조·첫 실행), 17:05~17:07 (`bc58a31`에서 다시 실행)
- 본인 브랜치·커밋 SHA: `w1/gihoon/app-skeleton` [`bc58a31`](https://github.com/sunhan2002-cyber/hsu-track-fit/commit/bc58a31) (GH-R3-01·03 포함, 이전 `52a7cb8`). 실행 근거는 그다음 커밋에 있다.
- 대조 통합 SHA: `f9547b64504b45abc38c6460f4c3b2d691b5a266`
- 대조한 ADR-002 문서 커밋 SHA: `f55fcdc`(main, 2026-12-18 11:17 KST). main head `35a62b2`.
- 서버 대조: 재겸 PR #3 `0d74bcb`의 `docs/contracts/week1-v1/openapi.json`. `f9547b6`의 같은 파일과 바이트가 같다(`cmp` 확인).
- 로컬 미커밋 작업·열린 PR·타 담당 작업 보호 확인:
  - 열린 PR은 #1 원광 `202277a`, #2 기훈 `52a7cb8`, #3 재겸 `0d74bcb`이며 모두 draft다.
  - 우영 `frontend/src/features/quests/*`는 바꾸지 않았다. 확인용으로 패치를 잠시 적용했다가 되돌렸고, `git diff --quiet -- frontend/src/features/quests`로 확인했다.
  - 재겸 서버 코드는 바꾸지 않았다. 검사는 분리된 worktree(`0d74bcb`)에서 실행했다.

## 항목별 회신

판정은 적용가능 / 수정필요 / 확인불가 / 해당없음 중 하나다. "코드 대조", "자동검사"(vitest·tsc·build), "실제 실행"(실제 서버·DB·Chrome)을 구분해 적었다.

| 항목 ID | 판정 | 실제 파일·함수·SHA | 실행 명령·입력·기대·실제·종료 코드 또는 미실행 사유 | 변경 필요·연결 담당 |
|---|---|---|---|---|
| SH01-C01 | 적용가능(프런트) | `frontend/package.json`·`package-lock.json`: React 19.3.1, TypeScript 7.0.2, Vite 8.4.3, React Router 8.5.4, Vitest 5.1.2, `engines.node >=22.22.0`, `.nvmrc` 24 | 자동검사: `npm run verify`(tsc → vitest 94개 → vite build → check:routes) 종료 0, 2026-12-18 17:05 KST, `bc58a31`, Node 24.15.0. 실제 실행: 같은 dist를 재겸 서버가 `TRACKFIT_FRONTEND_DIST`로 제공하고 E2E로 확인(아래 C06) | 유지 추천. 추가한 것은 E2E 전용 devDependency `playwright-core` 1.66.1 하나다(빌드 결과물에 들어가지 않음, 브라우저를 내려받지 않음). 배포 호환은 **재겸 확인 필요** |
| SH01-C02 | 적용가능(소비자 영향만) | 프런트는 DB에 직접 닿지 않는다. 기대는 세 가지: 같은 쿠키로 같은 소유자 자료 복원, `version` 충돌 409, 재시작 뒤 같은 자료 | 실제 실행: E2E `SERVER-RESTART-RESTORE`. 실제 uvicorn 프로세스를 멈췄다 다시 띄우고 같은 SQLite 파일로 roadmaps·attempts·documents가 같고 화면이 복원됨을 확인(통과, `evidence/gh-r3/1-current-server`) | DB 제품 선택은 **재겸 결정**. 단일 인스턴스 전제가 바뀌면 세션·409 동작을 다시 검사해야 한다 |
| SH01-C03 | 수정필요(필드 추가 제안) | `session/sessionApi.ts`·`SessionProvider.tsx`. 쿠키를 JS에서 읽지 않는다(`document.cookie` 사용 0건, grep). 복원은 `GET /demo/sessions/current`, 401일 때만 `POST`, 전환은 `PUT` | 자동검사: `session.test.tsx` 25개 통과. 실제 실행: E2E 세션 시작·새로고침 복원·다른 탭 전환·쿠키 삭제 401·새 소유자 격리 통과. 실패: `NEW-OWNER-COOKIE-FOCUS` — 같은 학생의 새 세션으로 쿠키가 바뀌면 focus 확인만으로는 구분할 수 없다 | 쿠키·30일 방식은 유지 추천. 다만 같은 범위 판단용으로 **비밀 아닌 `scopeId`** 선택 필드 추가를 제안한다([제안서](handover/GH-R3-01-scope-contract.md)). **재겸 확인 필요**(JG-R3-03) |
| SH01-C04 | 수정필요(경로표 보완) | ADR-002 경로표에 없는 실제 파일: `frontend/src/test/fakeServer.ts`(기훈, 우영 테스트도 사용), `frontend/src/components/`, `frontend/scripts/`, `frontend/vite.config.ts`, `frontend/README.md`, `frontend/e2e/`(새로 만듦), `frontend/.nvmrc`(모두 기훈). `frontend/src/lab/`: `LabPages.tsx` 기훈·우영 공동, `MirrorExperiment.tsx`·`mirror.css` 우영. `frontend/src/session/scopeEvents.ts`: 우영이 만들고(`3a61425`) 기훈이 호환 유지로 고침 | 코드 대조(`git log --format=%an -- <경로>`) | 추천 소유자: 위 파일은 기훈. `src/lab/MirrorExperiment*`는 우영. `scopeEvents.ts`는 `session/` 경로이므로 기훈이 편집하고 우영은 소비자. **선한 정리·재겸 확인 필요** |
| SH01-C05 | 적용가능 | 대조한 호출(`api/client.ts`, `session/sessionApi.ts`, `roadmap/roadmapApi.ts`, `documents/*`): `/demo/students`, `/demo/sessions` POST, `/demo/sessions/current` GET·PUT, `/students/me`, `/catalog`, `/roadmaps` GET·POST, `/roadmaps/{id}` GET·PATCH, `/roadmaps/{id}/checks` POST, `/today?roadmapId=`, `/documents` 계열. 모두 OpenAPI 경로·메서드와 일치 | 코드 대조와 실제 실행(E2E 20개 통과 항목이 이 호출들을 실제 서버로 사용) | 차이: 이 제출이 `Session`에 `scopeId` 선택 필드를 **읽을 준비**를 추가했다. 서버가 보내지 않으면 무시한다. 계약 변경은 재겸 합의 뒤에 확정한다 |
| SH01-C06 | 적용가능 | 단위·화면: vitest 94개. 실제: `frontend/e2e/run.mjs`(새 임시 DB, 실제 서버·Chrome, 실패 시 종료 1, 결과 JSON·로그·실패 화면 저장) | 2026-12-18 17:05 KST `bc58a31` 실행: 20 통과 / 3 실패, 종료 1. 실패 3개는 GH-R3-01 의존이며 숨기지 않았다 | CI 연결은 재겸 `ci.yml`에 [job 제안](handover/GH-R3-03-ci-job.md). 지금 CI 결과는 없다(확인불가). **재겸 확인 필요** |
| SH01-K01 | 적용가능 | `ownerId`는 화면 코드에 없다(주석만). 화면·요청은 `studentId`·`roadmapId`·`itemId`·`courseId`로 연결한다. 오늘 할 일 → `/quests?mode=play&courseId=` 링크(`TodayWorkspace.tsx`) | 실제 실행: E2E `OWNER-ISOLATION`. 다른 브라우저(새 소유자)가 같은 학생을 골라도 첫 소유자의 `roadmapId`·`attemptId`는 404, 자료·기록 0개. `NEW-OWNER-OTHER-TAB-START`에서 새 소유자의 로드맵 ID가 원본 복사본과 다름 | 없음 |
| SH01-K02 | 적용가능(표시) | `session/CurrentStudent.tsx`: goal null이면 "미정 (목표 직무 없이 시작)", 학적 null이면 "아직 선택하지 않음". `roadmap/labels.tsx`: `synthetic` 합성 / `verified` 검증 / `needs_review` 미확인, 합성은 "공식 학사 요건이 아닙니다" 문구 | 자동검사 통과. 실제 실행: E2E `SESSION-START-GOAL-NULL`(API goal=null, 화면 미정) | 출처 판정 자체는 서버·선한 도메인 몫이다. 프런트는 받은 값을 바꾸지 않는다 |
| SH01-K03 | 해당없음(프런트) | 시드 적재는 서버(`server/seed.py`) 몫이다. 프런트는 적재된 ID(SYN-…)를 표시만 한다 | E2E가 매번 `python -m server.seed`로 새 임시 DB에 적재한 뒤 시작한다(적재 성공만 확인). 재적재 중복·rollback은 검사하지 않았다 | **재겸·선한 확인** |
| SH01-K04 | 적용가능 | `roadmap/draft.ts` `toPayload`: 삭제 표시 항목 제외, 기존 항목은 `itemId` 유지, 새 항목은 `itemId` 생략, `recognitionStatus`는 보내지 않음. `roadmapApi.update`는 `PATCH {expectedVersion, items}`(OpenAPI `RoadmapUpdate` 필수 두 필드와 일치) | 자동검사: `roadmap.test.tsx`(가짜 서버가 `recognitionStatus`를 보내면 400). 실제 실행(E2E): `ROADMAP-DELETE-SAVE` v2, `ROADMAP-409-REBASE`(다른 탭 v3 뒤 오래된 저장 409 → 덮어쓰지 않고 다시 적용 v4), `ROADMAP-INVALID-TERM-KEPT`(400, 편집본 유지, version 유지), `ROADMAP-NETWORK-RETRY`(실패 뒤 v5), `EXPIRED-401-CLEARS`. 타 소유자 404는 `OWNER-ISOLATION` | 없음 |
| SH01-K05 | 적용가능 | `GET /catalog`, `POST /roadmaps/{id}/checks`(`maxCredits`·`remainingTerms`는 학생이 입력한 값만), `GET /today?roadmapId=`(학기·학점 입력을 보내지 않음). 결과 바깥 `studentId/roadmapId/version`, 안쪽 `checks/progress/today`를 읽음 | 실제 실행: E2E `TODAY-AFTER-SAVE`. 고정 시계 2026-12-17 09:00 KST에서 첫 할 일 `SYN-ACTION-01`, `plan_check` 1개 | 없음 |
| SH01-K06 | 적용가능(재계산 없음) | `roadmap/CheckSection.tsx`: `coverage`·`graduationDecision`을 그대로 표시("졸업 가능 여부를 판정하지 않습니다"), `averagePerTerm`이 null이면 값 대신 안내, 학점·포인트는 서버 값만 표시 | 자동검사 통과(0학기 평균 null 표시 테스트 포함). 실제 실행: 저장 뒤 6→3학점·필수과목 경고가 서버 점검 결과로 표시(E2E `ROADMAP-DELETE-SAVE`) | 계산 규칙은 **선한 도메인**이다. 프런트는 경고를 지우거나 다시 계산하지 않는다 |
| SH01-K07 | 적용가능(로드맵·today) / 수정필요(같은 범위 복귀) | 저장은 "변경 확인 → 확인하고 저장" 두 단계라 승인 전에는 PATCH가 없다. 저장한 새 version으로 다시 점검한다. 학생 전환·늦은 응답은 epoch로 차단한다 | 실제 실행(E2E 통과): `SWITCH-OTHER-TAB-CLEARS`, `LATE-SAVE-RESPONSE-BLOCKED`(B 저장 응답을 붙잡은 사이 다른 탭이 A로 전환, 늦은 응답 미반영), `NEW-OWNER-OTHER-TAB-START`, `ROADMAP-SAME-SCOPE-DRAFT`. 실패: `QUEST-SAME-SCOPE-DRAFT`·`PLAY-SAME-SCOPE-SELECTION`(우영 화면), `NEW-OWNER-COOKIE-FOCUS` | 같은 범위 복귀 때 편집·선택을 유지하는 것은 GH-R3-01: 재겸 `scopeId`와 우영 [패치](handover/GH-R3-01-quest-scope.patch) 채택이 필요하다 |
| SH01-K08 | 적용가능 | `api/client.ts`: 오류 본문 `{code, message, requestId, details}` → `ApiError`(`kind`: http/network/timeout/invalid_response). 화면 분기는 `code`로 한다. 오류를 빈 성공으로 바꾸지 않는다. 시각은 서버 값만 표시하고 고정 시계는 E2E fixture 전용(`TRACKFIT_E2E_CLOCK`) | 자동검사: `client.test.ts` 10개. 실제 실행(E2E): 409는 충돌 안내(`version-conflict`)와 다시 적용 버튼, 400·네트워크 실패는 "저장하지 못했습니다. 편집한 내용은 그대로 있습니다" 안내와 편집본 유지. 어느 경우도 성공으로 표시되지 않음 | 없음 |

## 차이가 있다면

- 항목 ID / 현재 계약 / 실제 구현 / 추천 변경안 / 대안:
  - **C03·K07**: 세션 응답은 `{student}`만 있다. 같은 범위 판단이 불가능하다.
    - 추천: 비밀 아닌 `scopeId` 선택 필드를 추가한다.
    - 대안: 응답 헤더. 제외한 대안: ownerId 노출, 프런트 지문 우회.
    - 근거: [제안서](handover/GH-R3-01-scope-contract.md).
  - **C04**: 경로표 누락 파일의 소유자를 위 표처럼 보완하기를 제안한다.
  - **C06**: E2E CI job 추가를 제안한다([제안](handover/GH-R3-03-ci-job.md)).
- 영향받는 담당자·파일·데이터·마이그레이션·일정:
  - 재겸: `sessions.py`·`app.py`·`schemas.py`·(열을 고르면) migration 0002·`openapi.json`·`ci.yml`.
  - 우영: `QuestSession.tsx`·테스트.
  - 기훈: 이 제출에서 반영함.
  - 데이터: 기존 세션 행에 표식이 없을 수 있다. 서버가 그 행에 값을 만들어 주거나, 없으면 필드를 생략하면 된다(프런트가 `unverified`로 처리).
- 기존 작업을 보존하는 변경·검증 순서:
  1. 재겸이 선택 필드를 추가한다(프런트는 이미 호환).
  2. 우영이 패치를 적용한다(표식이 없을 때는 지금 동작 그대로).
  3. 같은 SHA에서 `npm run verify`와 E2E(시제품 없이)를 실행해 23/23을 확인한다.
  4. 마지막으로 README 계약표·OpenAPI를 확정한다.
- 팀장에게 결정이 필요한 부분과 독립적으로 진행한 부분:
  - 결정 필요: C04 경로표 보완, E2E를 CI 필수 검사로 둘지 여부.
  - 독립 진행: 공통 세션의 `ScopeCheck`·`start` 신호 처리, E2E 러너, 인계 패치.

## 제출 결과

- 변경 내용: 공통 세션 범위 계약(`scopeId` 읽기, `ScopeCheck`, `start` 신호), 실제 서버 E2E 러너(`frontend/e2e/`), README 계약표, 이 회신과 인계 문서.
- 검증 결과:
  - 단위·화면(자동): `npm run verify` 종료 0, vitest 94개.
  - DB·API·실 UI(실제): E2E 20/23(실패 3개는 GH-R3-01 의존).
  - 배포: HTTPS·실모델은 미실행(GH-R3-04).
- 기존 증거를 재사용했다면 원본 링크·SHA·현재 코드 차이:
  - 선한 `f9547b6`의 통합 결과(학사61·계획API18·프런트84·Chrome 10개)는 인용하지 않았다.
  - 이 회신의 실행은 모두 위 SHA에서 새로 했다.
  - 프런트 테스트 수 84 → 94는 이 제출에서 늘어난 것이다.
- 미완료/미확인 및 다음 담당자:
  - `scopeId`(재겸), 패치 채택(우영), CI 연결(재겸), 다른 PC 교차실행(선한·재겸).
  - 실제 모바일 기기 확인(미실행). 360px는 데스크톱 브라우저 흉내만 했다.
- 제출 commit/PR 또는 push 검토 링크: [`bc58a31`](https://github.com/sunhan2002-cyber/hsu-track-fit/commit/bc58a31)과 그다음 근거 커밋, [PR #2](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/2)(draft).
- 본 회신은 기술 확인이다. 사람 담당자 및 팀장 승인 여부는 별도 사실로 기록한다.
