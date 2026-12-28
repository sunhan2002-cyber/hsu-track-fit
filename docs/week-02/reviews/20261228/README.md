# 2주차 제출 검수와 보완 지시서

[작업별 판정표](../../STATUS.md) · [공통 완료 조건](../../README.md)

| 담당 | 원격 제출 | 복사용 보완 지시 |
|---|---|---|
| 김재겸 | PR #8 8ae7ebc | [JG 01~04](jaegyeom.md) |
| 신기훈 | PR #7 6edfb83 | [GH 01~04](gihoon.md) |
| 김우영 | PR #6 6619ca4 | [WY 01~04](wooyoung.md) |
| 김원광 | 2주차 미제출(저장소 기준) | [WG 01~04](wongwang.md) |
| 김선한 | 브랜치 200a1ef | [SH 01~04](sunhan.md) |

위 표는 최초 검수 시점이다. [이후 선한 구현 4f361df·추가 검증](../../submissions/sunhan/verification.md)과 [재겸·원광 자료 인계](../../submissions/sunhan/catalog-handoff.md)를 함께 확인한다.

원격 브랜치·PR 헤드와 PR 대화·첨부를 대조했다. 김원광의 #1은 1주차 PDF 작업이다. 로컬 미게시 진척은 집계 대상에서 제외했다. 김선한의 제출은 브랜치로 확인했다. 네 작업 전부와 개인 PR·실행 근거를 갖춘 사람은 아직 없다.

## PR #9 후속 지시

PR #6, #7, #8의 헤드는 6619ca4, 6edfb83, 8ae7ebc로 동일하다. 각 PR의 대화·라인 댓글도 0건으로 확인했다. 팀원별 문서 하단에 새 검증 조건을 추가했다. [김선한 구현·실행 보고서](../../submissions/sunhan/verification.md)에 세 규칙의 출처와 검사 결과를 기록했다.

## 교차 실행 기록

| 대상 | 재실행과 결과 |
|---|---|
| #6 | frontend에서 npm run verify, 105/105 통과. 추천 필터·학생 전환과 빌드 확인 |
| #7 | frontend에서 npm run verify, 첫 병렬 실행에서 /lab 제목 검사 1건 실패, 단독 재실행 212/212 통과. 실패 원인은 미확정 |
| #8 | python -m unittest discover -s tests/server -t . -q, 99개 통과 |
| w2/jaegyeom/integration a6fb234 | python -m pytest -q --import-mode=importlib 213개와 하위 검사 124개 통과. frontend에서 npm run verify 212/212와 빌드·경로 확인 통과 |
| 같은 통합본 | frontend에서 npm run e2e -- --skip-build --python (Get-Command python).Source. Chrome 로컬 서버·임시 SQLite·합성 학생·모의 모델. 1주차 23/23, 2주차 20/23 통과. 실패 0, 생략 3 |

Windows에서 잠금 파일에 맞는 기존 로컬 frontend 의존성을 사용했다. 새 환경의 설치·실제 유료 모델·학교 계정 연동·실기기·동일 SHA의 개발 HTTPS는 이 실행으로 입증하지 않았다. 통합본에는 재겸의 실행기 제안 b1c57bc가 들어 있다. #7 단독과 구분한다.

## 통합 미통과 원인과 순서

1. tests/server/test_graduation_api.py의 test_sunhan_example_nine_of_fifteen에서 확정 잔여 6, 계획 승인 후 예상 잔여 0을 확인했다. test_engine_failure_keeps_rule_results도 통과했다. 서버의 졸업·추천 조회를 재사용한다.
2. frontend/src/approval/RecommendationWorkspace.tsx 기본값은 loadDemoRecommendations다. SYN-COURSE-01/02 저장 성공만으로 학생별 추천을 입증할 수 없다. 선한의 자료 인계, 원광의 엔진 제출, 우영·기훈의 실제 응답 연결을 병행한다. 재겸의 recommendations-api.patch는 제안 단계다.
3. frontend/e2e/week2.mjs가 W2-P2-GRADUATION-REMAINING, W2-P3-EXCEPTION-DETAIL, W2-P3-AI-FAILURE를 건너뛴다. API 부재라는 기존 설명은 통합본과 다르다. 기훈이 실제 화면에서 세 조건을 실행하고 재겸이 같은 코드의 CI·HTTPS 증거를 제출한 뒤 선한이 재판정한다.

현재 로컬에서 예시 추천으로 선택·저장·복원과 PDF 흐름을 시연할 수 있다. 학생별 추천과 졸업 잔여가 연결된 2주차 전체 시연은 승인 보류다.
