# GH-R3-01 세션 범위 표식 제안 — 재겸·우영 확인 요청

- 작성: 신기훈 담당 AI(Claude), 2026-12-18 KST
- 상태: **제안**. 재겸(서버)·우영(퀴즈 화면) 확인 전이며 팀장 승인이 아니다. 이 문서가 서버·우영 파일을 바꾸지 않는다.
- 대조 SHA: 기훈 `bc58a31`, 재겸 `0d74bcb`, 우영 `c016c6a`, 지시 `2e04a32`(audit/jg-gh-recheck-20261218)
- 관련: 재겸 JG-R3-03(같은 주제로 보임, 재겸 확인 필요), 우영 WY-GH04-01 = 선한 JGGH-REV-01

## 1. 문제

1. 같은 쿠키·같은 학생인데 창 focus만 바뀌어도 우영 `VerifiedScope`가 화면을 숨겼다가 다시 만든다. 그래서 검수 중 저장 전 문장과 풀이에서 고른 답이 사라진다.
2. 지금 세션 응답은 `{ student }`뿐이다. 화면은 "같은 범위로 돌아왔는지" 판단할 근거가 없다. `studentId`만 비교할 수도 없다. 쿠키가 같은 학생을 고른 **새 세션(새 소유자)**으로 바뀌어도 `studentId`는 같기 때문이다.
3. 같은 이유로 공통 세션도 "같은 학생, 새 소유자"를 focus 확인만으로는 구분하지 못한다. 그래서 로드맵 화면에 이전 소유자의 편집본이 남는다.

실측은 [E2E 1회차](../evidence/gh-r3/1-current-server/results.json)에서 했다(서버 `0d74bcb` 그대로, 프런트 `bc58a31`, 2026-12-18 17:05 KST). 세 검사가 실패했다.

| 검사 | 기대 | 실제 |
|---|---|---|
| QUEST-SAME-SCOPE-DRAFT | 입력한 문장이 그대로 남음 | `문항 0`(서버 원문)으로 돌아감 |
| PLAY-SAME-SCOPE-SELECTION | 고른 답이 체크된 채로 남음 | 선택이 풀림 |
| NEW-OWNER-COOKIE-FOCUS | 새 로드맵 ID가 보이고 편집본이 없음 | 이전 로드맵 ID와 편집본 1개가 남음, `scopeIdInSessionResponse: false` |

## 2. 선택지

| 안 | 내용 | 판단 |
|---|---|---|
| **A (추천)** | 세션 응답 본문에 비밀이 아닌 `scopeId`를 추가한다 | 필드 하나로 해결된다. 선택 필드라 서버·프런트 중 어느 쪽을 먼저 배포해도 깨지지 않는다 |
| B | 같은 값을 응답 헤더(예: `X-Trackfit-Scope`)로 보낸다 | 동작은 같다. 다만 OpenAPI 본문 계약에 드러나지 않고 CORS·프록시 설정이 더 든다 |
| C | `ownerId`를 그대로 보낸다 | **제외.** 지시가 ownerId 노출을 금지한다 |
| D | 서버는 그대로 두고, 프런트가 소유자별 로드맵 ID 등으로 지문을 만든다 | **제외.** 우회책이다. 요청이 늘고 자료가 없으면 판단할 수 없다 |
| E | 지금처럼 확인할 때마다 다시 그린다 | 완료 조건(같은 범위에서 편집·선택 유지)을 채우지 못한다 |

## 3. 추천안 A의 필드

- 위치: 세 응답의 `Session` 본문 — `POST /api/demo/sessions`(201), `GET /api/demo/sessions/current`(200), `PUT /api/demo/sessions/current`(200). 예: `{"student": {...}, "scopeId": "3f9c…"}`.
- 의미:
  - 세션(소유자)마다 다르다.
  - 같은 세션 안에서 학생을 전환(PUT)해도 그대로다. 학생 전환은 `studentId`로 이미 구분한다.
  - 서버를 재시작해도 같은 값이다.
- 성질:
  - 인증에 쓰지 않는다. 값을 알아도 다른 세션에 접근할 수 없다.
  - ownerId·쿠키 토큰·토큰 해시를 그대로 쓰지 않는다.
  - 문자열이며 길이는 1~64자로 제안한다.
- 만드는 방법(재겸 선택):
  - (1) `sessions` 표에 세션을 만들 때 무작위 `scope_id` 열을 추가한다(migration 0002).
  - (2) 서버 비밀 키로 계산한 `HMAC(owner_id)`의 앞부분을 쓴다.
  - (1)은 키 관리가 필요 없다. (2)는 migration이 필요 없지만 키를 바꾸면 모든 화면이 한 번 다시 그려진다.
- 호환:
  - 프런트(이 제출)는 필드가 없으면 `null`로 보고 `unverified`(같은 범위인지 모름)로 처리한다. 즉 지금 동작을 유지한다.
  - 값이 문자열이 아니거나 빈 값이면 계약 위반 오류로 처리한다.
  - OpenAPI `Session`에 선택 필드를 추가하고 `docs/contracts/week1-v1/README.md`를 갱신해야 한다(재겸).
- 영향:

| 담당 | 영향 |
|---|---|
| 재겸 | `server/sessions.py`·`app.py`·`schemas.py`(Session), migration, `openapi.json`, `tests/server` |
| 기훈 | `sessionApi.ts`·`SessionProvider.tsx`(이 제출에서 반영 완료) |
| 우영 | `QuestSession.tsx`(아래 패치 제안) |
| 선한 | 도메인 영향 없음 |
| 원광 | 영향 없음 |

## 4. 공통 세션이 제공하는 것 (이 제출에서 구현, 기훈 경로)

