# 졸업요건 계산 연결 지시

김선한의 2주차 졸업 점검 도메인은 `domain.planning.graduation.evaluate_graduation`에 있다. 아래는 팀 구현에 사용할 계약 제안이며, 서버 응답에 붙일 위치와 필드명은 기존 API를 확인한 뒤 관련 담당자와 맞춘다.

## 재겸 AI에 전달

- 서버가 실제 학생 범위를 확인하고 승인된 학적과 이수 기록만 정규화한다. 프로필의 `cohortYear`, `collegeId`, `primaryTrackCode`, `secondaryTrackCode`, `programPath`, `admissionType`, `exceptionStatus`, 정수형 `graduationMonth`를 학교 근거와 연결한다. 값이 미확인인 조건은 `null`을 전달한다.
- `regular-dual`은 한성대 2024~2026학년도 일반 신입학, 표준 융합전공Ⅰ 공통 규칙을 적용할 수 있다고 확인한 경우에만 선택한다. 일반 계열 여부나 편입·특수·개별 예외가 미확인인 학생에 이 구분을 기본 설정하지 않는다. `hotel-capstone`은 미래플러스대학 W020의 작품 경로 한 항목을 검증하는 규칙 집합이다. 두 결과 모두 전체 졸업사정 확정으로 사용하지 않는다. `demo`는 가상 학생 전용이다.
- 한 과목의 학점·이수구분·최종 배정 트랙은 정규화 단계에서 승인 근거를 확인한다. `courseCode`, `credits`, `category`, `trackSlot`, `status`, `recognitionStatus`를 전달한다. 재수강 인정과 상호인정은 최종 학사 배정에 따라 단일 인정 행으로 매핑하고 미확인 배정은 `needs_review`를 사용한다.
- `courses`는 이수·수강 내역이고 `plans`는 저장된 계획이다. 계획 항목의 `approved`는 예상치에 쓸 과목 분류가 확인됐다는 뜻이며 확정 학점 인정과 별개다. 확인되지 않은 미래 과목은 예상 합계에서도 제외한다. 증빙과 포인트는 승인 여부를 따로 넘기고 `ledger_complete`는 해당 원장이 전부 확보된 경우에만 기록한다.
- 검증할 때 A 학생의 요청으로 B 학생의 이수·계획이 섞이지 않는지, 파일 승인 전후와 계획 PATCH 전후에 확정·예상이 각각 맞는지 API 통합 테스트로 확인한다.

## 원광 AI에 전달

- `missingRequirements`에는 적용 규칙과 기록이 확인되고, 확정 및 계획 예상치 모두에서 남아 있는 필수과목만 나온다. `ruleId`, `courseCode`, `courseTitle`, `reason`, `sourceStatus`, `sources`로 설명과 근거를 연결한다.
- 영역별 부족 학점은 `areas`에서 읽을 수 있다. `needs_review`·`synthetic`은 실제 필수 판정의 근거로 승격하지 않는다. 필수과목도 해당 학기 개설·선수·수강 조건을 과목 카탈로그에서 확인한다.
- 시연 검증에서 후보에 과목을 추가하기 전에는 `SYN-BASIC-01`이 나오고, 승인 가능한 계획에 추가한 뒤에는 확정 잔여 1은 유지되며 추천 목록에서만 제거되는지 확인한다.

## 우영·기훈 AI에 전달

- 같은 `ruleId`로 졸업 점검과 추천 이유가 연결되도록 한다. `confirmed`·`remaining`은 확정 이수와 잔여량, `projected`·`projectedRemaining`은 계획과 수강 중을 포함한 예상치다. 확정 9/15와 예상 15/15는 서로 다른 항목에 표시한다.
- `remainingCourseCount=null`은 확정 과목 수 근거가 없다는 뜻이다. `needs_review`는 사유·출처를 노출한다. `modeled_requirements_met`는 **계산한 항목 충족**으로 표현한다. 분석 범위를 넘어 졸업 가능으로 표시하지 않는다.
- 저장 전후 GET 결과, 취소, 동시 수정 충돌 및 새로고침을 확인한다. 예외 미확인 학생에서 숫자 미제공을 0으로 바꾸거나 졸업 가능으로 표기하는지 점검한다.
