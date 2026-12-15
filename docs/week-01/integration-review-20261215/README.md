# 1주차 통합검사 실행 근거

검사 대상 제품 코드 SHA: `ae5f2960fa837394f80c4dc5d7e0b4a182ec6564`.

- [검수 결과·30개 과제 판정·공통 기준](<../../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>)
- [원광 AI 지시](../../../숙제검사-미완료항목/원광_AI_수정지시.md), [기훈 AI 지시](../../../숙제검사-미완료항목/기훈_AI_수정지시.md), [재겸 AI 지시](../../../숙제검사-미완료항목/재겸_AI_수정지시.md)

## 실제 실행

감사 브랜치 `audit/week1-integration-20261215`에는 원래 제품 코드와 다음 검사 도구가 있다. 문서만 게시된 main에서 서버/프런트가 존재한다고 가정하지 않는다.

```powershell
# Python3.12 격리 환경, 고정 버전 설치
python -m venv tmp/integration-venv
.\tmp\integration-venv\Scripts\python.exe -m pip install -r requirements-server-dev.txt
cd frontend
npm ci
cd ..
.\tmp\integration-venv\Scripts\python.exe tools/audit/run_week1.py
.\tmp\integration-venv\Scripts\python.exe tools/audit/live_http.py
.\tmp\integration-venv\Scripts\python.exe tools/audit/probe_contracts.py
```

`.nvmrc`는 Node24이며 Node24.24.0 재실행 로그도 별도 보존했다. run_week1의 최초 기록은 Node22.23.2다. 실제 Python 의존 버전은 [freeze](evidence/python-packages.txt) 참조. 설치 성공은 실행 로그·테스트 통과와 구분한다.

## 결과 파일

| 파일 | 내용 |
|---|---|
| [checks.json](evidence/checks.json) | SHA/환경/명령/종료코드, 원래 자동검사 모두0 |
| [planning.txt](evidence/planning.txt) | 선한56개 |
| [pdf-and-fixtures.txt](evidence/pdf-and-fixtures.txt) | 원광6개+fixture12개 |
| [server.txt](evidence/server.txt) | 재겸55개, fake 모델 명시 |
| [frontend.txt](evidence/frontend.txt) | 프런트14개/type/build/routes, Node22 |
| [frontend-node24.txt](evidence/frontend-node24.txt) | 프런트14개/type/build/routes, Node24.24.0 |
| [http-results.json](evidence/http-results.json) | 실제 HTTP/SQLite/PDF/재시작, 실제 어댑터 key없음과 명시 fake 모델 경로 분리 |
| [contract-probes.json](evidence/contract-probes.json) | 실제 어댑터 계약4개 실패, mocked 오류 분류·혼합PDF·placeholder 관찰 |
| [github-ci.json](evidence/github-ci.json) | PR3 CI 성공·프런트 검사 skipped, 이번 통합 SHA의 CI가 아님 |

probe_contracts는 차단 조건이 남았으므로 **종료코드1이 현재 실제 결과**다. 통과로 바꾸려고 기대값을 false로 수정하지 않는다. 수정 담당은 실제 동작을 고친 뒤 실패 조건을 재검사한다.

실제 OpenAI 네트워크 호출·브라우저 전체 E2E·HTTPS 배포·실장비 검사는 하지 않았다. HTTP 테스트 cookie는 메모리에만, DB/파일은 Git에서 제외된 tmp/ 아래에 두었다. 공개 로그에는 cookie/실제키/실제학생자료를 넣지 않는다. 제품 코드가 그대로인지 [product-sha256.json](evidence/product-sha256.json)으로 확인한다.
