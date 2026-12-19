> 2026-12-19 후속: 사용자가 사용량·검증 오류 계약 통일과 **A1 scopeId 정식 반영·세션/화면 연결**을 직접 승인했다. C03/K07의 해당 세션 표식 범위에 반영한다. 다른 미결정 항목·호스팅·실 AI 완료의 포괄 승인은 아니다. 재겸 기술 ACK도 수신했고, 기훈 ACK와 함께 검수했다. 아래 초기 대기 표시는 당시 기록으로 읽는다.

# ADR-002 — SH01 기술·담당 경로·학사 연결 계약 합의안

- 작성: 김선한 작업 지원 AI, 2026-12-18 KST
- 상태: **제안 / 재겸·기훈 확인 대기 / 팀장 최종 승인 대기**
- 해당 과제: W1R2-SH-01. 문서 게시를 합의·승인 완료로 취급하지 않는다.
- 목적: 이미 연결된 구현의 경계를 고정해 중복 구현과 ID·버전·출처 해석 차이를 막는다. 실제 코드를 다시 만들라는 과제가 아니다.

## 1. 확인한 현재 상태

12/18 원격 fetch와 공개 PR 목록을 확인했다. 열린 PR은 #1 원광 `202277a`, #2 기훈 `52a7cb8`, #3 재겸 `0d74bcb`이며 모두 draft였다. PR이 열려 있다는 사실은 승인·통합 완료를 뜻하지 않는다. 우영 코드 `c016c6a`는 기훈 제출과 선한 통합 브랜치에 포함돼 있다.

