# 김선한 planning 모듈 연결 지침

2026-12-15 구현 및 결함 수정 제출. Python 3.12 표준 라이브러리만 사용한다. ADR-001의 Python 서버에서 직접 import한다. **이 문서는 제공된 함수의 계약이며 HTTP·DB 경로에 대한 팀원 합의 또는 연결 완료 기록이 아니다.** 관련 담당자가 수신 후 기존 서버/화면 계약에 매핑한다. [수정·검증 결과](../week-01/submissions/sunhan/v2/FIX.md).

## 가져오기와 실행

저장소 루트에서 실행한다.

```python
from domain.planning import build_seed, evaluate_roadmap, PlanningError

# fixture와 academic은 각각 JSON 파일을 읽은 dict.
data = build_seed(fixture, academic)
profile, plan = data['students'][0], data['roadmaps'][0]
result = evaluate_roadmap(
    profile, plan, data, now='2026-12-15T09:00:00+09:00',
    max_credits=18, remaining_terms=3,
    point_records=[{'recordId': 'SYN-P1', 'points': 200, 'status': 'approved'}],
)
```

```text
python -m unittest discover -s tests/planning -v
python -m domain.planning --now 2026-12-15T09:00:00+09:00
python -m domain.planning --now 2026-12-15T09:00:00+09:00 --export-seed
python tools/week1/record_planning_validation.py
python tools/week1/recheck_planning.py --phase fix
```

CLI는 로컬 도메인 실행이다. HTTP 서버·웹 UI·실제 DB·OpenAI를 실행하지 않는다.

## 함수 계약

| 함수 | 입력 | 출력 및 오류 |
|---|---|---|
| `validate_dataset(data)` | students/courses/roadmaps 필수 배열, rules/calendar 선택 배열 | 정상은 원본 반환, 중복 ID·없는 과목 참조·음수/비유한 학점·잘못된 날짜/상태는 `PlanningError` |
| `list_applicable_catalog(profile,data,on=YYYY-MM-DD)` | studentId와 nullable cohortYear/collegeId/trackIds/goal | courses/rules/calendar, 항목별 applicabilityStatus=applies/needs_review. 명확한 불일치는 제외 |
| `calculate_credits(profile,plan,courses)` | 동일 studentId의 version>=1 계획, 과목 배열 | plannedCredits/ByTerm, earnedCredits, issues |
| `check_plan(profile,plan,data,on=...,max_credits=None)` | 조회와 같은 적용일, 학생 부담 한도 | ruleId/sourceStatus/itemIds/status를 포함한 issues, credits, coverage, graduationDecision |
| `calculate_progress(target_points=...,point_records=...,remaining_terms=...)` | 목표 또는 null, 승인/예정 기록 배열, 남은 학기 정수 또는 null | 승인합계, 미달량, 올림 평균 또는 null, 상태. 예정 합계(`plannedPoints`)와 계획대로 받았을 때의 미달량(`projectedRemainingPoints`)은 따로 주며 승인합계·평균·상태를 바꾸지 않는다 |
| `rank_actions(now=...,actions=...)` | 시간대 있는 ISO 시각 또는 datetime, 중복 없는 actionId 배열 | topAction 한 개 또는 null, nextActions, laterActions, excludedActionIds |
| `evaluate_roadmap(profile,plan,data,now=...,max_credits=None,point_records=None,remaining_terms=None,learning_actions=None,target_points=None,requirement_issues=None)` | 위 입력을 조합. `target_points`는 학교가 적어 준 본인 목표라 규칙의 목표 대신 쓴다. `requirement_issues`는 졸업 점검이 찾은 부족으로 `checks.issues` 맨 앞에 넣고 할 일에도 올린다 | studentId/roadmapId/version, checks/progress/today. 입력 변경 없음 |
| `fixes.term_issues(items,facts,cohort=None)` | 계획의 과목, 과목 사실 `{courseId: {title, credits, kind, trackName, curriculum, opens, last, sourceUrl}}`, 입학연도 | 교육과정과 다른 학기(`OFFERING_MISMATCH`)와 학교 신청 상한을 넘은 학기(`SCHOOL_LOAD_EXCEEDED`). `check_plan`의 issues와 같은 모양에 `sourceUrl`을 더한다 |
| `fixes.missed_issues(items,facts,timeline)` | 상태가 `failed`나 `cancelled`인 과목이 있는 계획, 과목 사실, `Timeline` | 듣지 못한 과목마다 `COURSE_MISSED`. 그 학기에 남는 학점, 다시 열리는 학기, 이름의 번호가 이어지는 과목을 함께 적는다 |
| `fixes.substitutes(item,order,facts,timeline,known=())` | 듣지 못한 과목, 추천 순서의 과목코드, 과목 사실, `Timeline`, 그 전에 들었거나 계획한 과목의 이름 | 빈자리에 넣을 만한 과목코드. 이수구분과 트랙이 같고 그 학기에 열리는 것만, 학점이 같고 학년이 가까운 것부터 |
| `fixes.propose(need,items,facts,timeline,limit=None)` | 고칠 문제(`required`·`load`·`term`·`repeat`·`missed`), 계획의 과목, 과목 사실, `Timeline`, 한 학기에 채울 수 있는 학점 | 수정안 `[{title, changes, items, left}]` 두 개까지(`missed`는 세 개까지). 적용한 계획을 다시 점검하는 일은 부르는 쪽이 한다. 입력 변경 없음 |
| `build_seed(fixture,academic)` | isSynthetic=true fixture와 합성 규칙·일정 | planning-seed-1; 학생·과목·계획·규칙·일정만 포함 |
| `apply_seed(bundle,upsert)` | bundle과 backend upsert callback | 테이블별 처리 건수. 예외를 삼키지 않고 전파 |

