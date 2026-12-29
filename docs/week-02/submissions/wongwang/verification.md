# 김원광 2주차 1차 구현

기준 main 9373141. 지시서: origin/docs/week-02-assignments-20261224. 비교 계약: origin/w2/jaegyeom/academic-api의 server/recommendations.py와 schemas.CourseCandidate, origin/w2/wooyoung/recommendations의 model.ts. 실행 Python 3.12.0.

| 과제 | 판정 | 구현·실행 근거 | 남은 조건 |
|---|---|---|---|
| W2-WG-01 | 부분 완료 | trackfit_courses.engine.ObjectiveIndex: 목표 해시·태그 버전별 재사용, 명시적 목표 문구만 색인. 발표/무관한 스토리텔링/데이터분석/빈 목표 검사 | 공식 카탈로그 인계, 영속 색인 저장은 서버 소유, 태그 사전 합의 |
| W2-WG-02 | 부분 완료 | recommend: 이수·검증된 선수조건·수강불가 필터, 필수→부족 영역→역량→안정 ID 정렬. 과거/불명 구분 | 졸업 영역 ID와 category 매핑 합의, 선호·목표 직무 연결, 실 카탈로그 검수 |
| W2-WG-03 | 부분 완료 | explain: 기본 0호출, 최대5후보·짧은 이유만 전송, 캐시 재사용, 오류시 규칙 결과 유지. 승인되지 않은 문구는 거부 | 현재 선택적 모델 결과는 기존 이유의 정확한 재사용만 허용. 자연어 재서술 기능·서버 영속 캐시·원장·실모델 미연결 |
| W2-WG-04 | 부분 완료 | 서버 engine callable 및 UI CourseCandidate 모양에 맞춘 순수 함수 | 서버 주입·실제 HTTP·근거 열기·선택 계획 적용·UI 전공/교양 검증 미실행 |

검사: `python -m unittest discover -s tests/week2 -v` 종료 0, 5개 통과. 모두 합성 데이터 단위검사다. 실 OpenAI·DB·브라우저·HTTPS 검증은 수행하지 않았다.

역량 초안은 기존 UI ID presentation/writing/research/collaboration/portfolio를 사용한다. 문제 해결 전용 ID는 현재 소비 계약에 없어 추가하지 않았다. 문장별 키워드 검사는 의미 추론의 대체물이 아니며 부정문을 보수적으로 제외한다. 색인은 프로세스 메모리이므로 서버가 결과를 영속 저장해야 재시작 후 재사용할 수 있다.

## 연결 인계

재겸: `from trackfit_courses import recommend`; 기존 evaluate의 engine에 주입. 입력은 student/history/graduation/courses/required 키워드. 추가 선택 입력은 term(기본2027-1), ObjectiveIndex 인스턴스. 서버·schema·migration 파일은 수정하지 않았다.

카탈로그 필요 칸: courseId/courseCode/title/category/objectives/eligibility(all,unknown,ineligible)/prerequisites/prerequisitesStatus/offerings[{term,section,status,sourceStatus,sourceUrl,checkedOn}]. courseCode와 courseId를 동일하다고 강제하지 않는다. 과거 개설은 past이며 현재 확정으로 승격하지 않는다. 미확인 조건은 unverified와 이유에 표시한다.

선한: 부족 영역 areaId와 category의 정확한 대응표, 필수 후보 ruleId의 검증 상태 인계 필요. 현재 동일 ID 합성 표본만 검증했다.

우영·기훈: 후보 id/courseId/title/kind/term/offering/tags/reason/source/ruleId 반환. 계획 저장은 기존 승인 흐름에서 수행한다. 원문 근거 조회를 위한 courseId→수업목표 evidence 연계는 추가 합의 필요.

다음 단계는 위 연결을 같은 SHA에서 확인하는 것이다. 본 제출은 4개 전체 완료나 통합 완료 판정이 아니다.
