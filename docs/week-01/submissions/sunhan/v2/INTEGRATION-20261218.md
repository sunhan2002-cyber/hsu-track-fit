# 김선한 잔여 과제 실연결 제출 — 2026-12-18

**완료 7 · 부분완료 2 · 미완료 1. 전체 앱 최종 통과는 아니다.**

검증 제품·실행 도구 SHA: `f9547b64504b45abc38c6460f4c3b2d691b5a266`. 제출 브랜치 `w1/sunhan/planning-integration`. 기훈 `52a7cb8`(공통 화면·업로드), 우영 `c016c6a`(퀴즈·세션), 재겸 `0d74bcb`(서버·DB), 선한 기존 도메인을 병합했다. 아래 결과는 이 통합 브랜치의 로컬 실행이며 main 배포를 뜻하지 않는다. 다른 팀원의 전체 과제 판정은 이 기록으로 변경하지 않는다.

> main에는 검증 보고서와 과제 상태 문서만 반영했습니다. 구현 코드·원본 로그·화면·영상은 아래 고정 커밋 링크에서 확인합니다.

## 이번에 구현·연결한 것

- 기존 seed adapter를 재겸 migration·transaction·upsert에 연결한 실제 SQLite 계약 검사 5개를 추가했다. 빈 DB 적재, ID/null 보존, 재적재 중복 방지, 출처 표식 보존, 중간 실패 전체 롤백, 잘못된 참조 시 기존 DB 불변을 검사한다.
- 기존 기훈 로드맵/today와 재겸 실제 API를 함께 실행하는 `tools/planning/verify_integration.py`, 실제 Chrome 시나리오 `browser.mjs`를 추가했다. 프런트 빌드부터 실제 DB·HTTP·영상 기록까지 한 명령으로 재실행한다. 소스가 미커밋이면 SHA 증거 생성은 거부한다.
- 모듈 도메인 계약과 실제 HTTP의 연결을 확인했다. 새로운 HTTP 서버나 중복 로드맵 UI는 만들지 않았다. 모든 자료는 합성이다.

## 작업별 현재 판정

| 작업 | 판정 | 확인 근거·남은 조건 |
|---|---|---|
| SH01 계약·스키마 | 부분완료 | validator와 실제 ID·DB/API 연결 확인. D1 스택/경로 관련자 합의·미결 ADR 승인 기록은 미확인 |
| SH02 조회 | 완료 | 기존 단위검사 및 실제 catalog/계획 API 회귀 통과 |
| SH03 학점 | 완료 | 화면/DB 저장 후 6→3→6, 취득0 유지 |
| SH04 점검 | 완료 | 삭제 시 REQUIRED_COURSE_MISSING, ID로 복원 후 해소 |
| SH05 비교과 | 완료 | 기존 경계검사 통과, 실제 API/UI 0학기 처리 오류 없음 |
| SH06 today | 완료 | 고정시계 마감 우선, 필수누락 행동 표시·복원 후 제거 |
| SH07 seed adapter | 완료 | 실제 SQLite 계약 5개 및 서버 DB 검사 통과, 실제 seed 명령 2회. 타 팀원의 독립 교차검수는 별도 대기 |
| SH08 API·화면 | 완료 | 실제 브라우저 10개 관찰 통과, PNG·실제 화면 영상·API 응답 상태 기록 |
| SH09 E2E | 부분완료 | 실행 가능한 자동 러너와 로컬 결과 제출. 기훈 팀 러너 최종 편입·타 팀원 교차실행 미완료 |
| SH10 배포·인계 | 미완료 | HTTPS URL·동일 배포SHA INT12·독립검수 없음. 실 OpenAI도 미완료 |

## 실제 검증