`PlanningError.code`: INVALID_INPUT, DUPLICATE_ID, UNKNOWN_COURSE, PROFILE_MISMATCH. 서버가 오류 응답 규격·상태코드에 매핑한다. 잘못된 요청을 성공값으로 바꾸지 않는다.

calendar의 courseId는 생략 또는 null을 허용하며, 값이 있으면 과목 ID를 실제 참조해야 한다. 형식이 잘못된 enum/참조 값은 INVALID_INPUT, 형식은 맞지만 없는 과목 ID는 UNKNOWN_COURSE다. evaluate_roadmap의 point_records, learning_actions, requirement_issues는 None일 때만 빈 배열로 취급한다. 빈 객체·문자열·불리언은 배열로 바꾸지 않고 거부한다.

## 데이터의 뜻과 계산 경계

- `sourceStatus`=synthetic(합성), verified(검증 출처), needs_review(미확인). 합성도 시연 계산에는 쓰되 공식 요건으로 표시하지 않는다. 시스템 중복·부담 계산의 verified는 계산 규칙 검증이며 학교의 학점 제한을 뜻하지 않는다.
- 적용 범위의 cohortFrom/cohortTo와 effectiveFrom/effectiveTo는 양끝 포함이다. collegeIds는 소속 일치, trackIds는 후보 중 하나 이상과 일치한다. 조건은 AND. 알 수 없는 필수 적용 조건은 needs_review다. 범위 키 오타는 거부한다.
- 로드맵 version은 전달·반환한다. 세션 ownerId 확인, 타인 자료 차단, expectedVersion 비교와 409 처리는 **서버 책임**이다. studentId 일치 검사는 인증을 대신하지 않는다.
- W1 학점 항목은 kind=course, term=YYYY-1 또는 YYYY-2다. 계절학기/대체과목/전공·교양 영역별 졸업판정은 아직 지원하지 않는다. 미지원 입력을 조용히 합산하지 않는다.
- planned/registered를 계획 학점으로 계산한다. 동일 courseId+term 중복은 한 번 합산하고 문제를 반환한다. cancelled/failed는 합산 제외. 다른 학기의 재수강 계획은 각 학기 수강 부담에 포함한다.
- completed이며 recognitionStatus=approved인 기록만 취득으로 인정한다. courseId별 한 번만 부여하며 과목 자체가 needs_review이면 취득 보류한다. 동명과목을 합치지 않는다. 다른 ID 간 대체인정은 구현되지 않았다.
- 필수과목을 계획에 넣었다는 것은 실제 취득·졸업을 뜻하지 않는다. 모든 점검은 coverage=loaded_rules_only, graduationDecision=not_evaluated다. 필수 누락은 대상 항목 자체가 없으므로 itemIds=[]이고 ruleId로 원인 과목을 조회한다.
- 비교과는 recordId별 approved만 합산한다. planned는 제외. 목표 충족 시 남은 양·평균=0. 미달인데 남은 학기=0이면 no_remaining_terms와 평균 null. 명백히 불일치하는 규칙을 제외한 뒤 목표가 하나이고 적용이 확정됐을 때만 계산한다. 적용 가능성이 남은 needs_review 목표가 하나라도 있거나 목표가 여러 개이면 needs_review, 목표/미달/평균=null로 보류하며 승인합계는 유지한다. 800pt는 첫 합성 학생용 예시이며 전체 학생에게 강제하지 않는다.
- now는 반드시 시간대를 포함한다. 내부 정렬은 한국시간. 현재부터 7일 이내 마감이 우선, 기한 없는 계획 점검·선행학습, 기한 없는 학습 순서다. 같은 조건은 actionId로 정렬한다. 이는 W1 구현 기준이며 확정된 학교 정책이 아니다.
- dueAt과 정확히 같은 순간까지 접수 행동을 보여준다. deadline 모집 종료 후 제외하며, 마감 지난 learning은 미완료 작업으로 유지한다. completed/cancelled 제외. 아직 모집 전·7일 이후·미확인 자료는 laterActions다. 임의의 마감을 만들지 않는다.
- laterActions도 원본 문자열 대신 실제 시각으로 정렬한다. 동일 시각은 actionId 순이며 기한 없는 항목은 마지막이다. 반환 dueAt 원문은 유지한다.
- 수정안은 과목을 넣고 옮기고 빼는 목록이다. 필수과목은 교육과정의 학기와 학년에 맞는 첫 학기에 넣고, 자리가 없으면 그 학기의 전공선택·일반선택·교양을 적은 수부터 다른 학기로 옮긴다. 전공필수와 필수교양, 이미 신청했거나 들은 과목은 다른 과목의 자리를 만들려고 옮기지 않는다. 남은 학기에 자리가 없으면 넣지 않고 `left`로 돌려준다. 없는 과목이나 학기를 만들지 않는다.
- 듣지 못한 과목의 학기는 과목 사실의 `missed`에 담아 다시 권하지 않는다. 교양은 교육과정에 학기가 없어, 다른 학기에만 열렸던 과목은 맨 뒤에 놓고 그 학기에 열리는지 확인이 필요하다고 적는다. '언어2'는 '언어1'을 그 전에 들었거나 계획했을 때만 권하고, 신청 절차가 따로 있는 현장실습과 IPP는 권하지 않는다. 먼저 들어야 하는 과목인지는 학교 자료에 없어 판단하지 않는다.
- 학교의 학기당 신청 상한은 2016학번부터 18학점(조건을 채우면 21학점), 2015학번까지 20학점(23학점)이다. 학번을 모르면 앞의 기준이다. 근거와 확인일은 `data/academic/course-load-2026.json`에 있다.
- 합성 일정 sourceUrl=null을 실제 링크처럼 표시하지 않는다. 실제 공식 규칙·일정을 적재할 때 검증된 원본 링크와 적용 범위를 채워야 한다.

