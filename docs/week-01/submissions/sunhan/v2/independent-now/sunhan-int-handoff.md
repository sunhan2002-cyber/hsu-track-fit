# SH-NOW-02 — INT01~12 검수 인계

담당 김선한 / 작성지원 AI / 2026-12-18 KST / 원래 SH09·SH10의 독립 인계 범위.

**인계 산출물 자체검증 제출이며 전체 통합 최종 통과 아님.** 이번에 새 제품 실행·실모델·배포 검증을 하지 않았다. 과거실행을 아래 입력/기대/실제/검사ID·SHA와 대조했다. 원래 [REVIEW](../../../../REVIEW.md)의 INT01~12 정의를 유지하며 축소하지 않는다.

## 증거의 시점과 재사용 범위

- 최신 제품·브라우저 `2490f3b1face8cbd7ebe437e8add1a8ee298dbb2`, 자동회귀1be7dc1·프런트04f1978의 제품8개트리 동일성: [environment.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/environment.json). 완전히동일한Git SHA에서모든명령을실행했다는뜻은아니며 동일배포SHA검수는미실행이다.
- 기록게시커밋 `2e04a32234a257dad775831e690d8fda4a7d1739`: 자동218개통과·실브라우저21중19통과/2실패·CI프런트skipped·실제완료작업재시작/smoke복원. 검사21개는전원INT12완료건수가아니다.
- 우영기록 `e8850f41ba65d5e9d13148239fe1262260035f0d`: 명시fake모델의실UI24통과·원광어댑터4실패·서버54/55예약금1실패. 나중서버55통과로간헐실패해결을선언하지않는다.
- 선한기록 `e11060c7bdbbf8e810692e5b6f4860526eb084a9`: 제품f9547b6의실DB/계획API/브라우저10개·동의전미저장/학사삭제복원/0학기. 모든학교학사규정검증아님.
- 브라우저viewport/가상카메라·일부이벤트/네트워크타이밍주입·명시fake는각원로그대로이며 물리모바일/실제OS전환/실모델로승계하지않는다.

## 판정 요약

| INT | 로컬 판정 | 남은 핵심 |
|---|---|---|
| INT01 | 부분 | 통합코드 clean 설치·필수 frontend gate·실제 CI/배포 동일SHA |
| INT02 | 로컬완료 | HTTPS와 팀원 교차실행은 별도; 이 행의 로컬 학사 흐름만 완료 |
| INT03 | 로컬완료 | 실제 학교 자료 적용·실포인트 승인 연동을 주장하지 않음 |
| INT04 | 부분 | 같은과목 실제PDF2종 각각 실제생성·사람근거평가·배포와연결; 현재fake로대체불가 |
| INT05 | 로컬완료 | 퀴즈focus 입력유실은 INT09/10 실패로 별도 유지; 실모델/HTTPS는 INT04/12 |
| INT06 | 로컬완료 | 실모델문항/HTTPS·입력유실 수정후 전체회귀는 별도 |
| INT07 | 부분 | 중단전후 queued/running 결정적 경계검사·실배포/실모델 snapshot 비교 남음 |
| INT08 | 로컬완료 | 반대조건인 같은범위 입력보존 실패를 INT08 성공으로 덮지 않음. 수정후 양쪽 동시 재검사 |
| INT09 | 부분 | 실네트워크모델 오류/원장·같은범위보존·진행중종료를 수정후 재검사. 실패를skip하지 않음 |
| INT10 | 부분 | focus결함수정·수정후전환회귀·실제모바일 환경결과 별도 |
| INT11 | 부분 | 현재 각자NOW 실험 결과·권한/미지원·cleanup·실장비/모의 구분·후속 담당 기록 |
| INT12 | 미실행 | 유효서버키/원장·어댑터·focus수정·프런트포함HTTPS·교차실행. 외부지출/새계정 승인 별도 |

로컬완료5(INT02/03/05/06/08)·부분6(INT01/04/07/09/10/11)·미실행1(INT12). 로컬완료는 그 행의 로컬 입력/관찰 범위이며 실모델/HTTPS·실기기·전체최종통과를 포함하지 않는다.

