# 우영 최신 수정본 독립 재검수 증거

검수일2026-12-18. [결과·10개 판정](../../../숙제검사-미완료항목/김우영_수정본_재검수_20261218.md).

- [브라우저24개 결과](evidence/browser-results.json), [브라우저 종료/SHA](evidence/browser-run.json), [실행 로그](evidence/browser.txt)
- [프런트84개·타입·빌드·경로](evidence/frontend.txt), [학사61](evidence/planning.txt), [PDF/fixture18](evidence/pdf-fixtures.txt), [서버54통과/1실패](evidence/server.txt), [회귀 명령·종료코드](evidence/regression.json)
- [원광 어댑터 계약4개 실패·혼합 PDF](evidence/contract-probes.json), [대상 코드/환경/제품 트리 동일 근거](evidence/environment.json)
- [전환 전 화면](evidence/before-student-switch.png), [전환 후 화면](evidence/after-student-switch-stale.png), [360px검수](evidence/review-360.png), [360px결과](evidence/results-360.png), [2D복귀](evidence/mirror-fallback-360.png). 전환 후 파일명의 stale은 과거 검사 파일명이며 이번 결과는 잔상0이다.

검수 도구는 [감사 커밋29c1cd5](https://github.com/sunhan2002-cyber/hsu-track-fit/tree/29c1cd5a9186c7516eb7d2b8b57a35c2966cda71/tools/audit)에 있다. main은 보고서 게시용이며 제품을 포함하지 않는다. 감사 브랜치를 별도 checkout하고 기존 requirements-server-dev.txt·frontend lockfile로 의존성을 준비한다. AUDIT_NODE는 Node 실행 파일, AUDIT_PLAYWRIGHT는 Playwright 패키지 경로로 지정한다. Chrome 설치 경로는 wy_browser.mjs에 있으며 다른 환경에서는 검사 도구만 조정한다.

```powershell
npm --prefix frontend run verify
python tools/audit/wy_regression.py
python tools/audit/probe_contracts.py
python tools/audit/wy_browser_runner.py
```

이번 회귀 종료1은 서버 예약금 검사 실패, probe 종료1은 실제 어댑터4개 실패를 뜻한다. 브라우저 최종 종료0과 혼동하지 않는다. 모델은 fake이고 실제 PDF·SQLite·HTTP는 사용한다. 로컬 임시 DB만 사용한다. 운영·배포에서 wy_fixture 앱을 실행하지 않는다. 키·쿠키·물리 카메라 프레임을 공개하지 않는다.

[첫 검사 중단 원문](evidence/first-run-results.json)·[화면](evidence/first-run-harness-screen.png)을 보존했다. 중단은 검사 선택자 오류와 이벤트 조건 구분 문제이며 최종 실패로 제품에 전가하지 않았다. 도구 수정 전 자동검사 cd9f702와 수정 후 브라우저29c1cd5의 제품 트리는 동일하다. 최종 실행 이후 제품 소스 변경 없음.