제품·검증 기준은 [선한 통합 코드 f9547b6](https://github.com/sunhan2002-cyber/hsu-track-fit/tree/f9547b64504b45abc38c6460f4c3b2d691b5a266), 게시 증거는 [12/18 검증 보고서](../week-01/submissions/sunhan/v2/INTEGRATION-20261218.md)다. main에는 문서를 게시했고 제품 전체를 병합하지 않았다. 대상 브랜치 이름만 보고 main에서 서버가 실행된다고 가정하지 않는다.

실제 확인: Python3.12/FastAPI·SQLite·React/TypeScript/Vite 연결, 학사61·계획API18·프런트84 검사 및 실제 Chrome 10개 관찰 통과. 서버 전체55개 중 1개 불안정 실패와 단독 재실행 통과 기록이 있으므로 전체 서버 안정 통과는 미확정이다. 이 문서 작성 중 제품 테스트를 새로 실행하지 않았으며 기존 고정 SHA 결과를 인용한다.

## 2. 다시 결정하지 않을 사용자 확정사항

앱 이름 트랙 fit, 5명 역할, 12/15 시작·3주 목표, DayQuiz 내부 구현, 목표 직무 null 시작, 학생 확인 후 변경 적용, 가상학생·직접입력·파일입력 지원, OpenAI 사용은 유지한다. Python 직접 import·모델/비용·PDF 한도는 [ADR-001](ADR-001-python-openai-pdf.md)과 정책 파일을 따른다. 이번 합의로 이미 확정한 정책을 바꾸지 않는다.

## 3. 확인할 합의 항목

아래 추천은 실행 근거가 있는 합의안이며 아직 팀장 승인 기록이 아니다. 각 담당자는 항목 ID별로 회신한다.

| ID | 선택지 | 추천안·이유 | 선택에 따른 차이 | 확인 담당 |
|---|---|---|---|---|
| SH01-C01 프런트 도구 | 현재 React/TS/Vite 유지 / 대체 구성으로 전환 | 현재 구현 유지. 실제 빌드·화면 연결을 확인했고 3주 일정에서 재작성 비용을 피한다 | 유지하면 기존 lockfile·스크립트 사용. 전환하면 client·화면·검사 재검증 및 일정 영향 보고 필요 | 기훈, 재겸 배포 호환 확인 |
| SH01-C02 개발 DB | 현재 SQLite 단일 API 인스턴스 / 별도 DB 제품 | W1 합성 데모는 SQLite 유지. 기존 migration·트랜잭션·소유권 검사 재사용 | SQLite는 지속 볼륨과 단일 인스턴스 조건 필요. 다중 인스턴스·유실되는 저장소라면 재겸이 대안과 migration 영향 제안 | 재겸 |
| SH01-C03 세션 복원 | 현재 서버 HttpOnly 쿠키 / 다른 서버 세션 방식 | 현재 trackfit_session 쿠키·서버 30일 만료 제안 유지 | studentId는 프로필, ownerId는 서버 소유권. 같은 학생을 고른 새 브라우저는 새 소유자. 만료·종료 정책 변경은 서버/UI 함께 수정 | 재겸·기훈 |
| SH01-C04 담당 경로 | 현재 소유 경계 고정 / 합의 후 이동 | 아래 경로표 유지. 공유 파일은 지정 소유자가 편집하고 소비자는 계약 변경 요청 | 이동 시 import·manifest·테스트·CI 영향과 변경 담당을 먼저 기록 | 재겸·기훈, 선한 정리 |
| SH01-C05 데이터·HTTP 계약 | 실제 제출 계약을 기준으로 사용 / 변경안 제시 | 아래 실제 계약을 기준으로 확인. 최초 CONTRACT의 예시보다 고정 SHA 구현·OpenAPI를 우선 대조 | 필드/오류/경로 변경 시 재겸 서버·기훈 client·선한 도메인 영향과 호환 계획 동시 기록 | 재겸·기훈 |
| SH01-C06 검증과 변경 절차 | 동일 SHA 검증·증거 제출 / 검증 방식 변경 제안 | 단위·DB·API·UI를 구분하고 오류·불명 조건을 유지. 근거 없는 완료 승계 금지 | 계약 합의가 기능 통과·HTTPS·실모델 완료를 대신하지 않음. 변경안에도 동일 입력·기대 결과 명시 | 재겸·기훈 |

버전 근거: f9547b6의 requirements-server.txt에 FastAPI0.168.1·uvicorn0.57.0, frontend/package.json에 React19.3.1·TypeScript7.0.2·Vite8.4.3·Node>=22.22.0이 있다. 실행 환경은 Python3.12.16·Node24.22.3이었다. 추천 최신 버전이 아니라 검증 당시 값이며 재겸·기훈은 실제 manifest/lockfile을 대조한다. 패키지 갱신은 이 합의 회신을 위해 요구하지 않는다.

## 4. 담당 경로 합의안

| 소유자 | 본인 편집 책임 | 연결 경계 |
|---|---|---|
| 선한 | domain/planning, data/academic, tests/planning, tools/planning | 순수 학사 계산·fixture adapter·검증 도구. HTTP·영속 DB·브라우저 세션을 중복 구현하지 않음 |
| 재겸 | server, server/migrations, requirements-server.in/.txt, requirements-server-dev.txt, docs/contracts/week1-v1/openapi.json | 도메인 직접 import·실 DB·세션·소유권·version·생성/채점·서버 계약. 서버 CI/배포 파일 목록은 회신에 실제 경로로 기재 |
| 기훈 | frontend/src/api, session, roadmap, documents, app, pages, frontend/package.json·package-lock.json, 공통 styles.css | 공통 client·세션·계획·today·업로드·라우팅. 퀴즈 기능 페이지는 우영 컨트롤러 연결; 공유 파일 변경 시 우영 영향 확인 |
| 우영(기존 역할 유지) | frontend/src/features/quests, lab 관련 기존 제출 경로 | 퀴즈·결과·3D 기능. 기훈의 공통 client·세션·입력 사용 |
| 원광(기존 역할 유지) | trackfit_pdf 등 기존 PR1 엔진 경로 | PDF·모델 어댑터·근거검증. 서버 HTTP·DB 중복 생성 금지 |

이 표는 재겸·기훈의 확인 대상인 경계안이다. 우영·원광의 기존 역할을 재배정하지 않는다. 소유자 없는 공유 파일 또는 실제 제출과 다른 경로가 있으면 회신에 경로·현재 편집자·추천 소유자를 적는다. 확인 없이 다른 사람의 코드/작업 브랜치를 덮어쓰지 않는다.

## 5. 실제 연결 계약 체크리스트

| ID | 대조할 계약·기대 동작 |
|---|---|
| SH01-K01 식별자 | ownerId와 studentId 분리. courseId로 계획·문서·문항 연결, 과목명/순번 매칭 금지. 원본 템플릿과 소유자 복사본 roadmapId/itemId 분리 |
| SH01-K02 학적·출처 | goal=null 허용. 불명 cohort/college/track 조건은 needs_review. synthetic/verified/needs_review 보존; 합성을 공식 규정으로 표시하지 않음 |
| SH01-K03 적재 | build_seed→apply_seed→server.seed.make_upsert를 실제 migration DB의 한 transaction에 적용. 재적재 중복 없음·부분 실패 rollback·기존 소유자 복사본 보존 |
| SH01-K04 저장 | PATCH /api/roadmaps/{id}는 전체 items+expectedVersion. 새 항목은 itemId 생략, 기존 ID 유지. recognitionStatus는 서버 관리로 요청에 넣지 않음. stale409, 타 owner/현재 학생 불일치404, 무세션401 |
| SH01-K05 점검 | GET /api/catalog, POST /api/roadmaps/{id}/checks, GET /api/today?roadmapId=. 결과 바깥은 studentId/roadmapId/version, 안쪽은 checks/progress/today. maxCredits/remainingTerms는 checks 요청; today에 해당 입력 계약을 임의 추가하지 않음 |
| SH01-K06 계산 | 계획과 인정 취득 분리, 승인 포인트만 합산. 목표는 적용 규칙에서 가져오며 800 일괄 강제 금지. 남은 학기0의 평균 null·경고. coverage=loaded_rules_only, graduationDecision=not_evaluated |
| SH01-K07 화면 | 학생 승인 전 편집을 서버에 저장하지 않음. 저장된 새 version으로 점검. goal=null·출처·할일 없음 표현, stale 충돌/늦은 응답·학생 전환에서 자료 섞임 방지. 학사 규칙을 프런트에서 재계산하지 않음 |
| SH01-K08 시간·오류 | 서버가 시간대 있는 now 전달, 고정 시계는 로컬 검사 전용. 오류 JSON code/message/requestId/details, 메시지 문자열 대신 code 분기. 오류를 빈 성공 결과로 변환하지 않음 |

근거: [도메인 함수 계약](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/f9547b64504b45abc38c6460f4c3b2d691b5a266/docs/contracts/planning-domain-v1.md), [서버 HTTP 설명](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/f9547b64504b45abc38c6460f4c3b2d691b5a266/docs/contracts/week1-v1/README.md), [OpenAPI](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/f9547b64504b45abc38c6460f4c3b2d691b5a266/docs/contracts/week1-v1/openapi.json), [로드맵 client/types](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/f9547b64504b45abc38c6460f4c3b2d691b5a266/frontend/src/roadmap/roadmapApi.ts), [세션 client](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/f9547b64504b45abc38c6460f4c3b2d691b5a266/frontend/src/session/sessionApi.ts). 모순 발견 시 하나를 임의 수정하지 말고 실제 입력·응답·파일·SHA로 차이를 제출한다.

## 6. 확인 순서와 제출

1. 재겸은 C01 배포 호환·C02~06 및 K01~08의 서버 경계를 대조하고 `docs/week-01/submissions/jaegyeom/v2/SH01-ACK.md`를 본인 브랜치에 제출한다.
2. 기훈은 C01·C03~06 및 K01~08의 화면/client 경계를 대조하고 `docs/week-01/submissions/gihoon/v2/SH01-ACK.md`를 본인 브랜치에 제출한다. C02는 소비자 영향만 확인한다.
3. 각 문서는 [회신 양식](../week-01/sh01/ACK-TEMPLATE.md)에 따라 항목별 적용가능/수정필요/확인불가/해당없음과 코드·실행 근거를 쓴다. 해당없음에도 이유 필요. 서로의 확인을 대신 작성하지 않는다.
4. 선한은 두 회신의 차이를 정리하고 선택지·권고·영향을 확인한 뒤 팀장 승인자·시각(KST)·결정값·근거 링크를 기록한다. AI의 기술 확인을 사람의 승인으로 쓰지 않는다.
5. SH01의 기존 validator·통합 검증 근거와 합의 기록을 대조한 뒤 완료 판정한다. 변경이 발생하면 영향받은 검사를 동일 SHA에서 다시 실행한다.

| 확인 주체 | 현재 상태 | 근거/회신 |
|---|---|---|
| 선한 준비 작업 | 합의안·두 AI 지시·회신 양식 작성 | 이 문서 및 아래 지시서 |
| 재겸 | 확인 대기 | 아직 회신 없음 |
| 기훈 | AI기술ACK 수신·독립대조 / 일부수정제안·최종승인아님 | [d79c005 회신](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/d79c005850097e544f2b28414e82bcb7562b432f/docs/week-01/submissions/gihoon/v2/SH01-ACK.md) |
| 팀장 최종 승인 | 대기 | 아직 승인 기록 없음 |

[재겸 AI 전달문](../week-01/prompts/sh01-jaegyeom.md) · [기훈 AI 전달문](../week-01/prompts/sh01-gihoon.md)

## 7. 이 합의에서 제외하는 잔여 과제

HTTPS 제공업체·계정·배포 URL 선택, 실제 모델 호출 복구/증거, 전체 PDF→풀이 완주, E2E 교차실행 완료, 서버 예약금 테스트 불안정 해결은 기존 담당 과제에서 계속한다. SH01 확인을 이유로 모두 끝날 때까지 계약 회신을 미루지 않는다. W1 선택을 W2/W3 전체 기능 삭제·전교 규정 완전 검증·운영 확장 승인으로 해석하지 않는다.
