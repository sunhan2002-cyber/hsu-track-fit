# 신기훈 2주차 보완 검증 (W2-GH-01~04)

- 요청: [팀장 보완 요청과 "PR #9 후속 화면 검사"](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/34690ac/docs/week-02/reviews/20261228/gihoon.md) (검수 시점 `6edfb83`), [과제 지시서](../../assignments/gihoon.md). 2026-12-28 KST
- 검증한 화면 코드: `65195cb` ([PR #7](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/7), `w2/gihoon/history-plan`)
- 검증한 서버
  - **통합 기준** `a6fb234`. 서버 코드는 [PR #8](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/8) `8ae7ebc`와 같다
  - **최신 합본**: 김원광 추천 엔진 `114b80e`(통합 기준 포함)에 [PR #9](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/9) `34690ac`를 합친 로컬 사본. 충돌 없이 합쳐졌고, 원격에는 아직 없는 조합이다

**01·02·04는 완료, 03은 부분 완료다.** 위 두 서버에 붙여 로컬에서 실행한 판정이다. PR #8이 없는 서버에서는 이력·비교과 저장, 졸업 점검, 실제 추천이 켜지지 않는다. 실제 휴대폰과 HTTPS 배포본은 실행하지 못해 확인 불가다.

| 번호 | 판정 | 구현 | 자동검사 | 로컬 실행 | 배포 | 남은 의존 |
|---|---|---|---|---|---|---|
| 01 이력 입력 | 완료 | 있음 | 통과 | 통과 | 확인 불가 | PR #8 병합 |
| 02 2027-1 계획 | 완료 | 있음 | 통과 | 통과 | 확인 불가 | PR #8 병합 |
| 03 추천 승인 | **부분 완료** | 있음 | 통과 | 졸업 규칙의 필수 과목과 원광 엔진이 준 전공·교양으로 통과 | 확인 불가 | 김우영의 확인, 원광 엔진 병합 |
| 04 통합 E2E | 완료 | 있음 | 통과 | 건너뛴 검사 없이 통과 | 확인 불가 | 실제 휴대폰, `W2-JG-04` |

## 실행한 것

| 실행 | 구성 | 결과 |
|---|---|---|
| **최신 합본** | 이 PR의 화면 + 최신 합본 서버. 새 임시 SQLite, 설치된 Chrome | E2E 68개 통과, 실패 0, 건너뜀 0 ([결과](evidence/integration/results.json)) |
| 통합 기준 | 이 PR의 화면 + `a6fb234`의 서버 | E2E 64개 통과, 실패 0, 4개 건너뜀 ([결과](evidence/base/results.json)) |
| 임시 병합본 | 최신 합본에 이 PR까지 합친 한 폴더에서 `npm run verify`, `npm run e2e` | 단위 244개 통과, E2E 68개 통과, 실패 0, 건너뜀 0 |
| 이 브랜치만 | 이 브랜치에 든 서버(PR #8 병합 전) | E2E 42개 통과, 실패 0, 27개 건너뜀 ([결과](evidence/own-branch/results.json)) |

건너뜀은 서버에 기능이 없어 실행하지 못한 검사이며 통과로 세지 않는다. 통합 기준에서 건너뛴 것은 그 서버에 PR #9의 AI응용학과 규칙과 원광 엔진이 없어서다. 아래 표의 근거는 모두 최신 합본 실행의 검사 이름이다.

대역은 두 곳에만 썼다. 문항 생성은 가짜 모델이다. 추천 엔진 자리에는 `W2-INT01-ENGINE-READY`에서 정해 둔 답을, `W2-P3-AI-FAILURE`와 `W2-INT04-PDF-AGAIN`에서 실패를 내는 대역을 넣었다. 나머지는 실제 서버와 DB의 응답이다.

## PR #9 후속 지시와 결과

| 지시 | 실제 화면 | 근거 |
|---|---|---|
| CSV 승인 후 15/9/6, 계획 승인 후 예상 3→0, 확정 6 유지 | 기준 15·확정 9·확정 잔여 6·예상 잔여 3. 필수 과목을 승인한 뒤 확정 잔여 6 그대로, 예상 잔여 0 | `W2-REAL-BASIS`, `W2-REAL-PLANNED` |
| 불명 코드로 전환하면 이전 결과 없이 사유와 출처 | 위 학생의 졸업 점검을 연 채 제2트랙 코드를 모르는 학생으로 전환했다. 새 응답을 붙잡아 둔 동안에도 이전 학생의 값이 없다. 전부 "확인 필요"이고, 제1·제2트랙 코드를 확인하라는 사유와 학교 공식 안내 링크가 나온다. 과목 추천 0개, 저장 0회. 통합 기준에서도 결과는 같고 사유의 문구만 다르다(이수 기록의 완전성과 학번·소속·트랙을 확인하라는 문구) | `W2-P3-UNKNOWN-CODE` · [화면](evidence/integration/w2-p3-unknown-code.png) |
| AI응용학과 25학번·2027-02, 6학기 면제 승인 | 승인된 학생은 캡스톤 충족, 기업연계 부족 1건. 같은 조건에서 승인을 기다리는 학생은 둘 다 부족. 전체 판정은 두 학생 모두 "확인 필요" | `W2-P3-AI-WAIVER` · [화면](evidence/integration/w2-p3-ai-waiver.png) |
| 엔진에 `TimeoutError` 주입, 규칙 후보 유지, 상태 표시 | "과목 추천을 만들지 못했습니다"를 알린다. 필수 과목·근거·잔여 18학점이 남고 승인된다. 자동 재시도 0회. 서버 로그의 원인도 `TimeoutError` | `W2-P3-AI-FAILURE` · [화면](evidence/integration/w2-p4-engine-failed.png) |
| API 결합 전후 같은 브라우저에서 1주차 PDF 회귀 | 결합 전(이 브랜치만)과 후(통합 기준, 최신 합본) 모두 1주차 검사 23개 통과, 같은 Chrome 159.0.8154.113. 추천 엔진이 실패한 서버에서도 같은 브라우저로 PDF → 풀이 → 서버 재시작 뒤 결과 복원 | `PLAY-SUBMIT-RESULT`, `SERVER-RESTART-RESTORE`, `W2-INT04-PDF-AGAIN` |
| 생략을 통과로 세지 않고 JSON과 SHA를 남김 | 세 결과 파일에 화면·서버 SHA와 건너뛴 이유가 있다 | [최신 합본](evidence/integration/results.json), [통합 기준](evidence/base/results.json), [이 브랜치만](evidence/own-branch/results.json) |

AI응용학과 두 학생과 코드를 모르는 학생은 팀장의 인수 검사와 같은 조건으로 지어낸 학적이다. 서버가 가상 표시가 없는 학생에게만 공식 규칙을 적용해서 가상 표시를 껐을 뿐, 실제 학생 기록이 아니며 E2E의 임시 DB에만 있다.

## 01 이력 입력과 가져오기

변경: [`frontend/src/history/`](../../../../frontend/src/history/), [`src/api/client.ts`](../../../../frontend/src/api/client.ts), [`src/session/`](../../../../frontend/src/session/)

재겸의 실행기 제안 `b1c57bc`는 "서버에 이력 migration이 있으면 저장 흐름까지 검사한다"는 한 줄이다. 같은 판단이 이미 [`run.mjs`](../../../../frontend/e2e/run.mjs)에 들어 있어 따로 옮길 변경이 없다. 저장을 흉내 내던 시제품은 지웠다.

| 입력·조작 | 기대 | 실제 (서버 재조회 포함) | 근거 |
|---|---|---|---|
| 목표·비교과·이력이 모두 빈 `SYN-STU-01`이 추천을 엶 | 시작되고 저장 없음 | 추천 화면이 열림, 저장 요청 0회 | `W2-P1-START-EMPTY` |
| 합성 CSV 4행(1행은 학점 오류) 미리보기 → 취소 | 서버 0건 | 취소 전후 이력·로드맵 응답이 같음, 저장 요청 0회 | `W2-P2-CSV-PREVIEW-CANCEL` · [화면](evidence/integration/w2-p2-csv-preview.png) |
| 오류 행의 학점을 3으로 고치고, 목표·비교과는 비운 채 승인 | 고친 값으로 한 번 저장 | 저장 1회. 서버 version 1, 4행(고친 행 3학점), 목표 `null`, 활동 0개 | `W2-P2-CSV-SAVE-RESTORE` |
| 새로고침 → 같은 파일을 다시 고름 → 같은 과목을 서버에 바로 보냄 | 복원, 중복 차단 | 4행 복원. 화면은 "가져올 수 있음 0행", 서버는 400 `DUPLICATE_RECORD`, 이력 그대로 | `W2-P2-CSV-SAVE-RESTORE` |
| 손상 파일, 다른 학생ID가 든 파일 | 파일째 거부 | 둘 다 거부. 다른 학생의 ID를 화면에 보이지 않음 | `W2-P2-CSV-BAD-FILES` |
| 과목·동아리·자격증·포트폴리오를 직접 입력하고 저장을 두 번 누름 | 1회 저장·복원, 추천 시작 | 저장 1회, 복원됨, 고른 역량이 추천 근거로 표시 | `W2-P1-DIRECT-INPUT`, `W2-P1-INPUT-SAVE-RESTORE` |
| 화면이 모르는 사이 학생이 바뀐 뒤 저장 | 누구에게도 저장 안 함 | 화면은 저장 요청 0회, 서버에 바로 보내면 409 `STUDENT_CHANGED` | `W2-P2-STUDENT-CHANGED` |

## 02 2027-1 이후 계획

변경: [`frontend/src/roadmap/`](../../../../frontend/src/roadmap/) (새 파일 `GraduationSection.tsx`)

| 입력·조작 | 기대 | 실제 | 근거 |
|---|---|---|---|
| 과목 학기 수정(2027-1→2027-2), 삭제, 재추가 | 단계마다 저장 | version 4→5→6, 새로고침 뒤 유지 | `W2-P1-PLAN-EDIT-READD` |
| 교외 활동 추가, 이름·학기 수정, 삭제, 재추가 | 과목과 같은 version으로 저장 | version 7→8→9→10, 과목은 그대로 | `W2-P1-EXTERNAL-ACTIVITY` |
| 브라우저를 닫고 새 브라우저로 재접속(쿠키 유지) | 그대로 복원 | 과목 2개, 활동 2개, 이력과 서버 응답이 모두 같음 | `W2-P1-RECONNECT` |
| 2026-2에 열린 과목을 2027-1에 저장 | 개설 확정으로 표시하지 않음 | "2027-1 개설 미확인 (2026-2 개설 참고)". 새로고침 뒤에도 같음 | `W2-REAL-PLANNED`, `W2-P2-REQUIRED-APPROVE` |
| 과목과 활동의 학기에 `2027-3`, `2026-2` 입력 | 거부 | 화면이 이유와 함께 거부. 서버에 바로 보내면 400(`INVALID_INPUT`, `PLAN_TERM_PAST`), 계획 그대로 | `W2-P1-INVALID-TERM` |
| 다른 탭이 먼저 저장한 뒤 저장 | 덮어쓰지 않음 | 409 → 최신본 표시 → 다시 적용해 저장 | `ROADMAP-409-REBASE` |

## 03 추천 승인

변경: [`frontend/src/approval/`](../../../../frontend/src/approval/) (새 파일 `recommendationsApi.ts`)

- **기본 경로:** 표본(`loadDemoRecommendations`) 대신 지금 학생으로 `GET /api/recommendations`를 조회한 결과만 보인다. 합성 표본은 엔진이 없을 때 "화면 확인용 합성 표본 과목도 보기"를 켜야만 나온다.
- **재겸 제안과 대조:** `recommendations-api.patch`의 조회 방식은 같게 넣었다. 404를 표본으로 바꾸는 부분은 쓰지 않았다. 표본이 학생의 추천처럼 보이기 때문이다. 비교는 [인계 문서](handover/server-contract.md)에 있다.
- **실제 후보:** 엔진이 없는 서버는 졸업 규칙이 고른 필수 과목 `SYN-BASIC-01`만 준다. 아래 `W2-REAL-*`는 이 후보로 확인했다. 원광 엔진을 연결하면 전공·교양이 함께 나오며, 이 후보로도 확인했다.

| 입력·조작 | 기대 | 실제 | 근거 |
|---|---|---|---|
| 미리보기와 승인 화면을 열었다 취소 | 쓰기 0회 | 저장 요청 0회, version 그대로 | `W2-REAL-CANCEL` |
| 추천을 받은 뒤 이력이 바뀜 → 승인 | 저장하지 않음 | 409 `HISTORY_CHANGED`, 추천을 다시 받게 함 | `W2-REAL-HISTORY-CHANGED` · [화면](evidence/integration/w2-real-history-changed.png) |
| 화면이 모르는 사이 학생이 바뀜 → 승인 | 무효 | 저장 요청 0회, 새 학생의 추천으로 바뀜 | `W2-REAL-STALE-SCOPE` |
| 승인 직전 다른 탭이 저장 → 다시 비교 → 재승인을 두 번 누름 | 409 뒤 한 번만 저장 | 409에서 version 2 유지, 재승인 저장 1회로 version 3, 다른 탭의 변경 유지 | `W2-REAL-409-REAPPROVE` |
| 저장 응답이 늦는 사이 학생 전환 | 늦은 응답 무효 | 새 학생의 화면과 로드맵(version 1)이 그대로 | `W2-REAL-LATE-RESPONSE` |
| **원광 엔진**이 준 전공·교양과 비교과를 골라 취소 → 다시 열어 승인을 두 번 누름 | 취소 0회, 고른 것만 한 번 저장 | 후보 5개와 이유가 화면에 나옴. 취소 0회, 저장 1회, 새로고침 뒤 유지, 개설은 미확인 | `W2-INT01-REAL-ENGINE` · [화면](evidence/integration/w2-int01-real-engine.png) |
| **원광 엔진** + 필수 과목이 남은 학생 | 졸업 점검과 같은 규칙·이유, 승인 뒤 필수에서 빠짐 | `SYN-BASIC-01`이 같은 규칙과 이유로 맨 앞. 승인 뒤 필수 후보에서 빠지고 확정 잔여 6 유지. 계획에 넣은 과목을 다시 골라도 저장되지 않음 | `W2-INT02-REAL-ENGINE` · [화면](evidence/integration/w2-int02-real-engine.png) |

남은 것: ① 기본 경로를 바꾼 것에 대한 김우영의 확인. `load`를 넘기는 방식이라 우영 파일은 고치지 않았다. ② 원광 엔진이 통합 브랜치에 병합된 뒤 그 SHA에서 같은 검사를 다시 실행.

## 04 통합 E2E

변경: [`frontend/e2e/`](../../../../frontend/e2e/) (`week2.mjs`, `run.mjs`, `fixture_app.py`, `seed_students.py`), [`src/app/router.test.tsx`](../../../../frontend/src/app/router.test.tsx)

건너뛰던 세 검사를 실제 화면 값의 비교로 바꿨다. 졸업 점검을 여는 검사는 모두 영역마다 판정·이유·공식 링크가 서버 응답과 같은지도 비교한다.

| 검사 | 입력 | 기대 (손 계산) | 실제 화면 |
|---|---|---|---|
| `W2-P2-GRADUATION-REMAINING` | 합성 CSV 승인. 이수 3+3, 수강 중 3+2, 기준 24 | 확정 6·잔여 18, 예상 11·잔여 13, 미이수 `SYN-BASIC-01` | 같음 · [화면](evidence/integration/w2-p2-graduation.png) |
| `W2-P3-EXCEPTION-DETAIL` | `SYN-STU-03`: 학번 미확인, 편입, 예외 여부 미확인 | 충족·잔여 숫자 없이 이유와 출처 | 7개 영역 모두 "확인 필요"와 이유·출처. 잔여는 숫자로 나오지 않음 · [화면](evidence/integration/w2-p3-graduation.png) |
| `W2-P3-AI-FAILURE` | 서버의 엔진 자리에 항상 `TimeoutError`를 내는 대역 | 규칙 후보와 잔여 유지, 자동 재시도 없음 | 필수 과목·근거·잔여 18학점 유지, 승인됨, 재시도 0회 · [화면](evidence/integration/w2-p4-engine-failed.png) |

팀장 기준값(제1트랙 15학점 중 이수 9, 수강 중 3)도 확인했다. `sunhan-graduation.json`의 합성 학적과 인정 기록을 임시 DB에 넣고, 이력은 CSV로 승인했다.

| 시점 | 확정 | 확정 잔여 | 예상 | 예상 잔여 | 근거 |
|---|---|---|---|---|---|
| CSV 승인 뒤 | 9 | 6 | 12 | 3 | `W2-REAL-BASIS` · [화면](evidence/integration/w2-real-before.png) |
| `SYN-BASIC-01`을 2027-1에 승인한 뒤 | 9 | 6 | 15 | 0 | `W2-REAL-PLANNED` · [화면](evidence/integration/w2-real-after.png) |

- **1주차 흐름:** PDF 업로드 → 문항 검수 → 풀이 → 결과 → 서버 재시작 뒤 복원까지 23개 통과(`PLAY-SUBMIT-RESULT`, `SERVER-RESTART-RESTORE` 등).
- **데스크톱:** 1280×900 Chrome. 위 결과 전부.
- **모바일 에뮬레이션:** 360×800 터치 에뮬레이션에서 가로 넘침 없음(`W2-LAYOUT-360`, `LAYOUT-360`) · [이력](evidence/integration/w2-360-history.png) [승인](evidence/integration/w2-360-approval.png) [로드맵](evidence/integration/w2-360-roadmap.png)
- **실제 기기:** 확인 불가. 이 PC에 연결된 휴대폰이 없다.

### 조건이 빠지면 실패하는가

화면과 검사 코드의 사본에 결함을 하나씩 넣고 같은 E2E를 돌렸다. 열두 개 모두 실패했고 사유가 기록됐다.

| 넣은 결함 | 실패한 검사와 기록된 사유 |
|---|---|
| 예상 잔여 칸에 확정 잔여를 표시 | `W2-REAL-BASIS` "확정·예상 잔여가 기준값과 다릅니다." |
| 판정 이유를 숨김 | `W2-P3-EXCEPTION-DETAIL`, `W2-P3-AI-WAIVER` "판정 이유가 서버와 다르거나 출처가 없습니다." |
| 엔진이 실패하면 규칙 후보도 숨김 | `W2-P3-AI-FAILURE` "엔진이 실패하자 규칙이 고른 필수 과목이 사라졌습니다." |
| 합성 표본을 기본으로 표시 | `W2-P1-START-EMPTY` "기본 화면에 합성 표본 과목이 섞였습니다." |
| 승인 전 학생 재확인을 뺌 | `W2-REAL-STALE-SCOPE` "다른 학생 상태에서 저장됐습니다." |
| 이중 클릭 방지를 뺌 | `W2-REAL-409-REAPPROVE` "다시 승인한 과목이 한 번만 저장되지 않았습니다.", `W2-INT01-REAL-ENGINE`도 실패 |
| 졸업 점검이 새 응답을 기다리는 동안 이전 결과를 계속 표시 | `W2-P3-UNKNOWN-CODE` "새 학생의 응답을 기다리는 동안 이전 학생의 결과가 보입니다." |
| 공식 출처 링크를 숨김 | `W2-P3-UNKNOWN-CODE`, `W2-P3-AI-WAIVER` "공식 출처 링크가 서버와 다릅니다." |
| 증빙 항목의 잔여를 0건으로 표시 | `W2-P3-AI-WAIVER` "캡스톤 판정이 면제 승인 여부와 다릅니다." |
| `TimeoutError`가 아닌 오류를 주입 | `W2-P3-AI-FAILURE` "서버 로그의 실패 원인이 주입한 TimeoutError가 아닙니다." |
| 엔진이 준 이유를 숨김 | `W2-INT01-REAL-ENGINE` "엔진이 준 후보나 이유가 화면에 없습니다." |
| 이미 계획한 과목의 재승인을 허용 | `W2-INT02-REAL-ENGINE` 중복 안내를 찾다가 시간 초과 |

단위 검사에도 결함 55개를 하나씩 넣었고 모두 잡혔다.

### 실행기에서 고친 것

- **결과 파일이 사라지던 결함:** 막 끝낸 서버가 임시 DB를 아직 잡고 있으면, 삭제 오류 때문에 검사가 통과하고도 `results.json` 없이 종료 코드 1로 끝났다. DB를 일부러 잠가 두고 재현했다. 이제 결과를 먼저 쓰고 삭제는 다시 시도하며, 그래도 안 되면 폴더 이름만 알린다.
- **끝난 뒤 10초를 더 기다리던 것**을 없앴다.
- **Windows의 Node 24.15.0에서 실행기가 스스로 꺼지던 문제:** 부하를 주고 2주차 흐름을 40회 돌리자 3회가 결과 파일 없이 끊겼다(종료 코드 `3221226505`). 세 번 모두 서버가 뜨기를 기다리며 접속을 되풀이하던 중이었다. libuv의 [알려진 결함](https://github.com/libuv/libuv/pull/5107)과 종료 코드와 지점이 같으며, 이 결함은 Node 24.16.0에서 고쳐졌다. 접속을 되풀이하지 않고 서버의 준비 로그를 기다리게 바꿨고, 같은 조건의 40회는 끊기지 않고 모두 45개를 통과했다. 접속 자체를 없앨 수는 없으므로 실행기가 이 버전에서 주의를 출력하고 [README](../../../../frontend/README.md)에 24.16.0 이상을 권했다.

### `/lab` 검사의 간헐 실패

검수에서 한 번 나온 실패는 화면 결함이 아니라 검사의 시간 제한 때문으로 보인다. 이 검사만 실험 모듈을 처음 불러오는데, 그 첫 로딩을 일부러 1.5초 늦추면 같은 검사 하나가 똑같이 실패한다(제한 1초). 모듈을 미리 불러오게 고친 뒤에는 같은 지연에서도 16개가 모두 통과한다. 검수한 PC의 기록이 없어 그때의 원인이 이것이었다고 단정하지는 않는다.

## 보안 점검

담당 코드에서 높음·중간 위험은 찾지 못했다.

| 확인한 것 | 결과 |
|---|---|
| 이력·계획에 적은 HTML, `javascript:` 링크 | 글자로만 표시. 링크는 화면과 서버가 모두 거부 (`W2-SEC-STORED-TEXT`) |
| 다른 소유자가 같은 학생을 고르거나 남의 로드맵·기록 ID를 보냄 | 보이지 않고, 읽기와 저장이 모두 거부됨. 화면 코드는 세션 쿠키를 읽을 수 없음 (`W2-SEC-OWNER-ISOLATION`) |
| 면제 승인을 기다리는 학생이 활동 이름이나 요청에 승인 증빙 코드를 적음 | 면제되지 않음. 활동은 활동으로만 저장되고, 증빙 칸이 든 요청은 서버가 400으로 거부 (`W2-SEC-SELF-APPROVAL`) |
| CSV 칸에 `constructor` 같은 값 | **고친 결함.** 이력 화면이 멈추던 문제를 막고 단위 검사를 더함 |
| CSV 원본 | 브라우저에서만 읽음. 서버로 보내는 것은 학생이 고른 행뿐 |
| 의존성 | `npm audit` 0건 |
| 올린 자료 | 모두 합성. 근거 파일에 쿠키·토큰·키·로컬 경로가 없음 |

서버 응답에 보안 헤더가 없는 점은 재겸에게 권고로 남겼다([인계 문서](handover/server-contract.md) 5절).

## 통합 게이트에 쓸 수 있는 근거

판정은 팀장 몫이다. 보인 것과 빠진 것만 적는다.

| 게이트 | 보인 것 | 빠진 것 |
|---|---|---|
| W2-INT-01 | 목표 없는 학생의 직접 입력 → 원광 엔진의 전공·교양과 비교과 선택 → 승인한 것만 2027-1에 저장·복원 | 실제 학교 과목 자료(합성 과목 목록으로만 확인). 기본 시연 학생 중에는 조건이 맞는 학생이 없음(아래 요청) |
| W2-INT-02 | CSV 승인 → 필수 미이수와 확정·예상 잔여. 과거 개설을 확정으로 표시하지 않음 | 실제 학교 과목 자료(합성으로만 확인) |
| W2-INT-03 | 예외 학생의 이유·출처, 취소 저장 0회, 전환 뒤 이전 학생 자료 없음 | 없음 (로컬·합성 기준) |
| W2-INT-04 | 엔진 시간 초과에도 규칙 추천·근거·잔여 유지, 그 상태에서 1주차 흐름, 빌드 | 실제 AI 오류, 배포 URL·SHA |

## 다시 실행하기

환경: Windows 11, Node 24.15.0(Windows에서는 24.16.0 이상을 권함), Python 3.12.10, Chrome 159.0.8154.113, playwright-core 1.66.1.

```bash
# 저장소 루트에서. 두 서버를 옆 폴더에 꺼낸다
git fetch origin
git worktree add --detach ../track-fit-int a6fb234       # 통합 기준
git worktree add --detach ../track-fit-latest 114b80e    # 최신 합본: 원광 엔진 + PR #9 규칙
git -C ../track-fit-latest merge --no-edit 34690ac
python -m pip install -r ../track-fit-int/requirements-server-dev.txt

cd frontend
npm ci
npm run verify
npm run e2e -- --skip-build --python <python> --server-root ../../track-fit-latest   # 최신 합본
npm run e2e -- --skip-build --python <python> --server-root ../../track-fit-int      # 통합 기준
npm run e2e -- --skip-build --python <python>                                         # 이 브랜치만
```

- **통합 브랜치에 합칠 때:** 이 PR을 `a6fb234`나 최신 합본에 합치면 `frontend/e2e/run.mjs` 한 곳만 충돌한다. 이 PR의 내용을 고르면 된다. 다른 담당 파일은 바뀌지 않는다.
- 자료: `SYN-STU-01~03`과 `SYN-*` 과목(서버 시드), `SYN-STU-E2E-*` 다섯 명(E2E가 임시 DB에만 넣음), [`gihoon-history.csv`](../../../../fixtures/week-02/gihoon-history.csv).
- 시계: 서버 2026-12-17 09:00, 2주차 브라우저 2026-12-26 12:00 KST로 고정한다. 비교과 표본의 모집 기간에 맞춘 값이다.
- 실패 조건: 저장 요청 수, 서버 version, 저장된 값, 화면 문구 중 하나라도 다르면 그 검사는 실패이고 종료 코드는 1이다. 사유는 `results.json`의 `error`에 남는다. 서버나 빌드를 준비하지 못하면 2다.
- 결과 파일에 적힌 최신 합본의 서버 SHA `c424600`는 위 명령으로 만든 로컬 병합 커밋이라 원격에 없다. 내용이 같은지는 `git -C ../track-fit-latest rev-parse HEAD^{tree}`가 `6cb6e67069dd`인지로 확인한다.
- Python(최신 합본, 서버 코드는 바꾸지 않음): `tests/server` 99개, `tests/week1` 24개, `tests/week2`(원광) 7개, `tests/planning` 61개, 팀장 인수 검사 `check_graduation_handoff` 3개 통과.

## 실행하지 못한 것

| 항목 | 이유 | 후속 담당 |
|---|---|---|
| 실제 휴대폰 | 이 PC에 연결된 기기가 없음(USB 휴대 기기 0개, `adb` 없음) | 신기훈. 배포 주소가 나오면 확인 |
| HTTPS 배포본 | PR #7·#8을 합친 배포본이 없음 | 김재겸 `W2-JG-04` |
| 추천의 AI 설명, 실제 OpenAI 오류 | 원광 엔진의 AI 설명은 서버에 연결되지 않음. 비용이 드는 호출은 하지 않고 실패를 주입해 확인 | 김원광 `W2-WG-03` |
| 추천의 순위와 품질 | 합성 과목 5개로 연결과 저장만 확인. 실제 학교 과목 자료가 없음 | 김원광 `W2-WG-02`, 김선한 |
| `tests/planning`의 `test_graduation_w2.py`, `test_export_catalog.py` | 이 PC의 검사 환경에 `pytest`가 없음 | 팀장 보고서에 `d540fb6`에서 `pytest` 121개를 통과한 기록이 있음 |
| 1주차 손·음성 입력 최소 실험 | 이번 범위가 아니어서 하지 않음 | 신기훈 |

## 다른 담당에게

| 담당 | 요청 |
|---|---|
| 김우영 | ① 추천 기본 경로를 서버 응답으로 바꾼 방식(`load` 주입)을 확인해 달라. ② 확정·예상 잔여 표를 로드맵 화면에 넣었다. `W2-WY-03`에서 추천 화면에도 만들면 겹치니 어디에 둘지 정하자. ③ `결과·기록`에서 여는 추천은 아직 합성 표본이다. `/recommendations`로 연결해 달라. ④ `PlanCandidate`에 추천 이유와 출처를, `Recommendations`에 관심 분야 초기값을 받을 자리를 넣어 달라 |
| 김재겸 | [인계 문서](handover/server-contract.md) 5절의 세 가지. 모두 없어도 화면은 동작한다 |
| 김원광 | `114b80e`를 고치지 않고 붙여 봤고 화면에서 고르기·승인까지 된다. 두 가지만 봐 달라. ① 2027-1 계획에 넣은 과목이 탐색 후보로 다시 나온다(승인 화면이 중복 저장은 막는다). ② 이유에 역량 ID가 영어 그대로 나온다("역량 연습: presentation"). 화면의 이름은 "발표"다 |
| 김재겸·김선한 | 기본 시연 자료에 **목표가 없고 트랙이 확인된** 학생이 없다. `SYN-STU-01`은 트랙을 몰라 원광 엔진이 전공을 내지 않는다. W2-INT-01을 기본 자료로 시연하려면 그런 합성 학생이 하나 필요하다. E2E는 임시 DB의 `SYN-STU-E2E-15`로 확인했다 |
| 김선한 | 감사 러너 `tools/audit/gh_browser.mjs`가 `GH-INVALID-TERM-PRESERVED`에서 멈춘다. `2027-3`이 편집본에 남기를 기대하는 검사인데 이제 화면이 먼저 거부한다. 기대값을 "거부하고 다른 편집본은 유지"로 바꿔 달라 |
