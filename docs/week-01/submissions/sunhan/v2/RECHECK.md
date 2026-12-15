> 이후 RV01~05를 수정했고 추가 검사5개가 모두 통과했다. 현재 판정은 [수정 후 결과](FIX.md)를 따른다. 아래 내용과 recheck-evidence는 수정 전 실패 기록이다.

# 김선한 과제 재검증 — 미완료 조건 정정

2026-12-15, 검증 대상 커밋 `45d51e1241db4e19423195b473b87b56112d085e`. 기존 검사 재실행과 추가 입력 검증을 수행했다. 제품 코드 수정은 하지 않았다. 기존 테스트 통과만으로 완료 판정했던 SH05·06에 결함이 있어 **완료에서 부분완료로 정정**한다.

## 실행 결과

Python3.12.16에서 `python tools/week1/recheck_planning.py` 실행. **종료코드1**: 기존 도메인43개·fixture12개 검사와 CLI는 통과했으나 추가 요구조건 검사5개가 전부 실패했다. 실패를 통과로 처리하지 않았다.

- [기계 판독 결과·입력 기대값·실제 출력](recheck-evidence/results.json)
- [도메인 재실행43개](recheck-evidence/domain-tests.txt), [회귀 재실행12개](recheck-evidence/fixture-tests.txt)
- [baseline/삭제/복원 재실행](recheck-evidence/scenario.json)
- [재현 스크립트](../../../../../tools/week1/recheck_planning.py)

## 직접 재현한 결함

