# 김재겸 2주차 서버·학사 DB·이력·CI 검증

- 과제 `W2-JG-01~04` ([지시서](../../assignments/jaegyeom.md)), 2026-12-26 KST. 아래 판정은 자체 판정이며 팀장 검수 전이다.
- 서버 코드 `03c361b` (`w2/jaegyeom/academic-api`): main `9373141` + 과제 문서 `edfbbf4` + 김선한 졸업 도메인 `200a1ef` 위에 쌓았다.
- 화면까지 합친 검증본 `b1c57bc` (`w2/jaegyeom/integration`, 병합용 아님): 위 코드 + 신기훈 [PR #7](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/7) `6edfb83`(김우영 `6619ca4` 포함) + 아래 E2E 패치.

| 작업 | 판정 | 확인한 것 | 남은 것 |
|---|---|---|---|
| W2-JG-01 | **부분 완료** | 재적재·수정판·충돌·분반·학기 분리. 합성 목록으로 확인 | 팀장 PC의 카탈로그 초안과 강의계획서 색인을 받지 못했다. 실제 자료는 한 건도 넣지 않았다 |
| W2-JG-02 | **완료** | 승인한 이력만 그 학생에게 저장. 중복·오류 행·다른 소유자·재요청·로그 | 신기훈 PR #7 병합. 학교 공식 연동 수단은 확인된 것이 없어 CSV와 직접 입력만 된다 |
| W2-JG-03 | **부분 완료** | 졸업 점검 연결, 추천 조회 무저장, 409·401·404, 엔진 실패 시 규칙 결과 유지 | 김원광 추천 엔진이 아직 없다. 지금은 규칙이 정한 필수 과목만 나온다. 추천 화면은 아직 합성 표본을 쓴다(패치 제안) |
| W2-JG-04 | **부분 완료** | 같은 커밋에서 새 흐름과 1주차 흐름 통과. 운영 버전 DB를 올리고 되돌려도 자료 보존 | GitHub CI, Docker 이미지, HTTPS 배포본. 배포는 main 병합 뒤에 된다 |

## 근거의 종류

| 근거 | 무엇을 | 결과 |
|---|---|---|
| 자동검사 | macOS, Python 3.12.16. 실제 SQLite, OpenAI만 가짜 | 서버 99, 학사 90, PDF 24개 통과 |
| 실제 화면 | `b1c57bc` 서버 + 빌드한 화면 + 새 SQLite + Chrome 159 | [1주차](evidence/e2e-week1.json) 23개, [2주차](evidence/e2e-week2.json) 20개 통과, 3개 건너뜀 |
| 화면 + 제안 패치 | 추천 화면을 실제 추천 API에 연결 | [10개 확인](evidence/recommendation-ui.json) 통과 |
| 검사의 검사 | 서버 코드에 결함 20개를 하나씩 넣음 | 처음 19개를 잡음. 놓친 1개(실제 학생에게 시연 규칙 적용)는 검사를 더해 잡음 |
| **하지 않음** | 실제 OpenAI 호출, 실기기, HTTPS 배포본, Windows, GitHub CI, Docker | 확인 불가 |

2주차에서 건너뛴 3개(예외 상세, AI 실패, 졸업 잔여)는 E2E에 "서버에 없음"으로 고정돼 있어 실행되지 않은 것이다. 통과로 세지 않았다. 같은 내용은 서버 검사와 위 10개 확인으로 따로 봤다.

```bash
python -m pip install -r requirements-server-dev.txt
python -m pytest -q tests/planning
python -m unittest discover -s tests/week1
python -m unittest discover -s tests/server -t .
cd frontend && npm ci && npm run verify && npm run e2e
```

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
| 필수 과목 선택 → 미리보기 → 승인 두 번 누름 | 승인 때 1회만 저장 | 저장 요청 1회, 2027-1에 추가, 이후 추천에서 빠짐 ([추천](evidence/recommendations.png) · [승인](evidence/approval.png)) |
| 두 탭 저장, 추천을 받은 뒤 이력 변경 | 오래된 쪽 거부 | 409 `VERSION_CONFLICT`, 409 `HISTORY_CHANGED` |
| 학생 교체 뒤 이전 로드맵으로 조회·저장 | 차단 | 404 |
| 엔진 예외, 틀린 모양, 목록에 없는 과목 (**가짜 엔진**) | 규칙 결과 유지 | `failed`, 나머지 응답 동일. 실제 AI 실패는 확인하지 못함 |
| 2027-1 이전 계획, 틀린 활동이 섞인 저장 | 전부 거부 | 400, 과목도 저장되지 않음 |

추천 화면은 아직 `expectedHistoryVersion`을 보내지 않는다. 서버만 준비된 상태다.

## W2-JG-04 CI·배포·회귀

- **기존 DB 이전:** 운영 중인 버전(`9373141`)으로 자료를 만들고 새 버전으로 열었다. 학생·로드맵·문서가 보존되고 이력·활동 저장이 됐다. 다시 예전 버전으로 되돌려도 열렸다. 로컬에서 확인했다. [기록](evidence/db-upgrade.txt)
- **1주차 회귀:** 지금 main의 화면 + 새 서버로도 23개 통과했다. 화면보다 서버가 먼저 병합돼도 기존 흐름은 유지된다.
- **CI:** 화면 E2E를 필수 검사로 추가했다. 또 `test_graduation_w2.py`는 pytest 형식이라 기존 CI 명령(unittest)으로는 돌지 않고 오류가 나서, 학사 검사를 pytest로 바꿨다. **바뀐 CI는 아직 GitHub에서 실행하지 않았다.**
- **배포본:** [health](https://hsu-track-fit.onrender.com/api/health)는 정상이며 아직 `9373141`이다(2026-12-26 확인, 읽기만 함). main에 병합되고 검사가 통과하면 Render가 자동으로 배포한다. 2주차 기능의 HTTPS 확인은 그 뒤에 할 수 있다.
- **실제 목록 적재:** 절차는 [server/README.md](../../../../server/README.md#과목-목록-넣기)에 있다. 배포 환경에서 실행한 적은 없다.

## 다음 담당자에게

| 누구 | 필요한 일 |
|---|---|
| 김선한 | ① 카탈로그 초안 인계 ② 수업목표 문장을 이용자에게 보여 줘도 되는지 결정(지금 API는 그대로 내보낸다) ③ 이용자가 적은 이력의 보관 기간 결정(지금은 자동 삭제가 없다) ④ `test_approved_integration.py`에서 옛 DB를 준비하는 부분을 바꿨으니 확인. 검사하는 내용은 그대로다 |
| 신기훈 | ① [e2e-real-server.patch](handover/e2e-real-server.patch) 적용. **이 패치 없이 PR #7과 서버를 합치면 2주차 E2E 4개가 실패한다**(이력 API가 404라고 기대하기 때문) ② 이력 저장에 `studentId` 추가 |
| 신기훈·김우영 | [recommendations-api.patch](handover/recommendations-api.patch) 검토. 추천 화면이 실제 API를 쓴다. 적용하면 표본 과목이 사라져 그 과목을 고르는 E2E 4개도 바꿔야 하므로, 추천 엔진이 붙을 때 함께 하는 것이 좋다 |
| 김원광 | [엔진을 붙이는 법](../../../contracts/week2-v1/README.md#원광-과목-추천-엔진을-붙이는-법)과 과목 조회 예제 확인 |
