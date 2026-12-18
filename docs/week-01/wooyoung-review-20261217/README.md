# 우영 PR4 독립 검수 실행 근거

- [과제10개 판정·재현결함·우영 AI보완지시](../../../숙제검사-미완료항목/김우영_1주차_검수결과_20261217.md)
- PR4 head `86f52c7255e8db7e7a8edcb4e022198dcab20d94`.
- 서버 결합 제품 코드 `c1f56061084e603940ad128f53e26aae49c7bcd3`. 실제제품코드 수정 없이 PR4와 이전감사브랜치f4fef3a를 병합했다.
- 제품/검사도구는 `audit/wooyoung-week1-20261217`에 보존하며 main에는 검수 문서·증거만 게시한다.

## 실제 실행 결과

| 파일 | 내용 |
|---|---|
| [frontend.txt](evidence/frontend.txt) | Node24.24.0, 타입/Vitest19개/build/routes 성공. 이전설치 의존트리 재사용. 이번fresh npm ci통과주장없음 |
| [regression.json](evidence/regression.json) | Python3.12.16의고정환경·SHA·실행명령·종료코드 |
| [planning.txt](evidence/planning.txt) | 선한56개통과 |
| [pdf-fixtures.txt](evidence/pdf-fixtures.txt) | PDF/fixture18개통과,pypdf6.6.0 |
| [server.txt](evidence/server.txt) | 서버55개통과,모델만명시fake |
| [browser-results.json](evidence/browser-results.json) | 실제Chrome headless18개관찰:17통과·학생전환1실패 |
| [browser-run.json](evidence/browser-run.json) | 제품SHA/PR4SHA·브라우저스크립트종료코드1 |
| [browser.txt](evidence/browser.txt) | 브라우저순차실행관찰로그 |
| [browser-server.txt](evidence/browser-server.txt) | 실제HTTP서버응답상태,키/쿠키제외 |
| [product-sha256.json](evidence/product-sha256.json) | 고정제품SHA의canonical Git blob SHA256 |

가상학생·합성PDF만사용했고실모델요청은0회다. 브라우저결과의camera는가상장치,거부는getUserMedia모의이며실OS권한/물리장비검증을대신하지않는다. 360px는실모바일기기가아니다. 생성준비용업로드/생성요청은API로보냈고,검수/승인/클릭/키보드/결과는실브라우저UI로조작했다.

## 재현

감사브랜치에서Python3.12의고정requirements-server-dev와프런트lockfile의의존성,Chrome이필요하다. 아래AUDIT_NODE/AUDIT_PLAYWRIGHT는각PC실제설치경로로지정한다.

```powershell
cd frontend
npm run verify
cd ..
.\tmp\integration-venv\Scripts\python.exe tools/audit/wy_regression.py
$env:AUDIT_NODE = '해당 PC Node24 node.exe 절대경로'
$env:AUDIT_PLAYWRIGHT = '해당 PC playwright 패키지 절대경로'
.\tmp\integration-venv\Scripts\python.exe tools/audit/wy_browser_runner.py
```

runner는tmp/에별도SQLite/업로드폴더를만들고임의의localhost포트에서감사용6초지연fake모델앱을실행한후종료한다. 쿠키는브라우저컨텍스트메모리에만두고공개로그에저장하지않는다. 현재종료코드1은실제학생전환결함이며검사기대값을바꿔통과시키면안된다.

## 스크린샷

![검수 화면 360px](evidence/review-360.png)

![결과 화면 360px](evidence/results-360.png)

![B전환후에도남은A결과 — 서버B기록0건](evidence/after-student-switch-stale.png)

![카메라 거부 모의 뒤2D대체360px](evidence/mirror-fallback-360.png)
