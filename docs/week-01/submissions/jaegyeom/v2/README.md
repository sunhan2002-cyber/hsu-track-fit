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

- **원광:** 어댑터가 `max_input_tokens`·`reasoning_effort`·`store`를 받고 사용량·requestId·model을 돌려줘야 실호출이 열린다.
- **기훈:** `GET /api/demo/sessions/current` → 401이면 세션 생성 순서로 연결. 새 로드맵 항목은 `itemId` 없이 보낸다.
- **우영:** 검수는 `/api/documents/{id}/quests`, 풀이는 `/api/courses/{id}/quests`. 문서 삭제 화면에서 풀이 기록도 지워진다고 알려야 한다.