## 재겸에게 연결 요청

현재 서버/마이그레이션 제출이 없어 실제 연결은 미완료다. 서버 저장소 루트의 import 경로에 이 패키지를 포함하고 기존 서비스 계층에서 함수를 호출한다. 새 HTTP 서버나 별도 DB를 선한 모듈이 만들지 않는다.

1. 서버가 세션 ownerId를 확인하고 그 소유자의 profile/plan/성적 인정 기록/비교과 승인 기록을 읽는다. 클라이언트가 보낸 approved를 신뢰하지 않는다.
2. 현재 계획 version과 expectedVersion을 검사하고, 학생이 승인한 변경만 저장한다.
3. 조회/점검/today 서비스에서 evaluate_roadmap을 호출한다. now는 서버 시계의 시간대 있는 datetime으로 전달한다. 변경 후 저장된 새 version으로 재계산한다.
4. 실제 migration 테이블에 맞춰 `upsert(table,id_field,row)`를 구현한다. roadmap.items 정규화도 서버 어댑터가 담당한다. **apply_seed 전체를 한 DB transaction으로 감싸고**, 실패 시 rollback한다. 두 번 실행 후 동일 ID별 레코드 수를 DB로 조회해 제출한다. 로컬 테스트의 dict callback은 실제 DB 검증이 아니다.
5. seed는 demo fixture로만 명시적으로 호출하고 실제 학생/세션과 자동 혼합하지 않는다. PDF 문서·문항·정답·시도는 seed하지 않는다.