| 종류 | 명령·결과 | 근거 |
|---|---|---|
| 프런트 | `npm run verify` 타입·84테스트·빌드·경로 검사 통과 | [frontend.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/frontend.txt) |
| 학사 | `python -m unittest discover -s tests/planning -v` 61개(기존56+실제DB5) 통과 | [domain.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/domain.txt) |
| 계획 API | `python -m unittest tests.server.test_planning_api -v` 18개 통과 | [api.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/api.txt) |
| 실제 DB | 격리된 빈 DB에 `python -m server.seed` 2회 성공 | [첫 실행](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/seed-first.txt), [두 번째](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/seed-second.txt) |
| 실제 UI | Chrome 데스크톱 10개 관찰 전부 통과 | [관찰·응답 상태](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/browser-results.json), 아래 영상 |
| 서버 전체 추가 회귀 | 55개 중 54통과·1실패. 실패 항목 단독 재실행 1회는 통과 | [실패 원문](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/full-server.txt), [재실행](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/restart-retest.txt) |

계획 API 18개는 서버 전체55개의 부분집합이므로 중복 합산하지 않는다. 전체 서버 회귀는 안정 통과로 판정하지 않는다. 실행 시각은 [results.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/results.json), 프런트 산출물 해시도 같은 파일에 남겼다. 실행일은 12/18, 합성 마감 재현 시계는 12/15 09:00 KST다.

브라우저 흐름: 목표 null 학생 시작 → 초기6학점 → 삭제 편집만 했을 때 DB version1 유지 → 학생 승인 저장 version2·3학점·필수누락 → today 경고 → courseId로 복원·version3·6학점 → 0학기 점검 → today 경고 해소 → 새로고침 유지 → 같은 학생의 별도 owner 접근404 → 학생01→02→01 격리·복원. 응답을 조작하거나 API를 mock하지 않았다.

[기준 화면](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/01-baseline.png) · [누락 경고](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/02-missing-required.png) · [today](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/03-today-warning.png) · [복원](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/04-restored.png)

[실제 Chrome 실행 영상](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/video/page@68673050641386bd6a0eb3981881af02.webm)

## 인계할 남은 작업과 AI 메시지

**기훈 AI에게:** 이 브랜치의 `tools/planning/README.md`와 실행 도구를 확인하고 깨끗한 checkout에서 재실행해 주세요. 기존 공통 E2E에 같은 로드맵 삭제→today→복원 시나리오를 편입하고 실제 입력·결과·SHA를 제출해 주세요. 단순 코드 검토로 SH09 교차실행을 완료 처리하지 마세요. 이 제출은 업로드→실모델→풀이 전 경로를 검증하지 않았습니다.

**재겸 AI에게:** `integration-20261218/full-server.txt`의 `GenerationTests.test_restart_never_reruns_generation`을 확인해 주세요. 기대 예약금 상태 retained/released가 retained/retained로 나왔고, 단독 재실행은 통과했습니다. 테스트의 `_claim` patch가 `self.use()`/기존 worker 종료 전에 해제되므로 종료 직전 두 번째 queued 작업을 claim할 경쟁 가능성이 있습니다(원인 미확정). queued/running을 재시작 전에 확인하는 재현 검사와 실제 worker 종료/청구 정책을 분리해 검증해 주세요. 결과를 통과하도록 기대값만 바꾸지 마세요. HTTPS 배포 후 동일SHA·전체흐름 URL 증거가 있어야 SH10을 진행할 수 있습니다.

**선한 남은 결정:** 실제로 사용한 Python/FastAPI·React/TS·SQLite 조합의 실행 확인과 팀장 정책 승인은 구분합니다. 미결 ADR의 관련자 합의 기록을 보완해야 SH01 최종 완료입니다. 학교 실제 규칙·전교 졸업판정·AI 비용 승인을 이번 합성 검증에서 추론하지 않습니다.

재실행 명령과 의존성: [tools/planning/README.md](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/f9547b64504b45abc38c6460f4c3b2d691b5a266/tools/planning/README.md). OpenAI 유료 호출0. HTTPS/실기기 검증 없음. 시연 가능 범위는 로컬 합성학생의 계획·점검·today 경로입니다.
