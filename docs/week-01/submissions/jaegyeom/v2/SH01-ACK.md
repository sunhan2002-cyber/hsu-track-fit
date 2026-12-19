# SH01 기술·계약 확인 회신 — 재겸(서버·DB·CI)

이 회신은 AI의 **기술 확인**이다. 김재겸 본인의 확인, 선한·기훈의 확인, 팀장 승인을 대신하지 않는다.

- 담당자 / 작성 AI 여부: 김재겸 / 작성 AI(Claude)
- 확인일시(KST): 2026-12-19 03:30~03:40
- 본인 브랜치·커밋 SHA: `w1/jaegyeom/server` `e912635`(이전 제출 `0d74bcb`)
- 대조 통합 SHA: `f9547b64504b45abc38c6460f4c3b2d691b5a266`. 서버·계약·도메인·requirements는 `0d74bcb`와 차이가 없다(`git diff` 확인).
- 대조한 ADR-002 문서 커밋 SHA: `047a846`(최초 `f55fcdc`)
- 로컬 미커밋 작업·열린 PR·타 담당 작업 보호 확인: 시작할 때 미커밋 작업 없음. 열린 PR #1 원광 `21f3da8`, #2 기훈 `d79c005`, #3 재겸 `0d74bcb`, #5 우영 `b715184`. 다른 담당의 파일은 바꾸지 않았다.

## 항목별 회신

실행 근거는 세 가지다. **서버 검사**는 `python -m unittest discover -s tests/server -t .`(실제 SQLite, 63개 통과, 종료 0, `372c31f`에서 실행하고 이후에는 서버 README만 바뀜, [로그](independent-now/evidence/server-full.txt)), **E2E**는 기훈 러너(실제 서버·Chrome, 가짜 모델, 20 통과 / 3 실패, [결과](independent-now/evidence/e2e-results.json)), **코드 대조**는 실행 없이 읽은 것이다. 아래 test 이름은 모두 서버 검사에 있다.

| 항목 ID | 판정 | 실제 파일·함수·SHA | 실행 명령·입력·기대·실제·종료 코드 또는 미실행 사유 | 변경 필요·연결 담당 |
|---|---|---|---|---|
| SH01-C01 | 적용가능 | `server/app.py` `frontend()`, `Dockerfile`, `.github/workflows/ci.yml`(`11d375b`) | 통합 작업 브랜치에서 `npm ci && npm run verify` 종료 0(94개). 그 dist를 서버가 제공해 자산·직접 경로 5개 확인([로그](independent-now/evidence/web-image-local.txt)). GitHub Actions에서 프런트 포함 Docker 이미지까지 통합 작업 브랜치 `7361221` 통과([실행](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/50365161581)) | 프런트 CI를 건너뛰던 문제는 [JG-NOW-02](independent-now/jaegyeom-build-gates.md)에서 고쳤다. 배포 형식은 팀장 결정 |
| SH01-C02 | 적용가능(조건부) | `server/db.py` `connect`·`transaction`·`migrate`, `server/migrations/0001_init.sql` | test_concurrent_updates…: 동시 저장 6건 중 1건만 200, 5건 409. 저장 → `kill -9` → 재시작 → 복원 일치(실제 실행) | 조건: **인스턴스 1개**, 지속 디스크 `/data`, 서버를 끄고 폴더 전체 백업. 여러 인스턴스가 필요해지면 작업 큐·업로드 잠금까지 다시 설계해야 한다 |
| SH01-C03 | 수정필요(필드 추가 제안) | `server/sessions.py` `create`·`resolve`·`switch`, `LIFETIME` 30일 | test_session_lasts_exactly_thirty_days…: 30일-1초 유지, 30일 401, 연장 없음. test_session_response_does_not_tell…: 같은 학생의 새 소유자와 응답이 같음 | 쿠키·30일은 유지. `scopeId` 추가를 [제안](independent-now/jaegyeom-session-proposal.md)한다. 팀장 승인, 기훈·우영 소비 확인 필요 |
| SH01-C04 | 수정필요(경로표 보완) | 아래 "경로표에 없는 파일" | 코드 대조(`git log --format=%an`) | 선한 정리 |
| SH01-C05 | 적용가능 | `docs/contracts/week1-v1/openapi.json`, `server/contract.py` | test_published_contract…가 실제 서버와 파일이 다르면 실패한다. 기훈 회신의 client 대조와도 일치 | 공개 필드를 바꿀 때 이 파일을 같은 커밋에서 갱신하고 기훈·우영에게 먼저 알린다 |
| SH01-C06 | 적용가능 | `tests/server/test_restart.py`, `ci.yml`의 `gate` | 간헐 실패를 고정해 재현하고 고쳤다([JG-NOW-01](independent-now/jaegyeom-worker-restart.md)). 건너뛴 job은 `gate`가 실패로 처리 | Windows 재실행은 선한 확인 필요 |
| SH01-K01 | 적용가능 | `sessions.Scope(owner_id, student_id)`. `roadmaps.get`, `documents.find`, `attempts.get`이 둘 다로 조회 | test_same_profile_different_owner…: 남의 로드맵 조회·수정·삭제·점검·today 모두 404. test_seed_template…: 원본 ID 404. E2E `OWNER-ISOLATION` 통과 | 없음 |
| SH01-K02 | 적용가능 | 학생·과목·규칙 원문을 `record_json`에 그대로 저장(`seed.make_upsert`). 로드맵 항목 기본값은 `needs_review` | test_restore_expiry_and_goal_null: goal null 유지. test_remove_then_restore…: 경고 출처 `synthetic` 유지 | 규칙 해석은 선한 도메인 |
| SH01-K03 | 적용가능 | `server/seed.py` `seed()`: migration 뒤 한 transaction에서 `apply_seed` | test_seed_twice…: 2회 재적재해도 행 수와 사용자 복사본 유지. test_failed_seed_rolls_back: 중간 실패 시 전부 되돌림 | 없음 |
| SH01-K04 | 적용가능 | `roadmaps.update`·`_merge`·`_expect` | test_stale_version…: 409와 `currentVersion`, 자료 불변. test_invalid_items…: `recognitionStatus` 전송 400, 모르는 `itemId` 400. test_client_cannot_gain_credit…: 승인 항목의 내용을 바꾸면 인정 해제. 무세션 401 | 없음 |
| SH01-K05 | 적용가능 | `app.py` `catalog`·`check_roadmap`·`today`, `roadmaps.evaluate` | test_create_delete…: `maxCredits` 반영. test_today_uses_server_clock. `/today`는 `roadmapId`만 받는다 | `roadmapId`를 생략하면 최근 수정한 로드맵을 쓴다(계약보다 넓은 동작) |
| SH01-K06 | 적용가능 | 계산은 모두 `domain.planning`을 직접 호출. 서버는 승인 포인트를 소유자·학생으로 골라 넘긴다 | test_approved_points…: 승인 200만 합산, 예정 900 제외, 0학기 평균 null, 다른 소유자 0 | 규칙은 선한 도메인 |
| SH01-K07 | 적용가능(서버 경계) / 수정필요(같은 범위 복귀) | 서버는 요청받은 저장만 하고 version을 올린다. 화면 상태는 기훈·우영 담당 | test_switch_student…: 전환 뒤 늦은 이전 학생 저장은 404. E2E `LATE-SAVE-RESPONSE-BLOCKED` 통과, `QUEST-SAME-SCOPE-DRAFT`·`PLAY-SAME-SCOPE-SELECTION`·`NEW-OWNER-COOKIE-FOCUS` **실패** | C03의 `scopeId`가 있으면 우영 `b715184`와 함께 23/23(시제품 확인) |
| SH01-K08 | 적용가능 | `app.py` `_error_body`·`_install_error_handlers`, `db.utcnow`(UTC, 시간대 포함) | 검사 도구의 `fails()`가 모든 오류에서 `code·message·requestId·details` 네 필드를 확인. test_logs_and_errors…: 예외 본문·키·쿠키가 응답과 로그에 없음 | 없음 |

