# 김재겸 2주차 서버·학사 DB·이력·CI 검증

- 과제 `W2-JG-01~04` ([지시서](../../assignments/jaegyeom.md)). 2026-12-26 제출 뒤 [팀장 보완 지시](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/34690ac/docs/week-02/reviews/20261228/jaegyeom.md)를 반영해 2026-12-28 KST에 갱신했다. 아래 판정은 자체 판정이며 다시 검수받기 전이다.
- 서버 코드 `0e7fc1e` (`w2/jaegyeom/academic-api`, [PR #8](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/8)).
- 다섯 명의 코드를 합친 검증본 `6277e29` (`w2/jaegyeom/integration`): 위 코드 + 김선한 [PR #9](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/9) `34690ac` + 신기훈 [PR #7](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/7) `a702bf2`(김우영 `6619ca4` 포함) + 김원광 `114b80e`. **원광 엔진을 배포 진입점에 연결한 코드는 이 검증본에만 있다.**

| 작업 | 판정 | 확인한 것 | 남은 것 |
|---|---|---|---|
| W2-JG-01 | **부분 완료** | 재적재·수정판·충돌·분반·학기 분리. 팀장 인계 도구로 만든 1,489분반 규모의 가짜 자료 | 비공개 색인을 내가 받지 못했다. 실제 자료 적재는 팀장 PC에서만 확인됐다(팀장 기록) |
| W2-JG-02 | **완료** (팀장 판정도 완료) | 승인한 이력만 그 학생에게 저장. 중복·오류 행·다른 소유자·재요청·로그 | 신기훈 PR #7 병합 |
| W2-JG-03 | **부분 완료** | 확정·예상 잔여와 출처, 원광 엔진 연결, 조회 무저장, 409·401·404, 엔진 실패 시 규칙 유지, 승인 증빙 | 잔여 두 값의 화면 표시를 김우영과 합의, 원광 코드 병합과 아래 패치 |
| W2-JG-04 | **부분 완료** | 같은 커밋에서 1·2주차 화면 검사 68개 통과·건너뜀 0. 운영 버전 DB를 올리고 되돌려도 자료 보존. 12-26 커밋은 GitHub CI·Docker 통과 | 이번 커밋의 GitHub CI·Docker, HTTPS 배포본. 배포는 main 병합 뒤에 된다 |

## 근거의 종류

| 근거 | 무엇을 | 결과 |
|---|---|---|
| 자동검사 (`6277e29`) | macOS, Python 3.12.16. 실제 SQLite, OpenAI만 가짜 | 서버 105, 학사 121, PDF 24, 추천 엔진 7, 팀장 인수 검사 3, 프런트 244개 통과 |
| 자동검사 (`0e7fc1e`, PR #8만) | 같음 | 서버 101, 학사 90, PDF 24개 통과 |
| 실제 화면 (`6277e29`) | 서버 + 빌드한 화면 + 새 SQLite + Chrome 159 | [1주차](evidence/e2e-week1.json) 23개, [2주차](evidence/e2e-week2.json) 45개 통과, 건너뜀 0 |
| 지금 main 화면 + 새 서버 | PR #8이 화면보다 먼저 배포되는 경우 | 1주차 23개 통과 |
| GitHub CI (12-26 커밋) | python·frontend·e2e·container·gate | [PR #8 `8ae7ebc`](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/51945657444), [검증본 `a6fb234`](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/51945629617) 모두 통과. **이번 커밋은 아직 실행되지 않았다** |
| 검사의 검사 | 이번에 바꾼 서버 코드에 결함 12개를 하나씩 넣음 | 모두 잡음 (12-26의 20개와 별도) |
| **하지 않음** | 실제 OpenAI 호출, 실기기, HTTPS의 2주차 기능, 내 Windows 실행, 비공개 학사자료 | 확인 불가 |

```bash
python -m pip install -r requirements-server-dev.txt
python -m pytest -q tests/planning
python -m unittest discover -s tests/week1
python -m unittest discover -s tests/week2                    # 검증본
python -m unittest discover -s tests/server -t .
python -m tools.planning.check_graduation_handoff             # 검증본
cd frontend && npm ci && npm run verify && npm run e2e
```

## 2026-12-28 보완

| 지시 | 결과 | 근거 |
|---|---|---|
| 01 빈 임시 DB에 두 번 적재, 목표 일치, 2027-1 확정 0 | 인계 양식대로 만든 **가짜** 778과목 1,489분반: 첫 적재 추가 1,489, 두 번째 추가·수정 0, 목표 불일치 0, 2027-1 분반 0. 추천 응답 약 25ms | [catalog_rehearsal.py](evidence/catalog_rehearsal.py) |
| 02 이력 경로 회귀 | 서버 검사와 화면 검사 모두 통과 | `test_history.py`, 2주차 E2E |
| 03 확정 잔여 6, 예상 잔여 3 → 계획 승인 뒤 0 | 같음. 점검과 추천의 값·기준·출처가 `ruleId`마다 같다 | 팀장 인수 검사, `W2-REAL-*`, `W2-INT02-REAL-ENGINE` |
| 03 잔여 두 값과 출처 전달 | 추천 응답에 `metric`·`remaining`·`projectedRemaining`·`sourceStatus`를 더하고, 비어 있던 합성 규칙의 출처를 채웠다. 기존 필드는 그대로다. **김우영의 확인은 아직 받지 않았다** | [계약](../../../contracts/week2-v1/README.md) |
| 03 원광 후보 연결 | 연결했다. 들었거나 듣고 있거나 계획한 과목은 서버가 빼고, 과목명·학기·개설·출처는 서버 목록의 값으로 채운다 | `test_graduation_api.py`, 검증본의 `test_connected_app.py`, [화면](evidence/real-engine.png) |
| 증빙 코드 4개, 면제, 불완전한 원장, 자기신고 | 승인된 증빙은 자기 영역만 충족. 대기 중이면 부족. 원장이 불완전하면 확인 필요. 학생이 코드를 이력에 적어도 판정이 그대로. 조회 저장 0 | 검증본의 `test_evidence_api.py` |
| 04 같은 SHA에서 전체 검사 | 로컬에서 통과. CI와 HTTPS는 남음 | 위 표 |
| 신기훈 요청 3건 | 로드맵을 만들 때 `studentId` 확인(409), 합성 규칙 출처, 보안 헤더 | `test_quests_api.py`, `test_graduation_api.py` |

보안 헤더를 켠 채 배포와 같은 진입점으로 모든 메뉴와 실험 화면(가짜 카메라 포함)을 열었다. 막힌 자원과 콘솔 오류는 0건이다.

## W2-JG-01 과목 목록

구현 [`server/catalog.py`](../../../../server/catalog.py), [`0003_academic_week2.sql`](../../../../server/migrations/0003_academic_week2.sql) · 검사 [`test_catalog.py`](../../../../tests/server/test_catalog.py) · 합성 자료 [`demo-catalog-2026-2.json`](../../../../data/academic/demo-catalog-2026-2.json)

| 입력·조작 | 기대 | 실제 |
|---|---|---|
| 같은 파일을 두 번 넣음 | 중복 없음 | 7행 모두 `unchanged`, 표 내용 동일 |
| 목표를 고치고 한 분반을 뺀 수정판 | 바뀐 것만 갱신, 빠진 분반은 확정 아님 | `updated` 1, `unlisted` 1, 빠진 분반은 `needs_review` |
| 잘못된 과목코드, 분반 중복, 같은 코드의 다른 학점, 다른 목록의 분반, 옛 파일, 모르는 칸 | 전부 거부하고 위치를 알림 | 모두 거부, 모든 표가 그대로 |
| 같은 과목의 2026-1·2026-2 조회 | 학기별 목표 | 각 학기의 목표가 따로 나옴. 01·02 분반의 목표도 다름 |
| 2026-2만 넣고 2027-1 조회 | 확정하지 않음 | 빈 결과. 화면은 "2027-1 개설 미확인 (2026-2 개설 참고)" |
| 1주차 DB(0001·0002)에 migration | 기존 행 보존 | 모든 기존 행 동일, 표 5개 추가 |
| 1,500과목 3,000분반(검사용 생성 자료) | 쓸 만한 속도 | 적재 0.03초. 과목 목록 22ms·437KB, 추천 32ms. 한 학기 전체 `offerings`는 3.4MB라 `courseId`를 붙여 부르는 것이 좋다 |

## W2-JG-02 학생 이력

구현 [`server/history.py`](../../../../server/history.py) · 검사 [`test_history.py`](../../../../tests/server/test_history.py)

직접 입력과 CSV는 모두 `PATCH /api/history` 하나로 저장한다. CSV는 브라우저가 읽으므로 **원본 파일과 쓰지 않는 열은 서버로 오지 않는다.**

| 입력·조작 | 기대 | 실제 |
|---|---|---|
| 합성 CSV 미리보기 → 취소 | DB 그대로 | 저장 요청 0 (화면 `W2-P2-CSV-PREVIEW-CANCEL`) |
| 오류 행을 고쳐 승인 → 새로고침 | 1회 저장, 복원 | 통과 (화면 `W2-P2-CSV-SAVE-RESTORE`) |
| 손상 파일, 다른 학생 ID가 든 파일 | 파일째 거부 | 통과 (화면 `W2-P2-CSV-BAD-FILES`) |
| 여러 행 중 하나가 틀림 | 일부만 저장하지 않음 | 400과 행 위치. 모든 표가 그대로 |
| 같은 학기 같은 과목 두 번 / 재수강 | 거부 / 허용 | 400 `DUPLICATE_RECORD` / 저장됨 |
| 같은 요청을 다시 보냄, 6개 동시 저장 | 한 번만 반영 | 409, 200 1개와 409 5개 |
| 다른 소유자의 `recordId`, 세션 없음 | 차단 | 400, 401. 서로의 이력이 보이지 않음 |
| 미리보기 중 다른 탭에서 학생 변경 | 다른 학생에게 저장하지 않음 | 409 `STUDENT_CHANGED`(요청에 `studentId`가 있을 때) |
| 학생이 학점을 부풀리거나 `approved`를 보냄 | 인정하지 않음 | `needs_review`, 400 |
| 거부·서버 오류 때의 로그와 응답 | 이력 내용 없음 | 0건. 화면 검사의 서버 로그에서도 0건 |

## W2-JG-03 졸업·추천

구현 [`server/graduation.py`](../../../../server/graduation.py), [`server/recommendations.py`](../../../../server/recommendations.py), [`server/roadmaps.py`](../../../../server/roadmaps.py) · 검사 [`test_graduation_api.py`](../../../../tests/server/test_graduation_api.py) · 계약과 응답 예제 [week2-v1](../../../contracts/week2-v1/README.md)

| 입력·조작 | 기대 | 실제 |
|---|---|---|
| 김선한 합성 예제를 API로 | 확정 9/15·잔여 6, 계획 포함 잔여 0 | 같음. 전공기초는 확정 잔여 1, 예상 0 |
| `SYN-STU-02`가 이력을 가져오기 전 / 일부만 / 전부 | 확인 필요 / 확인 필요 / 숫자 | 총학점 잔여 `null` / `null` / 18, 전공기초 미이수가 나옴 |
| 편입·예외 미확인 `SYN-STU-03` | 충족·확정 학점 없음, 이유 표시 | 모든 영역 `needs_review`와 이유 |
| 추천 조회 전후의 DB | 같음 | 모든 표 동일 |
| 필수 과목 선택 → 미리보기 → 승인 두 번 누름 | 승인 때 1회만 저장 | 저장 요청 1회, 2027-1에 추가, 이후 추천에서 빠짐 (화면 `W2-P2-REQUIRED-APPROVE`) |
| 두 탭 저장, 추천을 받은 뒤 이력 변경 | 오래된 쪽 거부 | 409 `VERSION_CONFLICT`, 409 `HISTORY_CHANGED` |
| 학생 교체 뒤 이전 로드맵으로 조회·저장 | 차단 | 404 |
| 엔진 예외, 틀린 모양, 목록에 없는 과목 (**가짜 엔진**) | 규칙 결과 유지 | `failed`, 나머지 응답 동일. 실제 AI 실패는 확인하지 못함 |
| 2027-1 이전 계획, 틀린 활동이 섞인 저장 | 전부 거부 | 400, 과목도 저장되지 않음 |

## W2-JG-04 CI·배포·회귀

- **기존 DB 이전:** 운영 중인 버전(`9373141`)으로 자료를 만들고 새 버전으로 열었다. 학생·로드맵·문서가 보존되고 이력·활동 저장이 됐다. 다시 예전 버전으로 되돌려도 열렸다. 로컬에서 확인했다. [기록](evidence/db-upgrade.txt)
- **1주차 회귀:** 지금 main의 화면 + 새 서버로도 23개 통과했다. 화면보다 서버가 먼저 병합돼도 기존 흐름은 유지된다.
- **CI:** 화면 E2E를 필수 검사로 추가했다. 또 `test_graduation_w2.py`는 pytest 형식이라 기존 CI 명령(unittest)으로는 돌지 않고 오류가 나서, 학사 검사를 pytest로 바꿨다. PR #9의 CI가 실패하는 이유도 이것이라 PR #8이 먼저 병합되면 풀린다. 바뀐 CI는 12-26 커밋으로 GitHub에서 통과했다.
- **배포본:** [health](https://hsu-track-fit.onrender.com/api/health)는 정상이며 아직 `9373141`이다(2026-12-28 확인, 읽기만 함). main에 병합되고 검사가 통과하면 Render가 자동으로 배포한다. 2주차 기능의 HTTPS 확인은 그 뒤에 할 수 있다.
- **실제 목록 적재:** 절차는 [server/README.md](../../../../server/README.md#과목-목록-넣기)에 있다. 배포 환경에서 실행한 적은 없다.
- **병합 순서 제안:** PR #8 → #9 → #7 → 원광 코드 → 엔진 연결(검증본의 `server/app.py`, `Dockerfile`, `ci.yml`과 검사 2개). PR #8은 main과 나머지 세 브랜치 어느 것과도 충돌하지 않는다(2026-12-28 확인).

## 다음 담당자에게

| 누구 | 필요한 일 |
|---|---|
| 김원광 | ① PR 만들기 ② [engine-area.patch](handover/engine-area.patch) 검토. 엔진이 졸업 점검의 `areaId`(`major1`)를 과목의 `category`(`major_elective`)와 비교해 한 번도 맞지 않는다. 그래서 제1트랙·교양 학점이 부족해도 이유가 모두 "탐색 후보"로 나온다. 패치하면 부족한 요건이 이유로 나온다. 원광 검사 1개의 `areaId`도 서버가 실제로 주는 값으로 바꿨다. **검증본에는 넣지 않았다** ③ 후보 수 상한. 실제 규모에서는 약 240개가 한 화면에 나온다. 김우영과 함께 정해야 한다 |
| 김우영 | `graduation[]`의 `remaining`·`projectedRemaining`·`metric`을 화면에 쓸지 확인. 지금은 과목·포인트·증빙 요건이 "잔여 학점 확인 필요"로 나와, 부족한 양을 아는데도 모르는 것처럼 보인다 |
| 신기훈 | 로드맵을 만들 때 `studentId`를 함께 보내기. 보내지 않아도 지금처럼 동작한다 |
| 김선한 | ① 병합 순서 확인 ② 비공개 색인을 재겸에게도 줄지, 팀장 PC의 확인으로 갈음할지 결정 ③ 수업목표 문장을 이용자에게 보여 줘도 되는지 결정(지금 API는 그대로 내보낸다) ④ 이용자가 적은 이력의 보관 기간 결정(지금은 자동 삭제가 없다) |
