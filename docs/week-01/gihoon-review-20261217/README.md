# 기훈 PR2 수정본 재검수 실행 근거

[과제판정·결함·기훈AI후속지시](../../../숙제검사-미완료항목/신기훈_수정본_재검수_20261217.md)

대상PR2 head `8f2e199dfb1da12e13932eff97f4a822580c99b3`, 실제서버결합제품SHA `99bef93a7e99f0d6b0e62908460303aa1905314f`. 제품코드를고치지않고검수했으며 `audit/gihoon-week1-20261217`에검사도구와원본트리를보존한다. main에는검수문서/근거만게시한다.

| 파일 | 실제 결과 |
|---|---|
| [frontend.txt](evidence/frontend.txt) | Node24.24.0,프런트52개·type/build/routes통과 |
| [planning-api.txt](evidence/planning-api.txt) | Python3.12.16,실제SQLite·세션·로드맵API18개통과 |
| [browser-results.json](evidence/browser-results.json) | Chrome159 headless,14관찰중13통과·360px폼넘침1실패 |
| [browser-run.json](evidence/browser-run.json) | SHA·고정시계·실AI미호출·실행종료코드1 |
| [browser.txt](evidence/browser.txt) | 실제브라우저순차관찰·주입조건명시 |
| [browser-server.txt](evidence/browser-server.txt) | 실제서버GET/PATCH/checks/세션응답코드,비밀제외 |
| [product-sha256.json](evidence/product-sha256.json) | 고정SHA의canonical Git blob 해시 |

프런트의의존성은로컬npm캐시를통해`npm ci --offline --cache ../tmp/audit-npm-cache --no-audit --no-fund`로새로설치했다(92개,종료0). 서버는기존requirements-server-dev고정환경을재사용했다. 실제모델호출은0회이며시계만주입한실제서버/SQLite를사용했다. 네트워크실패와A지연응답,visibilitychange발생은검사기가명시적으로주입했다. 승인/예정포인트는감사용비공개DB에직접준비했으며포인트입력기능을검증한것이아니다.

## 재현

감사브랜치에서Python3.12고정requirements-server-dev/Node24·프런트lockfile/Chrome/Playwright가필요하다.

```powershell
cd frontend
npm ci
npm run verify
cd ..
.\tmp\integration-venv\Scripts\python.exe -m unittest tests.server.test_planning_api -v
$env:AUDIT_NODE = '해당 PC Node24 node.exe 절대경로'
$env:AUDIT_PLAYWRIGHT = '해당 PC playwright 패키지 절대경로'
.\tmp\integration-venv\Scripts\python.exe tools/audit/gh_browser_runner.py
```

현재브라우저스크립트종료코드1은`GH-ROADMAP-360`결함이며실패를성공으로바꾸지않는다. 나머지세션/편집/충돌/실패보존관찰은통과했다. API/프런트자동검사70개통과와브라우저완전통과를혼동하지않는다.

![360px 과목 선택 폼 가로넘침](evidence/roadmap-360.png)

![A지연응답 뒤 B전환 화면](evidence/student-b-after-delay.png)
