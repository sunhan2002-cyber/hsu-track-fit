# 재겸·기훈 최신 제출 독립 재검수 증거

검수일2026-12-18. [전체 결과·20개 판정·AI 지시](../../../숙제검사-미완료항목/재겸_기훈_최신제출_재검수_20261218.md).

- [브라우저21개 중19통과/2실패](evidence/browser-results.json), [실행 종료·SHA](evidence/browser-run.json), [로그](evidence/browser.txt)
- [프런트84·빌드/경로](evidence/frontend.txt), [학사61](evidence/planning.txt), [PDF/fixture18](evidence/pdf-fixtures.txt), [서버55](evidence/server.txt), [회귀명령](evidence/regression.json)
- [실제 제출 smoke 첫 실행](evidence/smoke-first.txt), [실제 uvicorn 재시작 후 복원](evidence/smoke-after-restart.txt), [서버로그](evidence/browser-server.txt)
- [실제 GitHub Actions 조회](evidence/github-actions.json), [실제 단계별 success/skipped](evidence/github-actions-jobs.json)
- [검수 제품·대상 제출 일치/동일 제품 트리](evidence/environment.json), [360px로드맵](evidence/roadmap-360.png), [창복귀 편집 유실](evidence/same-session-focus-draft.png), [선택 유실](evidence/same-session-focus-selection.png)

검수 도구는 [2490f3b의 tools/audit](https://github.com/sunhan2002-cyber/hsu-track-fit/tree/2490f3b1face8cbd7ebe437e8add1a8ee298dbb2/tools/audit)에 있다. 감사 브랜치 checkout·requirements-server-dev 설치·프런트 의존 준비 후 실행한다. 기존 bundled Node24·Playwright1.62.1·Chrome을 사용했으며 환경이 다르면 도구의 실행 파일 경로만 조정한다.

```powershell
npm --prefix frontend run verify
# AUDIT_NODE=Node 실행 파일, AUDIT_PLAYWRIGHT=Playwright 패키지 경로
python tools/audit/gh_browser_runner.py
python -c "from pathlib import Path; import tools.audit.wy_regression as r; r.OUT=Path('docs/week-01/jg-gh-recheck-20261218/evidence').resolve(); raise SystemExit(r.main())"
```

gh_fixture는 고정 시계2026-12-17 09:00 KST·fake 모델·임시 DB로 실제 서버를 띄운다. 실제 실행일12/18과 구분한다. 모델 유료 호출0. smoke-state에는 쿠키가 있으므로 Git 제외 tmp의 격리 DB 폴더에만 보관하고 게시하지 않았다. 브라우저의 restart.request는 로컬 파일 IPC로 감독 runner가 실제 uvicorn을 재시작하도록 요청하며 테스트용 HTTP 엔드포인트를 추가하지 않는다.

이번 전체 브라우저 종료1은 확인된 입력 유실2건 때문이다. 자동검사218개 통과로 이를 무시하지 않는다. [첫 도구 중단 원문](evidence/first-run-results.json)·[화면](evidence/first-run-harness-screen.png)은 실패 PDF용 버튼을 잘못 찾은 도구 오류이며 최종 제품 결함 수에 더하지 않았다.

원격 CI container success는 확인했지만 로컬 Docker 실행·HTTPS 배포를 수행한 것은 아니다. 앞선 우영 감사의 같은 제품에서 발생한 서버 예약금 테스트 간헐 실패는 별도 미해결 위험으로 유지한다. 이 기록은 새 유료 호출·학교 규정 완전검증·물리장비 성공 근거가 아니다.
