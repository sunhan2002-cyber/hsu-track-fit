# SH-NOW-01 — 선한 계약 근거·미결정 목록

담당 김선한 / 작성지원 AI / 2026-12-18 KST / 원래SH01의 독립 준비 범위.

**독립 산출물 작성·자체검증 제출. 관련자 ACK·팀장 승인·원래SH01 완료를 뜻하지 않는다.** 12/18 fetch 기준 main8941bf3, 재겸0d74bcb·기훈52a7cb8이며 두 담당 브랜치에 SH01-ACK 제출은 찾지 못했다. 확인 범위는 원격 Git에 제출된 파일이며 개인 로컬·구두동의는 확인불가다.

이번에는 제품을 새로 실행하지 않았다. 고정SHA의 코드·기존 로그·JSON 관찰·CI 단계와 대조했다. 배경/경계는 [AI 지시서](../../../../independent-now/sunhan-AI.md), [ADR-002](../../../../../decisions/ADR-002-sh01-integration-agreement.md)를 따른다. 각 링크는 전체SHA와 코드 줄 또는 원본기록을 가리킨다. 14개 항목의 구조화 원본·검증 대상은 [evidence-index.json](evidence-index.json)이다.

## 계약14개 항목 대조

### SH01-C01

- 선한 관련성: 간접 소비: Python 도메인을 UI가 HTTP로 소비. 프런트 도구 승인권을 대신 행사하지 않음.
- 확인한 사실: React/TS/Vite manifest와 실제84개·빌드 기록 존재. 도메인은 표준 라이브러리 Python이고 프런트 내 재계산을 요구하지 않음.
- 고정SHA 코드·기존 검사/결과: [package.json:7](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/frontend/package.json#L7) · [__init__.py:1](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/domain/planning/__init__.py#L1) · [frontend.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/frontend.txt)
- 미확인·한계: 현재 버전의 실행 실증이지 스택 최종 승인/다른PC clean 설치 증거는 아님.
- 재겸에게 받을 확인: 현재 dist 제공을 포함한 빌드/배포 방식이 기존 서버 구성과 호환되는가? 프런트 CI skipped를 해소할 담당·경로는?
- 기훈에게 받을 확인: manifest/lockfile·Node 하한을 현 구현대로 제안하는가? 공유 파일 소유와 향후 변경 절차를 확인해 달라.

### SH01-C02

- 선한 관련성: 직접 연결 소비: apply_seed 콜백의 트랜잭션을 서버가 보장해야 함.
- 확인한 사실: SQLite 실제 migration·BEGIN IMMEDIATE/rollback과 선한 adapter가 연결됨. 도메인이 DB 제품을 고르지 않음.
- 고정SHA 코드·기존 검사/결과: [db.py:29](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/db.py#L29) · [seed.py:52](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/seed.py#L52) · [test_server_integration.py:65](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/planning/test_server_integration.py#L65) · [planning.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/planning.txt)
- 미확인·한계: 단일 API 인스턴스·지속 볼륨 운영 승인·실배포는 미확정.
- 재겸에게 받을 확인: SQLite 단일 인스턴스/지속 볼륨 조건을 W1안으로 수용하는가? migration·백업·원장 담당 경로를 확인해 달라.
- 기훈에게 받을 확인: 클라이언트는 DB에 직접 쓰지 않고 실제 API만 사용하는 소비 경계에 동의하는가?

### SH01-C03

- 선한 관련성: 직접 보호 조건: 도메인의 studentId 검사는 인증이 아니므로 서버 owner 확인이 필요.
- 확인한 사실: 서버는 HttpOnly 쿠키와 owner/student 분리·30일 수명을 구현. 같은 student의 새 owner는 별도 복사본.
- 고정SHA 코드·기존 검사/결과: [sessions.py:13](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/sessions.py#L13) · [test_planning_api.py:72](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_planning_api.py#L72) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt)
- 미확인·한계: 같은 세션 focus 입력 보존과 같은 student 새owner 초기화를 함께 만족할 소비 계약은 미해결.
- 재겸에게 받을 확인: 수명/복원 제안을 확인하고 비밀이 아닌 범위 표식 대안·무효화 조건을 제출해 달라.
- 기훈에게 받을 확인: epoch/범위 확인 소비 계약에서 동일범위 복귀 시 유지·실제변경 시 초기화를 어떻게 보장할지 전이표를 제출해 달라.

### SH01-C04

- 선한 관련성: 직접 제공: domain/planning·tests/planning·도메인 seed/검증 인계만 선한 소유.
- 확인한 사실: 선한 public 함수는 __init__에서 export, server/roadmaps가 import하여 사용. HTTP·DB·UI 중복 구현 없음.
- 고정SHA 코드·기존 검사/결과: [__init__.py:7](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/domain/planning/__init__.py#L7) · [roadmaps.py:4](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/roadmaps.py#L4) · [seed.py:4](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/seed.py#L4)
- 미확인·한계: 공유 manifest/CI·새 E2E 소유권 합의는 각 담당 회신 필요. 문서상 경계가 상대 수락 증거는 아님.
- 재겸에게 받을 확인: server/requirements/migrations/CI/Docker/OpenAPI 실제 소유 경로와 공유 변경 절차를 확인해 달라.
- 기훈에게 받을 확인: api/session/roadmap/documents·공유 스타일/manifest·팀 E2E 경로 소유를 확인해 달라.

### SH01-C05

- 선한 관련성: 직접 제공/소비: 실제 함수와 HTTP 반환을 연결.
- 확인한 사실: evaluate_roadmap이 checks/progress/today와 식별자·version을 반환하고 서버/client가 소비. OpenAPI는 실제 제출 기준.
- 고정SHA 코드·기존 검사/결과: [engine.py:332](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/domain/planning/engine.py#L332) · [roadmaps.py:108](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/roadmaps.py#L108) · [roadmapApi.ts:42](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/frontend/src/roadmap/roadmapApi.ts#L42) · [openapi.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/docs/contracts/week1-v1/openapi.json)
- 미확인·한계: 구 CONTRACT 예시를 승인된 현재 API로 쓰지 않음. 미지원 계절학기/영역별 졸업판정은 별도.
- 재겸에게 받을 확인: 실제 OpenAPI·도메인 합성 결과를 계약 기준으로 수용하며 변경 시 소비자 영향 검사를 할 것인가?
- 기훈에게 받을 확인: client/types가 실제 API와 맞고 브라우저에서 학사 규칙을 재구현하지 않는 경계를 확인해 달라.

### SH01-C06

- 선한 관련성: 직접 제공: 실행 증거의 코드·시점·fake/실제를 분리하는 검수 책임.
- 확인한 사실: 자동검사/브라우저 SHA는 다르나 제품 트리 동일성 기록 존재. 입력유실2실패와 과거 예약금 실패를 보존.
- 고정SHA 코드·기존 검사/결과: [environment.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/environment.json) · [regression.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/regression.json) · [INTEGRATION-SAME-SESSION-FOCUS-DRAFT](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/server.txt)
- 미확인·한계: 같은 제품 트리는 동일 배포SHA의 실증을 대신하지 않음. 감사 도구는 팀 E2E 교차실행 완료 아님.
- 재겸에게 받을 확인: 원장 간헐 실패를 숨기지 않는 결정적 회귀·프런트 필수 gate·동일SHA 증거를 어떻게 제출할지 확인해 달라.
- 기훈에게 받을 확인: 선한 runner/관찰 ID를 팀 E2E로 편입하고 mock/실모델을 분리하는 실행·실패 정책을 확인해 달라.

### SH01-K01

- 선한 관련성: 직접 입력 계약: student/course/plan/item ID를 계산·검증에 사용.
- 확인한 사실: ID 기반 데이터 참조, 서버 owner 범위, template와 사용자 복사본 ID 분리. 동명 과목은 합치지 않음.
- 고정SHA 코드·기존 검사/결과: [engine.py:112](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/domain/planning/engine.py#L112) · [sessions.py:33](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/sessions.py#L33) · [test_planning.py:116](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/planning/test_planning.py#L116) · [planning.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/planning.txt)
- 미확인·한계: 이름·순번 매핑 금지. domain student 일치만으로 접근 허용하면 안 됨.
- 재겸에게 받을 확인: get/save/check/today에서 서버 owner+현재 student 검사를 모든 객체에 유지하는가?
- 기훈에게 받을 확인: 문서→문항→시도 링크에 실제 ID/version을 보존하며 표시 이름으로 재매핑하지 않는가?

### SH01-K02

- 선한 관련성: 직접 제공: 학적 조건·출처 불명 상태의 보수적 처리.
- 확인한 사실: goal null과 unknown profile 허용·불명 적용조건 needs_review·출처 표식 실DB roundtrip 보존.
- 고정SHA 코드·기존 검사/결과: [test_planning.py:41](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/planning/test_planning.py#L41) · [planning.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/planning.txt) · [test_server_integration.py:54](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/planning/test_server_integration.py#L54) · [planning.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/planning.txt)
- 미확인·한계: 실제 학교 전교/전학번 규칙 검증 아님. verified 표식 테스트는 합성 입력의 필드 보존 검사.
- 재겸에게 받을 확인: 학적 null·출처/적용상태를 DB/API에서 손실·기본 확정값으로 바꾸지 않는가?
- 기훈에게 받을 확인: synthetic/needs_review·goal null을 그대로 표시하고 미확인을 확정 추천/졸업가능으로 바꾸지 않는가?

### SH01-K03

- 선한 관련성: 직접 제공: build_seed/apply_seed·트랜잭션 경계는 서버 소비 조건.
- 확인한 사실: apply_seed는 사전 validate 후 콜백 호출, server seed는 실제 DB transaction. 반복 seed가 사용자의 계획 수정본을 덮지 않는 검사 통과.
- 고정SHA 코드·기존 검사/결과: [seed.py:15](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/domain/planning/seed.py#L15) · [seed.py:24](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/seed.py#L24) · [test_planning_api.py:19](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_planning_api.py#L19) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt)
- 미확인·한계: 실학생 자동 적재·PDF/정답/시도 seed는 이 계약 범위 아님.
- 재겸에게 받을 확인: 적재 전체 rollback·원본/소유자 복사본 분리와 재실행 보존을 계약으로 수용하는가?
- 기훈에게 받을 확인: seed template ID가 아닌 서버 발급 복사본으로 편집·저장하는 client 동작을 확인해 달라.

### SH01-K04

- 선한 관련성: 직접 입력 경계: 서버 저장된 plan/version만 도메인 계산에 전달.
- 확인한 사실: 전체 items+expectedVersion·new itemId 생략·recognitionStatus 서버 관리. stale409·입력오류·소유권 검사 통과.
- 고정SHA 코드·기존 검사/결과: [roadmaps.py:44](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/roadmaps.py#L44) · [test_planning_api.py:150](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_planning_api.py#L150) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt) · [GH-CONFLICT-EXPLICIT-REBASE](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json)
- 미확인·한계: 공식 이수 인정 입력/승인 UI 구현 완료 아님. 학생이 보낸 approved 신뢰 금지.
- 재겸에게 받을 확인: 신규/기존 item 구분·인정상태 리셋·version 충돌을 서버 기준으로 계속 보장하는가?
- 기훈에게 받을 확인: 전체 items와 기존 ID 유지·새 itemId 생략·409 후 학생 확인 재적용을 현재 계약으로 확인해 달라.

### SH01-K05

- 선한 관련성: 직접 제공: catalog/checks/today 도메인 조합과 요청 조건.
- 확인한 사실: catalog는 적용자료 조회, checks는 maxCredits/remainingTerms를 수용, today는 roadmapId와 서버시계로 평가. 반환 식별자/version 유지.
- 고정SHA 코드·기존 검사/결과: [roadmaps.py:18](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/roadmaps.py#L18) · [app.py:202](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/app.py#L202) · [app.py:206](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/app.py#L206) · [engine.py:332](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/domain/planning/engine.py#L332)
- 미확인·한계: today가 checks의 임의 옵션을 자동 공유한다고 가정하지 않음. 학사전체 요구조건 조회 완료 아님.
- 재겸에게 받을 확인: checks와 today 옵션 범위를 현재 구현대로 확인하고 추가가 필요하면 별도 변경안을 제출해 달라.
- 기훈에게 받을 확인: 저장된 version으로 재조회하며 checks/today의 응답 구조·옵션 차이를 client에서 보존하는가?

### SH01-K06

- 선한 관련성: 직접 제공: 계획/취득/포인트·졸업판정 범위.
- 확인한 사실: 계획6/취득0, 승인포인트만 합산, target 적용 규칙 사용, 0학기 평균 null, loaded_rules_only/not_evaluated.
- 고정SHA 코드·기존 검사/결과: [engine.py:264](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/domain/planning/engine.py#L264) · [test_planning.py:433](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/planning/test_planning.py#L433) · [planning.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/planning.txt) · [GH-APPROVED-POINTS-ONLY](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [GH-ZERO-REMAINING-TERMS](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json)
- 미확인·한계: 800은 합성학생1 예시. 실제 공식 졸업/비교과 인정 판정은 확인필요.
- 재겸에게 받을 확인: 포인트·인정 이력은 현재 owner/student의 승인 기록만 제공하는가?
- 기훈에게 받을 확인: 평균 null·부족 경고를 0 또는 졸업충족으로 오표시하지 않고 계획/실취득을 분리하는가?

### SH01-K07

- 선한 관련성: 학사 부분 직접 소비, 퀴즈 로컬상태는 타 담당 범위지만 통합 실패를 기록할 책임.
- 확인한 사실: 학사 저장/점검/오늘 행동 흐름은 통과. 추가 same-session focus 검사에서 퀴즈 편집/선택 유실2건 실패.
- 고정SHA 코드·기존 검사/결과: [GH-REMOVE-REQUIRED](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [GH-TODAY-AFTER-SAVE](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [INTEGRATION-SAME-SESSION-FOCUS-DRAFT](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [INTEGRATION-SAME-SESSION-FOCUS-SELECTION](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json)
- 미확인·한계: 계약 전체 준수로 결론내리지 않음. 동일범위 보존 vs 범위변경 초기화의 양쪽 조건을 해결해야 함.
- 재겸에게 받을 확인: 같은 학생 새owner와 동일 인증범위를 안전하게 구분할 대안·회귀 조건을 제시해 달라.
- 기훈에게 받을 확인: 우영과 같이 동일범위 입력보존·상이범위/401/늦은응답 초기화를 동시에 만족할 제공/소비 계약은 무엇인가?

### SH01-K08

- 선한 관련성: 직접 제공: 시간대/정렬과 PlanningError, HTTP 매핑은 서버·오류 표시는 client.
- 확인한 사실: 시간대 없는 now 거부·동일시각 정렬, 서버 _error_body·PlanningError 매핑, 실제 충돌/입력오류 UI 실패 표시.
- 고정SHA 코드·기존 검사/결과: [engine.py:71](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/domain/planning/engine.py#L71) · [app.py:68](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/server/app.py#L68) · [test_planning.py:222](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/planning/test_planning.py#L222) · [planning.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/planning.txt) · [GH-INVALID-TERM-PRESERVED](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json)
- 미확인·한계: 고정시계는 검사 전용. 문자열 메시지 변경을 오류code 계약 변경으로 착각하지 않음.
- 재겸에게 받을 확인: 서버 now 시간대·오류 code/message/requestId/details 형식과 예외를 성공으로 바꾸지 않는 처리를 확인해 달라.
- 기훈에게 받을 확인: code 분기·취소 오류/실패 구분·입력유지와 고정시계 비배포 조건을 확인해 달라.

## 미결정 목록과 다음 순서

| 항목 | 지금 확인된 범위 | 남은 결정/확인 | 누가 제출할지 |
|---|---|---|---|
| C01/02 스택·DB | 현재 구현/기존실행 있음 | 프런트도구·SQLite W1운영조건·공유경로 수용, 프런트포함CI/배포방식 | 재겸·기훈 기술ACK 후 선한 선택·승인 |
| C03/K07 세션범위 | 다른학생/새owner 초기화는 통과, 동일범위 focus 입력유실 재현 | 비밀없는 범위동일성 계약·내부상태보존과무효화·회귀계획 | 재겸 서버대안, 기훈 소비전이표, 우영 컨트롤러수정 |
| C04/05 경로·계약 | 실제제공함수와소비코드 확인 | 공유manifest/CI/runner 소유·변경절차·실제OpenAPI 수용 | 재겸·기훈 |
| C06 검증 | 로그·SHA·실패·같은제품트리 근거 확인 | 교차실행·팀runner·CI gate, 간헐실패원인·수정 | 기훈·재겸, 선한 최종검수 |
| 학교요건 | 합성조건의계산 검증 | 실제입학년도/단과대학/트랙별요건·출처·유효기간 검증 | 선한 자료검증·학교확인. 확인전needs_review |

재겸 ACK 경로 `docs/week-01/submissions/jaegyeom/v2/SH01-ACK.md`, 기훈 ACK 경로 `docs/week-01/submissions/gihoon/v2/SH01-ACK.md`. 각질문에 적용가능/수정필요/확인불가/해당없음·사유·파일·SHA·실행여부를 회신받는다. 이 파일은 그 회신을 대신 작성한 ACK가 아니다.

선한은 두 회신 차이를 비교해 선택지·추천·영향을 정리한 뒤 실제 팀장 승인자·KST시각·결정값을 기록한다. 문서작성 승인을 스택/세션/호스팅 승인으로 확대하지 않는다. 함수validator를 다시 구현하거나 타인코드를 변경하지 않았다.

## 검증·보고

[verify_evidence.py](verify_evidence.py)는 근거 객체의 커밋·파일 SHA256·줄/문자열·관찰ID/실제값·14개계약/INT12개누락·링크를 검사한다. 새 제품테스트·실모델/배포가 아니다. [자체검증 결과](validation.json), [검증로그](validation.txt)를 참고한다. 원래 SH01 부분완료·SH09 부분완료·SH10 미완료는 유지한다. 재겸/기훈 교차검수 전에는 독립확인 완료라고 쓰지 않는다.