| 제공 | 내용 |
|---|---|
| `state.scopeId` | 활성 세션의 범위 표식. 서버가 주지 않으면 `null` |
| `revalidateScope(epoch, signal): Promise<ScopeCheck>` | 서버에 현재 세션을 다시 묻는다. 결과는 아래 세 가지다(401은 세션 만료로 바뀌고 오류로 끝난다) |
| ↳ `"same"` | 같은 학생·같은 `scopeId`. 편집·선택을 그대로 둬도 된다 |
| ↳ `"changed"` | 학생이나 `scopeId`가 바뀌었다. 공통 세션이 이미 epoch를 올렸다 |
| ↳ `"unverified"` | 표식이 없어 같은 범위인지 알 수 없다 |
| epoch 규칙 | 범위가 바뀔 때만 오른다: 학생 변경, `scopeId` 변경, 다른 탭의 새 세션 시작 신호, 401 만료. 같은 범위 확인에서는 오르지 않는다 |
| `announceSessionChange(kind)` / `onSessionChange(listener, { ignoreOwn })` | 신호 `{ kind: "start" \| "switch" \| "unknown" }`. 서버는 시작(POST)할 때마다 새 소유자를 만들므로, `start`를 받으면 학생이 같아도 범위 변경으로 본다(표식이 없어도 같은 브라우저 안에서는 맞춘다). 인자를 쓰지 않는 기존 listener도 그대로 동작한다 |

자동 회귀(`frontend/src/session/session.test.tsx` "세션 범위 재확인 (GH-R3-01)" 9개, `roadmap.test.tsx` 1개)는 기존 학생 전환 테스트와 따로 두었다.

## 5. 우영 화면이 소비하는 방법 (패치 제안, 우영 확인 전·적용하지 않음)

[GH-R3-01-quest-scope.patch](GH-R3-01-quest-scope.patch)는 우영 파일 두 개를 바꾸는 제안이다. 기훈 브랜치에는 적용하지 않았다.

- `QuestSession.tsx` `VerifiedScope.check()`:
  - `state.scopeId`가 있으면 확인하는 동안 화면을 숨기지 않는다.
  - 결과가 `same`이면 그대로 둔다.
  - `changed`면 공통 세션이 올린 epoch 때문에 key가 바뀌어 다시 만들어진다(지금과 같다).
  - 표식이 없으면(`unverified`) 지금처럼 숨기고 다시 만든다.
- `QuestSession.test.tsx`: "동일 범위 유지"(검수 편집, 풀이 선택)와 "범위 변경" 테스트 3개를 추가한다.
- 확인한 것:
  - 패치를 잠시 적용해 `npx vitest run src/features`를 실행했다. 16개 모두 통과했다.
  - 우영 원본 코드에 새 테스트만 넣으면 "동일 범위 유지" 2개가 실패한다. 즉 결함을 재현한다.
  - 확인 후 우영 파일을 원래대로 되돌렸다(`git diff --quiet -- frontend/src/features/quests`).
- 적용: 우영이 확인한 뒤 우영 브랜치에서 `git apply docs/week-01/submissions/gihoon/v2/handover/GH-R3-01-quest-scope.patch`.
- 우영이 결정할 것:
  1. 표식이 있을 때 확인이 네트워크 오류로 실패하면 지금처럼 `Failure` 화면으로 바꿀지(편집이 사라짐), 편집을 남기고 안내만 할지.
  2. 표식이 있으면 확인 응답이 오기 전까지 기존 화면이 보인다. 범위가 실제로 바뀐 경우 응답 한 번 동안 이전 화면이 보이는데, 이를 허용할지. 허용하지 않으면 확인하는 동안 입력만 잠그는 방법이 있다.

## 6. 실제 서버·화면 시연 (시제품 포함, 재겸 구현 아님)

모두 [E2E 러너](../../../../../../frontend/e2e/run.mjs)로 실행했다. 조건은 실제 재겸 서버 `0d74bcb`, 임시 SQLite, 시스템 Chrome 159, 가짜 모델이다.

"시제품 표식"은 `--prototype-scope-marker`로 켠다. 서버 코드는 그대로 두고 [fixture](../../../../../../frontend/e2e/fixture_app.py)가 세션 응답에만 HMAC(owner_id) 앞부분을 붙인다. 제안을 보이기 위한 것이며, 완료 근거나 재겸 구현으로 쓰지 않는다.

| 회차 | 서버 | 우영 화면 | 결과 | 근거 |
|---|---|---|---|---|
| 1 | `0d74bcb` 그대로 | 원본 `c016c6a` | 20 통과 / 3 실패(위 표) | [results.json](../evidence/gh-r3/1-current-server/results.json) |
| 2 | 시제품 표식 | 원본 | 21 / 2 — NEW-OWNER-COOKIE-FOCUS 통과, 우영 화면 2개는 여전히 실패 | [results.json](../evidence/gh-r3/2-prototype-marker/results.json) |
| 3 | 시제품 표식 | 패치 임시 적용(실행 후 되돌림) | 23 / 0, 종료 코드 0 | [results.json](../evidence/gh-r3/3-prototype-marker-with-wy-patch/results.json) |

## 7. 질문

- 재겸:
  1. 필드 이름 `scopeId`와 본문 위치(A안)가 괜찮은가.
  2. 만드는 방법은 무작위 열과 HMAC 중 어느 것인가.
  3. 재시작·만료 연장 때 값이 유지되는가.
  4. JG-R3-03이 이 항목과 같은가.
- 우영:
  1. 패치를 채택할지, 다른 소비 방식을 쓸지.
  2. 5절의 두 결정.
- 합의되면 README 계약표와 OpenAPI를 함께 고치고, 같은 SHA에서 E2E 1회차 조건(시제품 없이)으로 다시 실행해 23/23을 확인한다.