| ID·중요도 | 입력 | 기대 | 실제 | 관련 작업·코드 |
|---|---|---|---|---|
| RV01 높음 | 적용 목표800 + 미확인 목표1000, 승인800 | 목표 충족 확정 보류, needs_review | 미확인 목표를 제외하고 target_met | SH05, [engine.py:321](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/45d51e1241db4e19423195b473b87b56112d085e/domain/planning/engine.py#L321) |
| RV02 중간 | calendar에 존재하지 않는 courseId | UNKNOWN_COURSE 입력 오류 | 정상 검증 통과 | SH01, [engine.py:140](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/45d51e1241db4e19423195b473b87b56112d085e/domain/planning/engine.py#L140) |
| RV03 중간 | sourceStatus=[] | PlanningError INVALID_INPUT | TypeError 발생 | SH01, [engine.py:84](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/45d51e1241db4e19423195b473b87b56112d085e/domain/planning/engine.py#L84) |
| RV04 중간 | point_records={}, learning_actions={} | 배열 형식 오류 | or [] 처리로 정상 입력처럼 수용 | SH01/08, [engine.py:323](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/45d51e1241db4e19423195b473b87b56112d085e/domain/planning/engine.py#L323), [329](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/45d51e1241db4e19423195b473b87b56112d085e/domain/planning/engine.py#L329) |
| RV05 중간 | 나중 일정 2개에 서로 다른 시간대 표기 | 같은 기준 시각으로 환산해 마감순 정렬 | 원본 ISO 문자열로 정렬해 늦은 일정이 먼저 | SH06, [engine.py:311](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/45d51e1241db4e19423195b473b87b56112d085e/domain/planning/engine.py#L311) |

RV01은 원시 포인트 산식의 오류가 아니라 `evaluate_roadmap`이 적용 목표를 고르는 경로의 오류다. checks에는 RULE_NEEDS_REVIEW가 있어도 progress가 충족을 단정하여 결과가 서로 모순된다. RV03은 현재 웹 서버에서 500이 관찰된 것은 아니며, 서버가 생기면 예외 매핑을 우회할 위험이 있는 **로컬 TypeError 재현**이다.

## 작업별 최신 판정

| 작업 | 판정 | 미충족 조건 |
|---|---|---|
| SH01 | 부분완료 | RV02·03·04 보완, 재겸·기훈 계약 확인 |
| SH02 | 완료 | 제공된 합성 데이터에서 순수 조회 완료. 실제 공식 데이터 적재·전체 학교 조사 완료를 뜻하지 않음 |
| SH03 | 완료 | 순수 학점 계산의 기존 완료조건 재검사 통과. API/성적 실연동 미검증 |
| SH04 | 완료 | 삭제/복원·개설·부담 점검 재검사 통과. 실제 화면 연결 미완료 |
| SH05 | 부분완료 | RV01 목표 선택 시 미확인 규칙 보류 필요 |
| SH06 | 부분완료 | RV05 나중 일정의 시간대 정렬 필요 |
| SH07 | 부분완료 | adapter 테스트 더블만 검증. 실제 migration/DB 적재·재실행·조회 필요 |
| SH08 | 미완료 | 실제 API와 화면 데이터 연결·조작 관찰 필요. RV04 입력 보완도 필요 |
| SH09 | 미완료 | 실제 브라우저 E2E 및 타 팀원 교차실행 필요 |
| SH10 | 미완료 | 개발 HTTPS URL·통합 SHA·배포 검수 필요 |

현재 **완료3·부분완료4·미완료3**. 완료3개는 본인 도메인 검사 기준이며 독립 교차검수·전체 통합 완료가 아니다. 새로 발견한5개 결함은 김선한 코드에서 직접 수정 가능한 항목이며 다른 팀원을 기다릴 이유가 없다.

## 최신 원격 제출 확인

- main: `063b783ec22597348042c4006e1097680a00b9b1`.
- [PR #1](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/1): 원광 PDF 엔진, draft, head202277a.
- [PR #2](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/2): 기훈 화면 골격, draft, head`61a0c246e27c1fd48d4deca6ded0f324fff8489d`.
- PR2의 RoadmapPage.tsx와 TodayPage.tsx는 PlaceholderPage를 반환한다. 실제 편집/조회/도메인 연결은 없다. GH01 실행골격의 존재를 확인했으며 기훈의14개 검사·빌드 결과는 본 감사에서 독립 재실행하지 않았다.
- 김선한 코드는 `w1/sunhan/planning-domain`에만 게시돼 있으며 main 미병합. 재겸 서버/DB 브랜치는 이번 fetch에서 확인되지 않았다. 팀원 개인 PC 작업은 확인 불가다.

이전 보고의 “기훈 화면 미제출/원광 PR만 존재”는 당시 상태다. 이번 확인에서는 화면 골격 제출은 확인됐지만 SH08~10을 완료할 실제 연결 대상은 여전히 부족하다. 공식 학사 규칙/실제 일정은 아직 없고 합성 데이터만 있다. 전체 앱 시연은 현재 불가다.

## 김선한 AI에 전달할 보완 지시

당신은 트랙 fit 김선한 담당 AI다. 검증 기준45d51e1의 재검증에서 SH01/05/06에 RV01~05가 재현됐다. 기존 타 담당자 범위를 변경하지 말고 `domain/planning`과 그 테스트에서 다음을 고쳐라.

1. 적용 가능성이 남은 needs_review 비교과 목표가 있으면 확정 목표를 선택하지 말고 targetPoints=null/status=needs_review로 보류하라. 명백히 다른 학번·소속의 목표는 기존처럼 제외하고, 승인 포인트 합계는 유지하라.
2. calendar의 선택 courseId가 있으면 실제 과목 ID 참조를 검사하라. 없는 ID는 UNKNOWN_COURSE, 형식이 잘못되면 INVALID_INPUT으로 반환하라.
3. enum·참조 필드 타입을 먼저 검사하여 배열·객체 등 잘못된 JSON도 TypeError 대신 PlanningError가 되게 하라.
4. optional 배열은 None일 때만 빈 배열로 대체하고 빈 dict·문자열·False는 입력 오류로 거부하라. evaluate_roadmap의 point_records와 learning_actions 각각 독립 검증하라.
5. laterActions도 dueAt을 실제 시각으로 변환해 정렬하라. 미래 모집·미확인 자료·빈 기한·동일 마감의 안정적 ID 정렬·기존 우선행동은 유지하라.

기존43개·fixture12개 유지, 추가5개 재현 조건을 회귀검사에 넣고 recheck_planning.py 종료코드0을 확인하라. 보완 전후 결과와 SHA를 남기고 완료 상태를 재판정하라. DB/API/UI/E2E/배포와 교차검수는 실제 실행 없이 완료 처리하지 말라. 이것은 보완 지시이며 수정 완료 기록이 아니다.
