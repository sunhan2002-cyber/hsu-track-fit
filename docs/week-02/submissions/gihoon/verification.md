# 신기훈 2주차 보완 검증 (W2-GH-01~04)

- 요청: [팀장 보완 요청](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/cc8a42b/docs/week-02/reviews/20261228/gihoon.md) (검수 시점 `6edfb83`), [과제 지시서](../../assignments/gihoon.md). 2026-12-28 KST
- 검증한 화면 코드: `c4a21a6` ([PR #7](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/7), `w2/gihoon/history-plan`)
- 검증한 서버: 통합 기준 `a6fb234`. 서버 코드는 [PR #8](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/8) `8ae7ebc`와 같다

**01·02·04는 완료, 03은 부분 완료다.** 통합 기준 서버에 붙여 로컬에서 실행한 판정이다. PR #8이 없는 서버에서는 이력·비교과 저장, 졸업 점검, 실제 추천이 켜지지 않는다. 실제 휴대폰과 HTTPS 배포본은 실행하지 못해 확인 불가다.

| 번호 | 판정 | 구현 | 자동검사 | 로컬 실행 | 배포 | 남은 의존 |
|---|---|---|---|---|---|---|
| 01 이력 입력 | 완료 | 있음 | 통과 | 통과 | 확인 불가 | PR #8 병합 |
| 02 2027-1 계획 | 완료 | 있음 | 통과 | 통과 | 확인 불가 | PR #8 병합 |
| 03 추천 승인 | **부분 완료** | 있음 | 통과 | 서버가 실제로 주는 후보(필수 과목)로 통과. 엔진 후보는 대역으로만 확인 | 확인 불가 | 김우영과 합의, 원광 엔진 `W2-WG-02`·`04` |
| 04 통합 E2E | 완료 | 있음 | 통과 | 건너뛴 검사 없이 통과 | 확인 불가 | 실제 휴대폰, `W2-JG-04` |

## 실행한 것

| 실행 | 구성 | 결과 |
|---|---|---|
| **통합 기준** | 이 PR의 화면 + `a6fb234`의 서버. 새 임시 SQLite, 설치된 Chrome | E2E 62개 통과, 실패 0, 건너뜀 0 ([결과](evidence/integration/results.json)) |
| 임시 병합본 | `a6fb234`에 이 PR을 합친 뒤 `npm run verify`, `npm run e2e` | 단위 244개 통과, E2E 62개 통과, 실패 0, 건너뜀 0 |
| 팀장 최신 코드 | 통합 기준 서버에 PR #9 `cc8a42b`의 졸업 규칙을 얹음 | E2E 62개 통과, 실패 0, 건너뜀 0 |
| 이 브랜치만 | 이 브랜치에 든 서버(PR #8 병합 전) | E2E 42개 통과, 실패 0, 21개 건너뜀 ([결과](evidence/own-branch/results.json)) |

건너뜀은 서버에 기능이 없어 실행하지 못한 검사이며 통과로 세지 않는다. 아래 표의 근거는 모두 통합 기준 실행의 검사 이름이다.

대역은 두 곳에만 썼다. 문항 생성은 가짜 모델이고, `W2-INT01-ENGINE-READY`와 `W2-P3-AI-FAILURE`는 추천 엔진 자리에 대역을 넣었다. 나머지는 실제 서버와 DB의 응답이다.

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
- **실제 후보:** 지금 서버가 실제로 주는 과목 후보는 졸업 규칙이 고른 필수 과목 `SYN-BASIC-01`이다. 아래는 이 후보로 확인했다.

| 입력·조작 | 기대 | 실제 | 근거 |
|---|---|---|---|
| 미리보기와 승인 화면을 열었다 취소 | 쓰기 0회 | 저장 요청 0회, version 그대로 | `W2-REAL-CANCEL` |
| 추천을 받은 뒤 이력이 바뀜 → 승인 | 저장하지 않음 | 409 `HISTORY_CHANGED`, 추천을 다시 받게 함 | `W2-REAL-HISTORY-CHANGED` · [화면](evidence/integration/w2-real-history-changed.png) |
| 화면이 모르는 사이 학생이 바뀜 → 승인 | 무효 | 저장 요청 0회, 새 학생의 추천으로 바뀜 | `W2-REAL-STALE-SCOPE` |
| 승인 직전 다른 탭이 저장 → 다시 비교 → 재승인을 두 번 누름 | 409 뒤 한 번만 저장 | 409에서 version 2 유지, 재승인 저장 1회로 version 3, 다른 탭의 변경 유지 | `W2-REAL-409-REAPPROVE` |
| 저장 응답이 늦는 사이 학생 전환 | 늦은 응답 무효 | 새 학생의 화면과 로드맵(version 1)이 그대로 | `W2-REAL-LATE-RESPONSE` |
| 전공·교양·비교과를 함께 승인 | 고른 것만 한 번 저장 | 저장 1회, 새로고침 뒤 유지. **전공·교양 후보는 대역 엔진이 준 것이다** | `W2-INT01-ENGINE-READY` · [화면](evidence/integration/w2-int01-engine-ready.png) |

남은 것: ① 기본 경로를 바꾼 것에 대한 김우영의 확인. `load`를 넘기는 방식이라 우영 파일은 고치지 않았다. ② 원광 엔진이 고른 전공·교양 후보로 다시 확인.

## 04 통합 E2E

변경: [`frontend/e2e/`](../../../../frontend/e2e/) (`week2.mjs`, `run.mjs`, `fixture_app.py`, `seed_students.py`), [`src/app/router.test.tsx`](../../../../frontend/src/app/router.test.tsx)

건너뛰던 세 검사를 실제 화면 값의 비교로 바꿨다.

| 검사 | 입력 | 기대 (손 계산) | 실제 화면 |
|---|---|---|---|
| `W2-P2-GRADUATION-REMAINING` | 합성 CSV 승인. 이수 3+3, 수강 중 3+2, 기준 24 | 확정 6·잔여 18, 예상 11·잔여 13, 미이수 `SYN-BASIC-01` | 같음 · [화면](evidence/integration/w2-p2-graduation.png) |
| `W2-P3-EXCEPTION-DETAIL` | `SYN-STU-03`: 학번 미확인, 편입, 예외 여부 미확인 | 충족·잔여 숫자 없이 이유와 출처 | 7개 영역 모두 "확인 필요"와 이유·출처. 잔여는 숫자로 나오지 않음 · [화면](evidence/integration/w2-p3-graduation.png) |
| `W2-P3-AI-FAILURE` | 서버의 엔진 자리에 항상 실패하는 대역 | 규칙 후보와 잔여 유지, 자동 재시도 없음 | 필수 과목·근거·잔여 18학점 유지, 승인됨, 재시도 0회 · [화면](evidence/integration/w2-p4-engine-failed.png) |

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

화면 코드 사본에 결함을 하나씩 넣고 같은 E2E를 돌렸다. 여섯 개 모두 실패했고 사유가 기록됐다.

| 넣은 결함 | 실패한 검사와 기록된 사유 |
|---|---|
| 예상 잔여 칸에 확정 잔여를 표시 | `W2-REAL-BASIS` "확정·예상 잔여가 기준값과 다릅니다." |
| 판정 이유를 숨김 | `W2-P3-EXCEPTION-DETAIL` "이유나 출처가 없습니다." |
| 엔진이 실패하면 규칙 후보도 숨김 | `W2-P3-AI-FAILURE` "엔진이 실패하자 규칙이 고른 필수 과목이 사라졌습니다." |
| 합성 표본을 기본으로 표시 | `W2-P1-START-EMPTY` "기본 화면에 합성 표본 과목이 섞였습니다." |
| 승인 전 학생 재확인을 뺌 | `W2-REAL-STALE-SCOPE` "다른 학생 상태에서 저장됐습니다." |
| 이중 클릭 방지를 뺌 | `W2-REAL-409-REAPPROVE` "다시 승인한 과목이 한 번만 저장되지 않았습니다." |

단위 검사에도 결함 55개를 하나씩 넣었고 모두 잡혔다.

### `/lab` 검사의 간헐 실패

검수에서 한 번 나온 실패는 화면 결함이 아니라 검사의 시간 제한 때문으로 보인다. 이 검사만 실험 모듈을 처음 불러오는데, 그 첫 로딩을 일부러 1.5초 늦추면 같은 검사 하나가 똑같이 실패한다(제한 1초). 모듈을 미리 불러오게 고친 뒤에는 같은 지연에서도 16개가 모두 통과한다. 검수한 PC의 기록이 없어 그때의 원인이 이것이었다고 단정하지는 않는다.

## 보안 점검

담당 코드에서 높음·중간 위험은 찾지 못했다.

| 확인한 것 | 결과 |
|---|---|
| 이력·계획에 적은 HTML, `javascript:` 링크 | 글자로만 표시. 링크는 화면과 서버가 모두 거부 (`W2-SEC-STORED-TEXT`) |
| 다른 소유자가 같은 학생을 고르거나 남의 로드맵·기록 ID를 보냄 | 보이지 않고, 읽기와 저장이 모두 거부됨. 화면 코드는 세션 쿠키를 읽을 수 없음 (`W2-SEC-OWNER-ISOLATION`) |
| CSV 칸에 `constructor` 같은 값 | **고친 결함.** 이력 화면이 멈추던 문제를 막고 단위 검사를 더함 |
| CSV 원본 | 브라우저에서만 읽음. 서버로 보내는 것은 학생이 고른 행뿐 |
| 의존성 | `npm audit` 0건 |
| 올린 자료 | 모두 합성. 근거 파일에 쿠키·토큰·키·로컬 경로가 없음 |

서버 응답에 보안 헤더가 없는 점은 재겸에게 권고로 남겼다([인계 문서](handover/server-contract.md) 5절).

## 통합 게이트에 쓸 수 있는 근거

판정은 팀장 몫이다. 보인 것과 빠진 것만 적는다.

| 게이트 | 보인 것 | 빠진 것 |
|---|---|---|
| W2-INT-01 | 목표 없는 학생의 직접 입력 → 전공·교양·비교과 선택 → 승인한 것만 2027-1에 저장·복원 | 실제 엔진이 고른 전공·교양 후보 |
| W2-INT-02 | CSV 승인 → 필수 미이수와 확정·예상 잔여. 과거 개설을 확정으로 표시하지 않음 | 실제 학교 과목 자료(합성으로만 확인) |
| W2-INT-03 | 예외 학생의 이유·출처, 취소 저장 0회, 전환 뒤 이전 학생 자료 없음 | 없음 (로컬·합성 기준) |
| W2-INT-04 | 엔진 실패에도 규칙 추천·근거·잔여 유지, 1주차 흐름, 빌드 | 실제 AI 오류, 배포 URL·SHA |

## 다시 실행하기

환경: Windows 11, Node 24.15.0, Python 3.12.10, Chrome 159.0.8154.113, playwright-core 1.66.1.

```bash
# 저장소 루트에서. 통합 기준 서버를 옆 폴더에 꺼낸다
git fetch origin
git worktree add --detach ../track-fit-int a6fb234
python -m pip install -r ../track-fit-int/requirements-server-dev.txt

cd frontend
npm ci
npm run verify
npm run e2e -- --skip-build --python <python> --server-root ../../track-fit-int   # 통합 기준
npm run e2e -- --skip-build --python <python>                                      # 이 브랜치만
```

- **통합 브랜치에 합칠 때:** 이 PR을 `a6fb234`에 합치면 `frontend/e2e/run.mjs` 한 줄만 충돌한다. 이 PR의 줄을 고르면 된다. 다른 담당 파일은 바뀌지 않는다.
- 자료: `SYN-STU-01~03`과 `SYN-*` 과목(서버 시드), `SYN-STU-E2E-EX`·`SYN-STU-E2E-15`(E2E가 임시 DB에만 넣음), [`gihoon-history.csv`](../../../../fixtures/week-02/gihoon-history.csv).
- 시계: 서버 2026-12-17 09:00, 2주차 브라우저 2026-12-26 12:00 KST로 고정한다. 비교과 표본의 모집 기간에 맞춘 값이다.
- 실패 조건: 저장 요청 수, 서버 version, 저장된 값, 화면 문구 중 하나라도 다르면 그 검사는 실패이고 종료 코드는 1이다. 사유는 `results.json`의 `error`에 남는다. 서버나 빌드를 준비하지 못하면 2다.
- Python(임시 병합본, 서버 코드는 바꾸지 않음): `tests/server` 99개, `tests/week1` 24개, `tests/planning` 61개 통과.

## 실행하지 못한 것

| 항목 | 이유 | 후속 담당 |
|---|---|---|
| 실제 휴대폰 | 이 PC에 연결된 기기가 없음(USB 휴대 기기 0개, `adb` 없음) | 신기훈. 배포 주소가 나오면 확인 |
| HTTPS 배포본 | PR #7·#8을 합친 배포본이 없음 | 김재겸 `W2-JG-04` |
| 실제 과목 추천 엔진 | 서버의 엔진 자리가 비어 있음(`not_connected`). 화면은 대역으로만 확인 | 김원광 `W2-WG-02`·`04` |
| 실제 OpenAI 오류 | 비용이 드는 호출을 하지 않음. 실패를 주입해 확인 | 김원광 `W2-WG-03` |
| `tests/planning/test_graduation_w2.py` | 이 PC의 검사 환경에 `pytest`가 없음 | 팀장 검수 기록에 `a6fb234`의 `pytest` 213개 통과가 있음 |
| 1주차 손·음성 입력 최소 실험 | 이번 범위가 아니어서 하지 않음 | 신기훈 |

## 다른 담당에게

| 담당 | 요청 |
|---|---|
| 김우영 | ① 추천 기본 경로를 서버 응답으로 바꾼 방식(`load` 주입)을 확인해 달라. ② 확정·예상 잔여 표를 로드맵 화면에 넣었다. `W2-WY-03`에서 추천 화면에도 만들면 겹치니 어디에 둘지 정하자. ③ `결과·기록`에서 여는 추천은 아직 합성 표본이다. `/recommendations`로 연결해 달라. ④ `PlanCandidate`에 추천 이유와 출처를, `Recommendations`에 관심 분야 초기값을 받을 자리를 넣어 달라 |
| 김재겸 | [인계 문서](handover/server-contract.md) 5절의 세 가지. 모두 없어도 화면은 동작한다 |
| 김원광 | 엔진이 `create_app(course_engine=...)`에 들어오면 대역 대신 그 엔진으로 03을 다시 확인하겠다 |
| 김선한 | 감사 러너 `tools/audit/gh_browser.mjs`가 `GH-INVALID-TERM-PRESERVED`에서 멈춘다. `2027-3`이 편집본에 남기를 기대하는 검사인데 이제 화면이 먼저 거부한다. 기대값을 "거부하고 다른 편집본은 유지"로 바꿔 달라 |