## 기훈에게 연결 요청

서버와 화면이 제출되면 공통 client를 통해 위 결과를 받는다. 브라우저에서 학사 규칙을 별도 재구현하지 않는다.

1. 선택한 studentId/roadmapId/version을 유지하고 과목 삭제→서버 저장→checks/today 재조회한다.
2. 필수 누락 메시지와 합성 표시를 표시한다. 학생 복원/수정 승인 후 경고가 사라지는지 확인한다. topAction만 첫 행동으로, next/later는 별도 목록으로 표현한다.
3. 기훈 E2E 러너에서 baseline6→필수 삭제3+문제→복원6+문제해소를 같은 사용자 세션으로 검사한다. 새로고침 후 저장 유지, 오래된 version 수정 거부, 다른 세션 접근 차단도 재겸과 확인한다.

## 실제 E2E·배포 검수에 필요한 증거

현재는 도메인 시나리오만 실행했다. 전체 사용자 흐름은 미실행이다. 재겸·기훈 코드가 제출되면 서버 실제 명령, DB seed 두 번 실행/조회, API 응답, 브라우저 E2E, 배포 HTTPS URL과 통합 SHA를 남겨야 SH07~10을 완료 처리할 수 있다. PDF→문제→풀이→저장의 전체 검수는 원광·우영 모듈까지 통합한 뒤 수행한다.


## 2026-12-18 실제 연결 확인

`server.seed.load_bundle → build_seed → apply_seed → server.seed.make_upsert`를 실제 migration SQLite와 transaction에서 실행했다. sourceStatus는 record_json으로 보존된다. `server.roadmaps.catalog`는 list_applicable_catalog, `server.roadmaps.evaluate`는 evaluate_roadmap을 호출한다. 원격 HTTP·동의·소유권·expectedVersion 검사는 기존 서버에 맡긴다. 화면은 기존 공통 client와 RoadmapWorkspace/TodayWorkspace를 그대로 사용한다.

2027-01-01부터 점검은 `server.plan_checks.check`가 맡는다. 졸업 점검과 `term_issues`의 결과를 `evaluate_roadmap`에 넘기고, 문제마다 `propose`의 수정안을 적용해 다시 점검한 결과를 붙인다.

같은 SHA에서 로드맵 삭제→문제 발생→today 갱신→복원→문제 해소를 확인했다. [실행 증거·한계](../week-01/submissions/sunhan/v2/INTEGRATION-20261218.md). 위의 ‘현재는 도메인만 실행’은 이전 시점의 기록이다. 전원 합의·HTTPS·실 OpenAI·전체 PDF/풀이 경로 검증까지 완료됐다는 뜻은 아니다.
