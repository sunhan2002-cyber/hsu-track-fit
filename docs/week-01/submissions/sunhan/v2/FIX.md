# 김선한 도메인 결함 5건 수정·검증

2026-12-15. 수정 코드 커밋 [b5716e4](https://github.com/sunhan2002-cyber/hsu-track-fit/commit/b5716e4e414ad29dd7e60af2c49127d6c44acbe0). 이전 [실패 검수 기록](RECHECK.md)과 recheck-evidence는 보존하고, 수정 후 결과를 fix-evidence에 별도로 저장했다.

## 수정 전후

| 결함 | 수정 동작 | 확인 결과 |
|---|---|---|
| RV01 미확인 비교과 목표 무시 | 명백한 불일치는 제외하되 적용 가능성이 남은 미확인 목표가 있으면 충족 판정 보류 | 승인800 유지, 목표/미달/평균=null, status=needs_review |
| RV02 일정 과목 참조 누락 | 선택 courseId가 있으면 과목 목록에서 참조 검사. null/미지정 허용 | 없는 ID는 UNKNOWN_COURSE, 잘못된 타입은 INVALID_INPUT |
| RV03 TypeError 발생 | enum·과목/학생 참조 타입 검사 후 집합·사전 조회 | 배열/객체/불리언 등 잘못된 JSON에 PlanningError INVALID_INPUT |
| RV04 잘못된 배열 입력 수용 | optional 배열은 None일 때만 []로 대체 | point_records와 learning_actions 각각 {}, 빈 문자열, False 등을 오류 처리 |
| RV05 시간대가 다른 일정 정렬 | laterActions의 dueAt을 같은 시간대로 환산해 정렬 | 실제 마감순, 같은 시각은 actionId 순, 기한 없음은 마지막 |

회귀 테스트13개를 추가했다. 미확인 목표가 다른 입학년도이면 정상 목표를 계속 적용하는 조건, None/빈 배열 허용, 실제 승인 포인트 보존, 같은 마감의 안정적 정렬과 미확인 행동 상태 유지도 검사한다.

## 실제 실행 근거

Python3.12.16에서 다음을 실행해 **종료코드0**을 확인했다.

```text
python tools/week1/recheck_planning.py --phase fix
```

| 검사 | 결과 | 근거 |
|---|---|---|
| 도메인 단위·조합 검사 | 기존43+추가13=56개 통과 | [로그](fix-evidence/domain-tests.txt) |
| 기존 fixture 회귀 | 12개 통과 | [로그](fix-evidence/fixture-tests.txt) |
| 추가 요구조건 RV01~05 | 5개 모두 통과, 실패0 | [실제 응답](fix-evidence/results.json) |
| 로컬 baseline→삭제→복원 CLI | 종료코드0 | [실제 출력](fix-evidence/scenario.json) |

results.json의 reviewedCommit은 b5716e4이며 uncommittedCodeChanges=false다. 검사 대상 파일 SHA256도 기록했다. 이 실행은 실제 DB/API/UI/배포 또는 OpenAI 호출 검증을 포함하지 않는다.

## 과제 상태와 남은 작업

수정 후 **완료5·부분완료2·미완료3**으로 판정한다. 완료는 본인 순수 도메인 구현·실행 기준이며 교차검수·전체 통합을 뜻하지 않는다.

- SH02~06 완료: 조회·학점·점검·비교과·행동 정렬. 재현된 SH05·06 결함은 해결됐다.
- SH01 부분완료: 입력 오류 결함은 수정됐으나 재겸·기훈의 제공 계약 확인이 남았다.
- SH07 부분완료: seed adapter는 있고 실제 서버 DB 적재·재실행·조회 검증이 남았다.
- SH08~10 미완료: 실제 API/화면 연결, 실제 E2E·교차실행, 통합 배포 검수 필요.

기훈 PR2의 로드맵/today는 화면 골격이다. 타 담당 코드를 변경하거나 그 작업을 완료 처리하지 않았다. 공개 학사자료는 여전히 합성 예시이며 실제 학교 졸업요건·일정 적재는 완료되지 않았다. 김선한 코드는 개인 브랜치에 게시하며 main 병합·전체 앱 시연 완료로 표시하지 않는다.
