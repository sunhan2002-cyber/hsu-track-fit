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
- 우영 제공: 학생선택/문항검수/QuestionCard/Feedback/Status 표현 컴포넌트. props/events 계약만 사용하고 DB·fetch 내장 금지.
- 기훈 제공: API adapter, page containers, applySelection({optionId,inputMode,questId,version}) 공통명령. 금주inputMode=click/keyboard, 후속hand/voice도 같은 경로.
- 재겸 제공: HTTP·소유권·영속저장·채점·배포. 생성 모듈은 원광 제공물 호출.
- 선한 제공: seed 및 공개사용 가능한 PDF·정답 기준. fixture ID는 실제 학교 공식코드와 구분.

## 테스트 자료 계약

SYN-STU-01 목표미정1학년 / SYN-STU-02 계획관리 재학생, SYN-COURSE-01/02, 객관식3문항·각3선지·정답1개를 초기 제안으로 한다. 실제수치·필드는 D1 승인. 정상PDF·다른내용PDF·빈/손상/스캔/상한초과 fixture와 source_manifest를 준비한다. fixture 코드는 가상임을 명시하고 학교 개설강좌로 오인시키지 않는다.