## INT01 — 부분

- 입력·조작: 새 checkout·설정·seed·build·기동·CI의 SHA를 기록
- 기대 결과: clean 환경에서 실제 전원코드가 검사·기동되고 실패 gate 작동
- 기존 실제 결과: 기존 설치 의존성으로 로컬 build/기동·CI 조회. CI 프런트 단계 skipped, clean npm ci/다른PC 미검증. Docker는 원격CI 성공만 확인.
- 코드/검사ID·실행 근거: [frontend.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/frontend.txt) · [github-actions-jobs.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/github-actions-jobs.json) · [environment.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/environment.json)
- 실행명령/인계: `npm --prefix frontend run verify; python -m server.seed; health 조회 (로그의 과거 명령)`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 기훈 runner·재겸 CI/배포, 선한 검수
- 남은 게이트·추가 관찰: 통합코드 clean 설치·필수 frontend gate·실제 CI/배포 동일SHA

## INT02 — 로컬완료

- 입력·조작: 합성 SYN-STU-01 goal=null→필수 SYN-COURSE-01 삭제/저장→복원→새로고침
- 기대 결과: 계획6→3→6·취득0 유지·필수경고 발생/해소·서버version 갱신
- 기존 실제 결과: 실UI/API로 삭제v2·복원v3·새로고침과 학생 확인 저장 확인. 이수/졸업 완료로 계산하지 않음.
- 코드/검사ID·실행 근거: [GH-SESSION-START-GOAL-NULL](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [GH-REMOVE-REQUIRED](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [GH-RESTORE-RELOAD](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [browser-results.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e11060c7bdbbf8e810692e5b6f4860526eb084a9/docs/week-01/submissions/sunhan/v2/integration-20261218/browser-results.json)
- 실행명령/인계: `python tools/planning/verify_integration.py --playwright <package> --browser <chrome>; python tools/audit/gh_browser_runner.py`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 선한 도메인·기훈 화면·재겸 저장
- 남은 게이트·추가 관찰: HTTPS와 팀원 교차실행은 별도; 이 행의 로컬 학사 흐름만 완료

## INT03 — 로컬완료

- 입력·조작: 학적/고정시계·승인200+예정900·목표800/3학기·0학기·학습미완료
- 기대 결과: 적용 학적 규칙·승인만 합산600/3=200·0학기평균null·마감과학습행동 반영
- 기존 실제 결과: 합성 DB 직접 입력 포인트·UI 표시, 도메인학적경계 및 서버 학습행동 회귀 통과. 공식포인트 입력 UI가 아님.
- 코드/검사ID·실행 근거: [GH-APPROVED-POINTS-ONLY](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [GH-ZERO-REMAINING-TERMS](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [test_planning.py:86](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/planning/test_planning.py#L86) · [planning.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/planning.txt) · [test_quests_api.py:243](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_quests_api.py#L243) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt)
- 실행명령/인계: `python -m unittest discover -s tests/planning -v; python -m unittest tests.server.test_planning_api tests.server.test_quests_api -v`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 선한 계산·재겸 승인기록/learning·기훈 표시
- 남은 게이트·추가 관찰: 실제 학교 자료 적용·실포인트 승인 연동을 주장하지 않음

## INT04 — 부분

- 입력·조작: 동일 과목에 실제PDF2종 업로드→실제OpenAI 생성
- 기대 결과: 두 문서별 다른 본문근거·페이지·draft·실사용량/원장정산
- 기존 실제 결과: 최근 UI는 두PDF를 서로 다른 과목으로 업로드하고 한PDF fake 생성. 동일과목2문서 실모델 비교는 미실행. 실제 어댑터 계약4실패.
- 코드/검사ID·실행 근거: [GH-UPLOAD-TWO-COURSES-AFTER-ERROR](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [GH-DOCUMENT-TO-QUEST-LINK-GENERATION](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [contract-probes.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/contract-probes.json)
- 실행명령/인계: `python tools/audit/probe_contracts.py (모의 HTTP); 실제 호출은 별도 승인키·기존예산·원장 경로에서 수행`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 원광 어댑터/평가·재겸 원장·기훈 업로드
- 남은 게이트·추가 관찰: 같은과목 실제PDF2종 각각 실제생성·사람근거평가·배포와연결; 현재fake로대체불가

## INT05 — 로컬완료

- 입력·조작: 없는인용 승인→정상근거 복원/저장→승인→풀이목록
- 기대 결과: 잘못된근거422/UI차단·정상만승인·정답/해설 사전비공개
- 기존 실제 결과: 실제HTTP/UI·명시fake 문항에서 검수/승인·풀이 비노출 관찰 통과. 실제모델 내용정확성은 범위밖.
- 코드/검사ID·실행 근거: [UI-INVALID-SOURCE](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [UI-APPROVE](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [UI-UNSAVED-AND-NO-ANSWER-LEAK](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [test_quests_api.py:184](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_quests_api.py#L184) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt)
- 실행명령/인계: `python tools/audit/wy_browser_runner.py; python -m unittest tests.server.test_quests_api -v`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 우영 UI·재겸 승인·원광 검증
- 남은 게이트·추가 관찰: 퀴즈focus 입력유실은 INT09/10 실패로 별도 유지; 실모델/HTTPS는 INT04/12

## INT06 — 로컬완료

- 입력·조작: 정답/오답·isCorrect변조·연타·같은requestId 재전송·새시도
- 기대 결과: 서버채점·중복1건·새시도별도·근거해설 연결
- 기존 실제 결과: 실UI 정답/오답·더블클릭과 서버 변조/재전송·과거snapshot 회귀 통과. 선택 focus 유지 실패는 별도.
- 코드/검사ID·실행 근거: [UI-CORRECT-DOUBLECLICK-HISTORY-SOURCE](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [UI-KEYBOARD-WRONG-SECOND-ATTEMPT](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [test_quests_api.py:193](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_quests_api.py#L193) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt) · [test_quests_api.py:203](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_quests_api.py#L203) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt)
- 실행명령/인계: `python -m unittest tests.server.test_quests_api -v; python tools/audit/wy_browser_runner.py`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 재겸 채점·우영 제출/기훈 연결
- 남은 게이트·추가 관찰: 실모델문항/HTTPS·입력유실 수정후 전체회귀는 별도

## INT07 — 부분

- 입력·조작: v1답안 저장→v2문항수정·이전시도조회·서버프로세스 재시작
- 기대 결과: 과거정답/원문·계획/답안 보존, 동일소유자 복원, 중단job도 정책대로 정리
- 기존 실제 결과: v1snapshot 불변 서버검사·완료작업 실제프로세스재시작/smoke/화면복원 통과. queued 재시작 예약금 검사는 앞선 같은 제품에서 간헐실패·최근통과로 미해결.
- 코드/검사ID·실행 근거: [test_quests_api.py:212](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_quests_api.py#L212) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt) · [JG-GH-ACTUAL-PROCESS-RESTART](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [smoke-after-restart.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/smoke-after-restart.txt) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/server.txt)
- 실행명령/인계: `python tools/server/smoke.py <url> --state <private-tmp>; 재시작 뒤 같은명령. python -m unittest tests.server.test_quests_api -v`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 재겸 worker/ledger·우영 snapshot화면·기훈 runner
- 남은 게이트·추가 관찰: 중단전후 queued/running 결정적 경계검사·실배포/실모델 snapshot 비교 남음

## INT08 — 로컬완료

- 입력·조작: 타owner GET/PATCH/submit·A→B·늦은A응답·동일student 새owner·401
- 기대 결과: 권한차단·이전자료/응답제거·A복귀서버기록 복원
- 기존 실제 결과: 실제서버 owner검사·실UI학생전환·전달지연주입·동일학생새owner·쿠키제거401 통과. headless 이벤트 주입과3초보조확인의 차이는 원로그대로.
- 코드/검사ID·실행 근거: [test_planning_api.py:72](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tests/server/test_planning_api.py#L72) · [server.txt](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/server.txt) · [GH-LATE-AFTER-STUDENT-SWITCH](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [UI-SAME-STUDENT-NEW-OWNER](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [UI-COOKIE-REMOVAL-401](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json)
- 실행명령/인계: `python tools/audit/gh_browser_runner.py; python tools/audit/wy_browser_runner.py; server session/owner 회귀`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 재겸 소유권·기훈 scope·우영 로컬상태
- 남은 게이트·추가 관찰: 반대조건인 같은범위 입력보존 실패를 INT08 성공으로 덮지 않음. 수정후 양쪽 동시 재검사

## INT09 — 부분

- 입력·조작: 불량/상한PDF·AI실패·전송오류·같은세션focus·안전재시도
- 기대 결과: 오류코드·입력보존·가짜성공없음·원장상태일관
- 기존 실제 결과: 손상PDF 실패·정상재업로드·PATCH송신전 실패/409복구·fake 모델실패 회귀 통과. focus2실패와 원광 정책4실패·예약금간헐실패 남음.
- 코드/검사ID·실행 근거: [GH-UPLOAD-DAMAGED-NO-GENERATION](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [GH-NETWORK-FAILURE-RETRY](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [INTEGRATION-SAME-SESSION-FOCUS-DRAFT](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [contract-probes.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/contract-probes.json)
- 실행명령/인계: `python tools/audit/gh_browser_runner.py (현재exit1); python tools/audit/probe_contracts.py (현재계약4실패)`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 우영 입력보존·원광 어댑터·재겸 종료/원장·기훈 client
- 남은 게이트·추가 관찰: 실네트워크모델 오류/원장·같은범위보존·진행중종료를 수정후 재검사. 실패를skip하지 않음

## INT10 — 부분

- 입력·조작: 키보드·360/1440px·같은세션창복귀·가능실기기
- 기대 결과: 잘림없음·키보드사용·편집/선택유지·클릭대체
- 기존 실제 결과: 360px로드맵 넘침해결·검수/결과키보드통과. 동일세션focus의draft/selection은실패. 물리모바일/화면낭독기 미검증.
- 코드/검사ID·실행 근거: [GH-ROADMAP-360](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [UI-KEYBOARD-WRONG-SECOND-ATTEMPT](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [INTEGRATION-SAME-SESSION-FOCUS-SELECTION](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json)
- 실행명령/인계: `실UI runner + 실제기기환경/조작기록; 데스크톱viewport를 실기기로 기록하지 않음`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 기훈 반응형/runner·우영 컨트롤러
- 남은 게이트·추가 관찰: focus결함수정·수정후전환회귀·실제모바일 환경결과 별도

## INT11 — 부분

- 입력·조작: 3D/미러/손/음성/OCR 최소실험·거부/미지원
- 기대 결과: 실험증거 또는 실제실패/확인불가·클릭대체·해결담당
- 기존 실제 결과: 가상카메라 켜기/끄기·거부모의2D 통과. 물리카메라는자체보고/독립미확인. lab/input placeholder, OCR/근거질문 실제실험 미제출.
- 코드/검사ID·실행 근거: [CAMERA-VIRTUAL-START-STOP](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [CAMERA-MOCK-DENIAL-2D](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/browser-results.json) · [LabPages.tsx:45](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/frontend/src/lab/LabPages.tsx#L45)
- 실행명령/인계: `python tools/audit/wy_browser_runner.py (가상만); 실제 입력/OCR는 각 실험 제출 후 명령 추가`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 우영 장비·기훈 손음성·원광 OCR/질문
- 남은 게이트·추가 관찰: 현재 각자NOW 실험 결과·권한/미지원·cleanup·실장비/모의 구분·후속 담당 기록

## INT12 — 미실행

- 입력·조작: 같은 통합SHA·HTTPS URL에서INT02~10 반복·직접라우트
- 기대 결과: 실모델·영속저장·세션/복원·최종시연
- 기존 실제 결과: 배포URL·실OpenAI완주·같은배포SHA 근거 없음. 로컬HTTP/CI success는 HTTPS증거가 아님.
- 코드/검사ID·실행 근거: [browser-results.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/browser-results.json) · [github-actions-jobs.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/2e04a32234a257dad775831e690d8fda4a7d1739/docs/week-01/jg-gh-recheck-20261218/evidence/github-actions-jobs.json) · [contract-probes.json](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/e8850f41ba65d5e9d13148239fe1262260035f0d/docs/week-01/wooyoung-recheck-20261218/evidence/contract-probes.json)
- 실행명령/인계: `URL/health commitSha 확정 후 팀 runner 실제모델모드와 INT02~10·실기기검사; 현재 실행완료로 표시금지`. 명령은 원래검사환경에서의재현안이며 이번에실행했다는뜻이아니다.
- 다음 담당: 재겸 배포·기훈 E2E·원광 실생성·우영 UI·선한 최종검수
- 남은 게이트·추가 관찰: 유효서버키/원장·어댑터·focus수정·프런트포함HTTPS·교차실행. 외부지출/새계정 승인 별도

## 기훈·재겸에게 인계할 실행 순서

1. 감사브랜치 고정제품과 위명령을 참조하되 본인현재코드/미커밋을보존한다. Git기록의검증코드가main에있다고가정해새서버/화면을만들지않는다.
2. 기훈은 이미통과한학사/업로드/선택/기록·학생격리를팀runner로편입하고 실제exit·로그·SHA를남긴다. 표의모의모델·전달지연주입·실API를구분한다. 선한의인계문서만읽어SH09/GH09완료로쓰지않는다.
3. 우영focus draft/selection 실패2건을회귀에추가하고 같은범위보존/상이범위초기화를함께검사한다. 현재실패를skip해CI를초록색으로만들지않는다.
4. 재겸은예약금의 queued/running 종료경계를결정적으로재현하고 원광어댑터정책4실패와별도관리한다. fake모델의READY/usage를실OpenAI성공으로표기하지않는다.
5. 실어댑터·원장·새유효서버키·프런트포함배포가준비되면 INT04/12를실제로수행하고같은배포SHA에서 INT02~10을다시검사한다. 비용·키·신규호스팅승인은별도이며본문에비밀값을쓰지않는다.
6. 물리카메라/모바일·손/음성·OCR는실제시도/실패·확인불가·해결담당과함께INT11/10에붙인다. 문서정리만으로장비성공을표시하지않는다.

## 재현 실패와 미실행의 구분

- **재현 실패:** INTEGRATION-SAME-SESSION-FOCUS-DRAFT/SELECTION, 같은학생/같은쿠키에명시focus를주자문장원복/선택해제. 우영주담당, 기훈공통client·재겸범위계약협의.
- **과거 간헐 실패:** test_restart_never_reruns_generation 기대retained/released 실제retained/retained. 최신같은제품55개통과는별도관찰이며수정증거아님. 재겸담당.
- **현재 계약 실패:** 실제어댑터서명·store·reasoning·metadata4항목, 모의HTTP로확인. 원광수정·재겸소비확인.
- **미실행/확인불가:** 실OpenAI2문서평가·HTTPS INT12·실모바일·독립물리카메라·손음성/OCR완주. 실패를재현한것처럼쓰지않고해당실행/의존을요구한다.

## 제출·검증 한계

[구조화 근거](evidence-index.json)·[문서검증 도구](verify_evidence.py)·[결과](validation.json). 도구는코드참조·로그·실패ID·트리동일성과누락을검사하며제품runner를중복구현하지않는다. 독립SH-NOW-02는완료조건에맞춰자체검증제출, 원래SH09교차실행·SH10배포는미완료조건유지다. 타인동의·사람승인을작성하지않았으며최종완료판정은교차검수후진행한다.
