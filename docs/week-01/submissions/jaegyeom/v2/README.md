# 김재겸 1주차 v2 제출

| 작업 | 내용 | 자체 판정 |
|---|---|---|
| [W1R2-JG-01](W1R2-JG-01.md) | 서버·배포 실행골격 | 부분완료 |
| [W1R2-JG-02](W1R2-JG-02.md) | DB·migration·seed | 완료 |
| [W1R2-JG-03](W1R2-JG-03.md) | 가상세션·소유권 | 완료 |
| [W1R2-JG-04](W1R2-JG-04.md) | 로드맵·학사·점검 API | 완료 |
| [W1R2-JG-05](W1R2-JG-05.md) | PDF 저장·작업상태 | 완료 |
| [W1R2-JG-06](W1R2-JG-06.md) | 문항 생성·검수·버전 API | 부분완료 |
| [W1R2-JG-07](W1R2-JG-07.md) | 서버 채점·시도 기록 | 부분완료 |
| [W1R2-JG-08](W1R2-JG-08.md) | 재시작·오류·요청한도 | 부분완료 |
| [W1R2-JG-09](W1R2-JG-09.md) | CI·지속배포·실연결 | 부분완료 |
| [W1R2-JG-10](W1R2-JG-10.md) | 운영 인수·회귀 | 미완료 |

## 2026-12-19 독립 과제 제출

위 표는 12월 15일 최초 제출 때의 자체 판정이다. 팀장 판정은 [STATUS](../../../STATUS.md)를 따른다.

| 새 작업 | 원래 과제 | 결과 | 자체 판정 |
|---|---|---|---|
| [JG-NOW-01](independent-now/jaegyeom-worker-restart.md) | JG-08·10 | 예약금 간헐 실패를 고정해 재현했다. 검사 결함 1개와 제품 결함 2개를 고쳤다 | 완료 |
| [JG-NOW-02](independent-now/jaegyeom-build-gates.md) | JG-09 | 프런트가 없거나 깨지면 실패하는 CI, 프런트 포함 이미지 | 완료([통과한 CI](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/50365161581)) |
| [JG-NOW-03](independent-now/jaegyeom-session-proposal.md), [SH01-ACK](SH01-ACK.md) | SH01·JG-06 | 14개 항목 회신, `scopeId` 제안과 [패치](handover/JG-NOW-03-scope-id.patch) | 완료 |

원래 과제의 HTTPS 배포, 실제 모델 호출, 전원 검수는 그대로 남아 있다.

실행 방법은 [server/README.md](../../../../../server/README.md), 화면·AI 담당이 볼 API는 [week1-v1 계약](../../../../contracts/week1-v1/README.md)에 있다.

## 병합한 팀원 작업

main에 아직 없는 두 브랜치를 내용 수정 없이 병합했다: 원광 PR #1(`202277a`), 선한 `w1/sunhan/planning-domain`(`05c64af`). 두 브랜치가 main에 먼저 합쳐지면 이 PR의 변경 목록에서 사라진다.

공유 파일은 `.gitignore`에 `.data/`(업로드·DB)와 `.venv/` 두 줄만 더했다.

## 팀장 결정이 필요한 것

| 항목 | 제안 | 막힌 작업 |
|---|---|---|
| DB 제품 | SQLite + 영속 디스크 | 없음(제안값으로 구현) |
| 호스팅·계정(ADR-DEPLOY) | 컨테이너 1개 + 영속 디스크를 주는 곳. 화면도 같은 주소로 제공 | JG-01·09·10의 HTTPS URL |
| 공개 범위 | 전체 저장 한도 또는 팀 전용 접근 | 공개 배포 |
| 세션 복원(ADR-DEMO) | HttpOnly 쿠키 30일 | 없음(제안값으로 구현) |

## 팀원에게 필요한 것

- **원광:** `21f3da8`은 호출 인자를 모두 받으므로 병합하면 실호출이 열린다. **병합 전에 사용량 필드 이름을 맞춰야 한다.** 어댑터는 `input_tokens`·`output_tokens`를 주는데 [계약](../../../../contracts/week1-v1/README.md)은 `inputTokens`·`outputTokens`다. 그대로 두면 첫 실호출 뒤 원장이 `review`가 되어 모든 생성이 막힌다([실행 결과](independent-now/evidence/adapter-21f3da8-ledger.txt), [검사 코드](independent-now/evidence/adapter_ledger_probe.py)). 추천은 어댑터가 계약 이름으로 바꿔 주는 것이다. 또 선지 개수 오류가 `INVALID_OPTIONS`와 서버의 `OPTION_COUNT`로 두 번 나와 서버 검사 1개가 실패한다. 이쪽은 병합할 때 재겸이 서버 중복 검사를 정리한다.
- **기훈:** `GET /api/demo/sessions/current` → 401이면 세션 생성 순서로 연결. 새 로드맵 항목은 `itemId` 없이 보낸다.
- **우영:** 검수는 `/api/documents/{id}/quests`, 풀이는 `/api/courses/{id}/quests`. 문서 삭제 화면에서 풀이 기록도 지워진다고 알려야 한다.
