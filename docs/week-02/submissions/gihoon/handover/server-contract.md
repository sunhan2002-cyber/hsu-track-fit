# W2-GH 서버 계약: 제안과 week2-v1 대조

- 작성: 신기훈 담당 AI(Claude), 2026-12-26 제안, 2026-12-28 갱신
- 상태: **김재겸이 구현함, 병합 전.** [PR #8](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/8) `8ae7ebc`에 제안이 들어갔고, 화면을 그 서버에 붙여 확인했다([검증 보고서](../verification.md)).
- API의 기준은 이 문서가 아니라 PR #8의 `docs/contracts/week2-v1`이다. 처음 제안한 JSON은 [이전 판](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/6edfb83/docs/week-02/submissions/gihoon/handover/server-contract.md)에 있다.

이 문서에는 화면이 그 계약을 어떻게 쓰는지, CSV 양식, 재겸 제안 두 건의 검토, 남은 요청만 적는다.

## 1. 세 가지 선택

모두 A안으로 정해졌다.

| 항목 | 정해진 방식 | 확인 |
|---|---|---|
| CSV를 읽는 곳 | 브라우저가 읽고, 학생이 고른 행만 `PATCH /api/history`로 보낸다 | 취소하면 저장 요청 0회 |
| 비교과·교외 활동 계획 | 로드맵의 `activities`에 두고 과목과 같은 version으로 저장한다 | 한 번의 승인으로 함께 저장 |
| 2027-1 이전 계획 | 서버도 400 `PLAN_TERM_PAST`로 거부한다 | 과목과 활동 모두 거부 |

## 2. 화면이 계약을 쓰는 방식

| 계약 | 화면 동작 | 코드 |
|---|---|---|
| `GET /api/history`의 `version: 0` | 저장한 적 없는 빈 이력. 404는 "기능 없음"으로 읽고 저장 단추 대신 안내한다 | [`historyApi.ts`](../../../../../frontend/src/history/historyApi.ts) |
| `PATCH /api/history`의 `studentId` | 항상 보낸다. 409 `STUDENT_CHANGED`면 저장하지 않고 서버의 학생으로 다시 맞춘다 | 같은 파일, [`useGuardedSave.ts`](../../../../../frontend/src/session/useGuardedSave.ts) |
| `courses[].recognitionStatus` | 읽기만 하고 보내지 않는다 | `historyApi.ts` |
| `PATCH /api/roadmaps/{id}`의 `expectedHistoryVersion` | 추천을 승인할 때 추천의 근거가 된 이력 version을 보낸다. 409 `HISTORY_CHANGED`면 저장하지 않고 추천부터 다시 받는다 | [`ApprovalPanel.tsx`](../../../../../frontend/src/approval/ApprovalPanel.tsx) |
| `GET /api/recommendations` | 응답의 `basis.studentId`가 지금 학생과 다르면 버린다. `engineStatus`마다 다른 안내를 보이고, `failed`를 표본으로 가리지 않는다 | [`recommendationsApi.ts`](../../../../../frontend/src/approval/recommendationsApi.ts) |
| `GET /api/graduation` | `remaining`(확정 잔여)과 `projectedRemaining`(예상 잔여)을 다른 칸에 적는다. `null`은 "확인 필요"다 | [`GraduationSection.tsx`](../../../../../frontend/src/roadmap/GraduationSection.tsx) |
| `offerings[]` | 계획한 학기와 `term`이 같고 `confirmed`이며 공식 근거가 있을 때만 "개설 확인"이다. 2026-2만 있으면 "2027-1 개설 미확인 (2026-2 개설 참고)"이다 | [`offering.ts`](../../../../../frontend/src/roadmap/offering.ts) |

## 3. CSV 양식 1종

합성 예시: [`fixtures/week-02/gihoon-history.csv`](../../../../../fixtures/week-02/gihoon-history.csv) (4번째 줄은 일부러 틀린 행)

| 항목 | 규칙 |
|---|---|
| 필수 열 | 학기, 과목코드, 과목명, 학점, 이수구분, 트랙, 상태. 순서는 상관없다 |
| 선택 열 | `학생ID`. 있으면 모든 행이 지금 학생과 같아야 하고, 다르면 파일째 거부한다 |
| 그 밖의 열 | 값을 읽지 않고 열 이름만 화면에 알린다 |
| 이수구분 | 전공기초·전공필수·전공선택·교양필수·교양선택(줄임말 전기·전필·전선·교필·교선), 비우면 미확인 |
| 상태 | 이수·수강 중·미이수·취소 |
| 인코딩·크기 | UTF-8(BOM 가능) 또는 CP949, 1MB·500행까지 |

## 4. 재겸 제안 검토

| 제안 | 내용 | 결론 |
|---|---|---|
| `b1c57bc` (`frontend/e2e/run.mjs` 한 줄) | 서버에 `0003_academic_week2.sql`이 있으면 저장 흐름까지 검사한다 | 받아들임. 같은 판단이 `run.mjs`의 `week2Api`에 들어 있어 따로 옮길 변경은 없다. 저장을 흉내 내던 시제품과 `--prototype-week2` 옵션은 지웠다. 통합 브랜치에 합치면 **이 한 줄만 충돌하며, 이 브랜치의 줄을 고르면 된다** |
| `recommendations-api.patch` (`RecommendationsPage.tsx`) | `/recommendations`를 조회하고, 404면 합성 표본으로 바꾼다 | 조회 연결은 같은 방식으로 넣었다(`recommendationsApi.ts`). **404를 표본으로 바꾸는 부분은 쓰지 않았다.** 표본이 학생의 추천처럼 보이기 때문이다. 대신 조회가 없는 서버라고 알리고, 표본은 화면을 확인하려고 켰을 때만 더한다 |

## 5. 남은 요청 (김재겸)

모두 급하지 않고, 없어도 화면은 동작한다.

1. `POST /api/roadmaps`도 `studentId`를 받아 주면 좋다. 지금은 화면이 만들기 직전에 학생을 다시 확인하지만, 확인과 저장 사이의 짧은 틈은 서버만 막을 수 있다.
2. `/api/recommendations`의 `graduation[].source`가 합성 규칙에서는 `null`이라, 추천 화면의 졸업 잔여에 출처가 나오지 않는다. `/api/graduation`처럼 `sourceStatus`를 주면 표시할 수 있다.
3. API 응답에 `Cache-Control: no-store`와 `X-Content-Type-Options: nosniff`가 없다. 화면 파일(HTML)에는 `Content-Security-Policy`와 `X-Frame-Options`도 없다. 지금 뚫리는 문제는 찾지 못했고, 배포(W2-JG-04) 때 함께 넣기를 권한다.
