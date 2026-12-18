> 2026-12-18 SH01: [실제 제출 계약 대조표·확인 순서](../decisions/ADR-002-sh01-integration-agreement.md#5-실제-연결-계약-체크리스트). 도메인·실제 OpenAPI·공통 client의 고정 SHA 근거를 포함한 합의안이며 담당자 회신 대기입니다. 아래 최초 예시와 구분합니다.

> 검사에 사용한 실제 제출 API: [재겸 PR3 OpenAPI](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/ae5f2960fa837394f80c4dc5d7e0b4a182ec6564/docs/contracts/week1-v1/openapi.json). 아래 최초 초안과 실제 제출 차이를 확인하고 각 수정 지시서대로 연결한다. API 제품 코드는 아직 main에 병합하지 않았다.

> Python 연결·모델/예산·PDF한도는 [ADR-001](../decisions/ADR-001-python-openai-pdf.md)로 확정. 기존 초안에서 충돌하는 부분은 해당 ADR 우선. ownerId는 세션 소유자, studentId는 학적 프로필로 분리한다.

# 계약 v2 — 구현 경계 갱신, 기술·필드 v1승인 대기

이 문서의 HTTP경로/필드 상세는기존v0.1 초안을기반으로한제안이다. 현재존재하는API가아니며D1관련담당확인후승인한다. **역할경계는최신사용자요청의구현중심v2과제로갱신**한다. 아래옛경계와충돌하면이상단을우선한다.

- 선한 제공: listApplicableCatalog(profile), checkPlan(profile,plan,rules), calculateProgress(actual,requirements), rankActions(now,plan,calendar,learning) 의미의모듈. 이름/시그니처/언어는합의후고정. 제공결과에ruleId/itemId/status/sourceStatus/reason을포함한다.
- 재겸: 학사조회/점검/today HTTP와영속저장,서버채점·세션소유. 선한·원광모듈호출,도메인재구현금지.
- 우영: 검수편집/승인/풀이/결과의로컬상태·mutation컨트롤러까지소유. 기훈APIclient주입. 기훈이동일기능컨트롤러를중복작성하지않음.
- 기훈: 공통APIclient·세션·라우팅·로드맵/업로드/today·선택명령·E2E. click/keyboard/hand/voice는하나의선택함수를호출.
- 원광: 추출/생성/검증·OCR/근거질문 실험·목표기반복습엔진. 세션·HTTP·DB를중복구현하지않음.

## 새 데이터 계약 제안

Rule{ruleId,applicability,kind,parameters,sourceStatus,sourceUrl?,effectiveFrom?,effectiveTo?}; PlanIssue{code,itemIds,ruleId,severity,status,message}; Progress{plannedCredits,earnedCredits,approvedPoints,remainingPoints,remainingTerms,averagePerTerm?}; Action{actionId,courseId?,kind,dueAt?,priority,reason,sourceUrl?,status}. 미확인규칙은needs_review,남은학기0은나눗셈대신경고.

Calendar/시간표/파일입력/증빙은W2에확장해도ID와상태를유지. HTTP경로예시는 GET /api/catalog,POST /api/roadmaps/{id}/checks,GET /api/today 이며추가계약초안이다. REST형식/기술을승인사실로강제하지않는다.

## 기존 상세계약(상단역할갱신 외 제안으로 유지)

# 연결 계약 v0.1 — D1 합의할 구현 중립 초안

아래 경로·필드명은 연결 작업을 시작하기 위한 제안이다. 현재 존재하는 API가 아니다. D1 재겸·기훈·원광·우영 확인 후 선한 승인, docs/contracts/week1-v1에 실제 JSON Schema 또는 OpenAPI와 예제를 확정한다. 실제 경로가 바뀌면 전원 어댑터와 테스트를 함께 갱신한다. 언어·DB·호스팅을 여기서 가정하지 않는다.

## 객체와 관계

| 객체 | 최소 필드 |
|---|---|
| Student | studentId, cohortYear, term, collegeId, trackIds, goal(nullable), isSynthetic |
| Course | courseId, title, credits, sourceStatus(verified/synthetic/needs_review) |
| Roadmap | roadmapId, studentId, version, items[{itemId,courseId,term,kind,status}] |
| Document | documentId, studentId, courseId, filename, status, pages[{pageNumber,text}], failureCode(nullable) |
| Quest(편집/서버전용) | questId, version, studentId, courseId, documentId, objectiveId, prompt, options[{optionId,text}], correctOptionId, explanation, sources[{pageNumber,quote}], status(draft/approved) |
| Quest(풀이응답) | questId,version,prompt,options,sources의 위치 정보. 답 제출 전 correctOptionId·정답해설 노출 금지 |
| Attempt | attemptId,studentId,questId,questVersion,selectedOptionId,isCorrect,submittedAt,feedback,sources |

서버가 세션 소유자를 판단한다. 요청 studentId만 믿지 않는다. 문서·문항·로드맵 과목은 같은courseId. 재편집 문항은 새version, 과거시도는 과거version 유지. 동일학생 두 과목도 분리. 과목명 동명 테스트 포함.

## HTTP 경로 제안

| 조작 | 제안 경로 | 성공 결과·검사 |
|---|---|---|
| 가상 세션 시작 | POST /api/demo/sessions | 세션 소유 studentId 반환; 다른 세션 문서 접근 차단 |
| 학생·과목 조회 | GET /api/students/me, GET /api/courses | 가상 표시·목표null 지원 |
| 로드맵 작성/조회 | POST /api/roadmaps, GET /api/roadmaps/{id} | version과 저장된 항목 복원 |
| 계획 갱신 | PATCH /api/roadmaps/{id} | expectedVersion 확인, 오래된 수정409 |
| PDF 업로드 | POST /api/documents multipart(file,courseId) | documentId,status; 확정 크기·형식·소유권 검사 |
| 처리조회 | GET /api/documents/{id} | uploaded/extracting/ready/failed, 페이지·실패코드 |
| 문제 생성 | POST /api/documents/{id}/quests | ready만 허용, 생성 작업ID·draft문항 |
| 검수·수정 | PATCH /api/quests/{id} | 검증 실패하면 승인 거부, version 확인 |
| 문항 승인 | POST /api/quests/{id}/approve | 근거 유효·단일정답인 draft만 approved |
| 풀이용 문항 | GET /api/courses/{id}/quests | approved만, 제출 전 정답 비공개 |
| 답안 제출 | POST /api/attempts | questId,questVersion,selectedOptionId,clientRequestId; 서버채점·시도저장 |
| 결과 조회 | GET /api/attempts?courseId=... | 소유 세션 기록만, 최신·이전 시도 식별 |

처리가 오래 걸리면202+jobId로 조회하는 방식 또는 확정된 다른 계약을 쓴다. 오류 JSON은 {code,message,requestId,details}; 키/원문전체/내부스택 반환 금지. 예상 오류400입력/401세션/403또는404타인자료/409버전충돌/413크기/415형식/422추출·근거불가/429한도/503의존실패. 최종 상태코드는 계약 승인으로 고정한다.

## 모듈 경계

- 원광 제공: extract(documentBytes, limits) → pages 또는 typed failure; generate(pages, config) → draft candidates; validate(candidate,pages) → validation result. 실제 모듈 위치·호출 규약은 재겸과 합의한다.
- 우영 제공: 공통 표현컴포넌트와 검수/승인/풀이/기록 컨트롤러. 통신은 기훈 공통client를 주입하며 세션·DB를 중복구현하지 않는다.
- 기훈 제공: API adapter, page containers, applySelection({optionId,inputMode,questId,version}) 공통명령. 금주inputMode=click/keyboard, 후속hand/voice도 같은 경로.
- 재겸 제공: HTTP·소유권·영속저장·채점·배포. 생성 모듈은 원광 제공물 호출.
- 선한 제공: 학사조회·점검·포인트·행동우선순위 도메인과 seed adapter, 공개사용 가능한 PDF·정답 기준. fixture ID는 실제 학교 공식코드와 구분.

## 테스트 자료 계약

SYN-STU-01 목표미정1학년 / SYN-STU-02 계획관리 재학생, SYN-COURSE-01/02, 객관식3문항·각3선지·정답1개를 초기 제안으로 한다. 실제수치·필드는 D1 승인. 정상PDF·다른내용PDF·빈/손상/스캔/상한초과 fixture와 source_manifest를 준비한다. fixture 코드는 가상임을 명시하고 학교 개설강좌로 오인시키지 않는다.