## 경로표에 없는 파일(C04)

| 파일 | 지금까지 편집한 사람 | 추천 소유자 |
|---|---|---|
| `.github/workflows/ci.yml`, `Dockerfile`, `.dockerignore`, `tests/server`, `tools/server`, `docs/contracts/week1-v1/README.md` | 재겸 | 재겸 |
| `requirements-pdf-engine.txt`, `tests/week1/test_wongwang_*` | 원광 | 원광. 버전을 바꾸면 서버 이미지도 바뀌므로 재겸에게 알림 |
| `config/development-policy.json`, `fixtures/week-01`, `tools/week1` | 선한 | 선한. 서버가 정책값을 직접 읽으므로 바꿀 때 재겸에게 알림 |
| `.gitignore`, `.gitattributes` | 여러 명 | 각자 필요한 줄만 추가 |

기훈 회신의 프런트 경로 보완에는 서버 쪽 이견이 없다.

## 차이가 있다면

- **C03·K07** / 현재 `{student}` / 추천: 무작위 `scopeId`를 세 세션 응답에 추가 / 대안: HMAC, 응답 헤더.
- 영향: 재겸 migration 1개와 세션 응답, 기훈·우영은 준비됨, 선한·원광 없음. 기존 세션은 migration이 채운다.
- 순서: 팀장 승인 → [패치](handover/JG-NOW-03-scope-id.patch) 적용 → 같은 커밋에서 E2E 23/23 확인.
- 팀장 결정 필요: C03 채택, C04 경로표, 배포 형식. 독립적으로 진행한 것: 재시작 결함 수정, CI 게이트, 시제품 검증.

## 제출 결과

- 변경 내용: JG-NOW-01·02·03 보고서 참조.
- 검증 결과: 단위·DB·API는 서버 검사 63개, 실 UI는 E2E 20/23, 배포는 미실행.
- 재사용한 기존 증거: 없음. 모두 이번에 새로 실행했다.
- 미완료/미확인: HTTPS(호스팅 결정 뒤, 재겸), 실제 OpenAI 호출(원광·재겸), Windows 재확인(선한).
- 제출 commit/PR: [PR #3](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/3)(draft)
- 본 회신은 기술 확인이다. 사람 담당자 및 팀장 승인 여부는 별도 사실로 기록한다.
