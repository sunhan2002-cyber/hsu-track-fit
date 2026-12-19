# 2026-12-19 세 팀원 새 제출 독립 검수 근거

[검수 결과·30개 판정·9개 독립 판정·AI 지시](../../../숙제검사-미완료항목/재겸_원광_우영_새제출_재검수_20261219.md), [기계 판정표](task-statuses.json). 이 폴더의 실행 자료는 감사 브랜치 제품을 시험한 기록이다. main에는 검수 문서·증거·상태만 반영하고 제품 코드는 병합하지 않는다.

## 정확한 시험 대상

- 기본 제출 조합: `d1eb807548fd52ca2e4408efd8fd3dd782bc72f7`, `audit/three-submissions-20261219`의 제품. 각 담당 디렉터리와 제출 SHA 일치. 서버62/63·E2E20/23.
- 승인 전 제안 패치 시험: `d841aa65b2ed91d53cb1661422a41ed5c4a8ea5c`, `audit/three-scope-proposal-20261219`. 실제 서버 scopeId 열·세션응답·migration 제안만 추가. E2E23/23·세션/재시작14개. 최종 승인 아님.
- 두 E2E 모두 `prototypeScopeMarker=false`, 시작 시 `dirtyFiles=0`, fake 모델 명시, 실제 OpenAI 호출0. [기본 결과](evidence/default-e2e.json), [제안 결과](evidence/proposal-e2e.json).
- Windows, Python3.12.16, Node24.22.3, playwright-core1.66.1, Chrome159.0.8154.112. 테스트용 시계 12/17은 고정 fixture이며 검수 실행일은 **12/19 KST**다.
- 기본 전체 서버 회귀 중 재시작6개 통과와 제안 환경 동일6개 통과를 확인했다. 서버 전체의 다른1건 실패를 숨기지 않는다.
- 로컬 Docker는 없음. 공개 CI run50365161581의 `7361221` python/frontend/container/gate 성공을 직접 API 조회했지만 최신 기본 조합의 CI 실행으로 합산하지 않는다.

## 재현 명령

아래는 해당 제품 체크아웃 루트에서 실행한다. 의존성/기존 실제 키를 사용하지 않도록 테스트 진입점·가짜 factory를 확인한다. 서버 전체 명령은 현재 검수 제품에서 종료1이 정상 관찰값이며 제품 성공 판정이 아니다. 감사 문서가 반영된 main은 제품 브랜치가 아니다.

```powershell
python -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run verify
python -m unittest discover -s tests/week1 -v
python -m unittest discover -s tests/planning -v
python -m unittest discover -s tests/server -t . -v
node frontend/e2e/run.mjs --server-root . --python <python.exe> --chrome <chrome.exe> --out tmp/recheck-e2e --skip-build
```

본 검수의 Python은 `tmp/integration-venv/Scripts/python.exe`였다. 기본/제안 각각 새 DB를 사용한다. `--prototype-scope-marker`를 켜지 않는다. 별도 제안 체크아웃에서는 세션·재시작 표적 검사를 추가한다.

```powershell
python -m unittest tests.server.test_planning_api.SessionTests tests.server.test_restart -v
```

어댑터→원장 연결은 재겸 제출의 `docs/week-01/submissions/jaegyeom/v2/independent-now/evidence/adapter_ledger_probe.py`를 `PYTHONPATH=.`에서 실행했다. urlopen만 모의하며 실제 네트워크는 없다. 실제 원장 review·다음 요청 차단을 [로그](evidence/adapter-ledger.txt)에 보존했다.

## 추가 실험 재현

[reproduce](evidence/reproduce/)의 네 파일을 제품 체크아웃의 **ignored `tmp/`**에 같은 이름으로 복사한다. 이 위치를 기준으로 한 상대 import이며 제품 서버 변경이 아니다. Chrome 경로·Python 경로는 로컬 환경에 맞춘다.

```powershell
$env:PYTHONPATH='.'
python tmp/three_source_probe.py
node tmp/three_failure_run.mjs
python -m pip install --target tmp/three-ocr-deps -r requirements-ocr-probe.txt
$env:PYTHONPATH=(Resolve-Path tmp/three-ocr-deps).Path
python tools/wongwang_ocr_probe.py
```

`three_failure_run.mjs`는 합성 seed·임시 DB·실제 서버와 시스템 Chrome을 띄워 모의 rate-limit 모델을 사용한다. 첫 작업 GET만 abort하고 실제 실패 응답은 서버에서 받는다. 종료를 확인한 뒤 이름/부모 경로를 검사한 실험용 임시 폴더만 정리한다. 세션 쿠키를 출력하지 않는다. [최종 UI 결과](evidence/failure-ui.json), [실제 서버 HTTP 로그](evidence/failure-server.txt). 초기 보조 하네스는 seed 누락으로 준비 단계에서 실패했으며 수정 후 새 DB로 재실행했다. 초기 준비 실패를 제품 결함으로 세지 않는다.

OCR은 optional 의존성을 ignored tmp에만 설치했다. 스캔1쪽의 원래 embedded text는0, 배율2/3 출력은 한국어와 LIFO 핵심을 읽지 못했다. OCR 실행 종료0과 근거 품질 성공은 별개다. 제품 생성 입력으로 승격하지 않았다. 검색은 실제 추출문에 대한 정확 문구 검색이며 자연어 답변 생성이 아니다.

## 증거 보존과 범위

모든 자료는 합성 학생/PDF·fake 모델이다. 로컬 사용자 경로는 표시어로 치환했다. 비밀키·인증 쿠키·실제 학적·물리 카메라 프레임은 포함하지 않는다. 이미지3장은 기본 실패 당시 화면, 1장은 추가 오류 복구 화면이다. 물리 카메라/실 모바일·OS권한·실 AI·HTTPS는 이번 독립 실행 미확인이다.

[manifest.json](manifest.json)은 증거 파일의 SHA-256을 보존한다. `verify_review.py`는 로그·판정 수·추적표/개인과제 일치와 선한/기훈 행 보존을 검사한다. 이것은 새 제품 기능 테스트가 아니다.

```powershell
python docs/week-01/three-recheck-20261219/verify_review.py
```
