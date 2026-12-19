# 팀장 승인 통합 수정 — 회의용 로컬 시연

사용자가 직접 요청한 세 가지 수정은 **구현 및 로컬 통합 검증 완료**다. 팀원 제출의 기존 독립 판정을 소급 변경하지 않고 **김선한이 수행한 통합 보완**으로 기록한다. 실제 OpenAI·HTTPS를 포함한 1주차 전체 완료 판정은 별도다.

| 번호 | 수정 | 실제 결과 |
|---|---|---|
| SH-INT-01 | 실제 OpenAI 어댑터의 snake_case usage를 서버 계약의 camelCase로 한 번 정규화 | 실제 어댑터/engine/SQLite 연결, 1000/1000토큰→기존 단가 $0.00525 정산→다음 요청 허용. 잘못된/누락 usage는 계속 실패·비용 미상 차단 |
| SH-INT-02 | 선지 개수 `OPTION_COUNT`, 형태 `INVALID_OPTIONS`, 중복 `DUPLICATE_OPTIONS`로 통일·중복 코드 방지 | 기존 실패 회귀 통과. 잘못된 정답/쪽/출처·부실 선지는 계속 승인 불가. 개수 부족해도 형태·정답 검증 지속 |
| SH-INT-03 | 승인된 A1 scopeId 서버·DB migration·공통 세션·퀴즈 소비 연결 | 같은 세션 문장/선택 유지, 새 owner/학생 변경·만료 시 초기화, 지연 응답 차단. 기존 DB 세션·자료 보존과 반복 migration 확인 |

## 제출과 기여 구분

- 재겸 `7b16ee9`, 원광 `21f3da8`, 우영 `b715184`(기훈 `d79c005` 포함)의 코드가 기반이다.
- 팀장이 승인한 scopeId 패치의 기존 감사 구현 `d841aa6`을 실제 통합 브랜치에 채택했다. 이제 ‘도입 전 시제품’만인 상태가 아니다.
- 최신 main 검수 문서를 먼저 합쳤고, 겹친 상태/과거 보고서 충돌은 main의 최신 파일을 보존했다.
- 새 사용량/오류 계약 보완과 회귀4개는 김선한의 통합 작업이다. 타 팀원 본인이 수정한 제출로 기록하지 않는다. 기존 원래 과제표는 종전 독립 검수의 기록으로 보존한다.
- 검증한 제품 SHA: **`0e28382716e1c4e98c4cc84bf6d7b62bb6775c16`**. 아래 증거는 이 SHA와 매핑한다. 이후 문서·시연 실행 도구 추가 커밋은 별도다.

## 동일 제품에서 직접 실행한 검사

| 검사 | 결과 | 근거 |
|---|---|---|
| 서버 전체 | **67/67 통과**, 종료0 | [로그](evidence/server.txt). 기존63+연결/경계/migration 신규4 |
| PDF/합성 fixture | **24/24 통과**, 종료0 | [로그](evidence/pdf.txt) |
| 학사/계획 도메인 | **61/61 통과**, 종료0 | [로그](evidence/planning.txt) |
| 프런트 | **100/100 통과**, 타입·빌드·직접경로10개 통과 | [로그](evidence/frontend.txt) |
| 실제 Chrome/HTTP/SQLite/PDF E2E | **23/23 통과**, 종료0 | [JSON](evidence/e2e.json), [로그](evidence/e2e.txt). 시작dirtyFiles0, middleware 시제품 옵션off |
| 회의용 실행 도구 | seed 반복·기동·health·/quests 제공 통과 | [smoke](evidence/meeting-smoke.txt). 별도 프로세스의 fake 모델 진입점. smoke 후 서버 종료 |

환경: Windows, Python3.12.16, Node24.22.3, playwright-core1.66.1, Chrome159.0.8154.112. E2E의 12/17 시계는 합성 fixture용 고정값이고 실제 검수일은12/19 KST다. 실제 OpenAI 호출 **0회**, 실 과금 **검증하지 않음**. $0.00525는 사용량 모의 응답을 실제 원장에 정산한 검사값이다.

검증 명령:

```powershell
python -m unittest discover -s tests/server -t . -v
python -m unittest discover -s tests/week1 -v
python -m unittest discover -s tests/planning -v
npm --prefix frontend run verify
node frontend/e2e/run.mjs --server-root . --python <python.exe> --chrome <chrome.exe> --out tmp/approved-e2e --skip-build
```

서버의4개 새 회귀는 `tests/server/test_approved_integration.py`다. 모의 HTTP가 실제 모듈과 원장에 연결되는 검사이며, 실제 모델을 호출하는 테스트가 아니다.

## 오늘 회의 시연 실행

프로젝트 루트에서, **이 PC의 이미 설치한 가상환경·검증한 빌드**를 쓸 때:

```powershell
.\tmp\integration-venv\Scripts\python.exe tools/start_meeting_demo.py --skip-build
```

접속: **http://127.0.0.1:8000**. 종료는 실행 터미널에서 Ctrl+C. 포트가 사용 중이면 `--port 8001`을 붙인다. 이 실행 도구는 Windows PowerShell 실행정책 변경 없이 사용할 수 있는 Python 파일이다.

새 체크아웃은 Python 서버 개발 의존성과 Node를 준비한 뒤 실행한다:

```powershell
python -m pip install -r requirements-server-dev.txt
npm --prefix frontend ci
python tools/start_meeting_demo.py
```

`--skip-build`는 해당 체크아웃의 프런트 빌드를 확인했을 때만 쓴다. 기본 실행은 빌드를 다시 한다. seed/실행 오류는 성공으로 숨기지 않는다. 별도 점검은 `--skip-build --smoke-check --port 8001`로 하고, 종료0을 확인한다.

시연 순서:

1. 목표 직무가 없는 가상 학생으로 시작한다. 실제 학교 학적·로그인을 사용하지 않는다.
2. 로드맵의 필수과목을 삭제·저장해 경고를 보고, 복구·저장한다. 이번 주 할 일로 이동한다.
3. 학습 자료에서 과목을 고르고 `fixtures/week-01/pdf/structures.pdf`를 업로드한다. 처리 완료 후 본문과쪽을 확인한다.
4. 한 쪽을 골라 문항 생성을 요청하고 검수 화면으로 이동한다. **시험용 모델의 합성 문항**임을 설명한다.
5. 문제·선지·근거를 검수하고 승인한다. 클릭 풀이 후 결과·근거를 확인한다.
6. 새로고침·다른 학생 전환 후 복귀로 저장 결과를 확인한다. 같은 세션 focus 복귀에서는 저장 전 편집/선택이 유지된다.

회의에서 받을 피드백: 진로 계획과 과목별 학습의 연결이 이해되는지, 계획 경고와 다음 행동이 명확한지, 근거 검수·승인 단계가 번거롭지 않은지, 결과가 다음 학습 행동으로 이어지는지.

## 동작 범위와 다음 검증

- 런처는 테스트용 `frontend/e2e/fixture_app.py`의 fake_ok를 명시 사용한다. 실제 키 환경을 자식 프로세스에서 placeholder로 덮어쓰고 provider 어댑터를 호출하지 않는다. 키/쿠키를 출력하지 않는다.
- 합성 데이터는 ignored `.data/meeting-demo`에 지속 저장한다. 정식 `.data` 루트 DB를 초기화하거나 삭제하지 않는다. 원본 강의자료·실 학적을 시연용으로 올리지 않는다.
- 서버는127.0.0.1에만 바인딩한다. 다른 팀원이 원격 링크로 접속하는 HTTPS 배포가 아니다. 화면 공유 회의용이다.
- 가짜 모델 시연과 실제 AI 내용 정확성·정산·두 PDF 생성 평가를 구분한다. 실키/승인 범위에서 실제 호출, HTTPS·지속디스크·CI/운영 교차검수, 실 모바일·장비는 남아 있다.
- migration DB의 scope 열을 모르는 옛 서버로 단독 되돌리지 않는다. 기존 DB 백업 및 서버/DB 버전 함께 복원 방침은 공개계약에 적었다.

[이전 독립 검수](../../../숙제검사-미완료항목/재겸_원광_우영_새제출_재검수_20261219.md)의 서버1실패·브라우저3실패는 **그 SHA의 과거 결과**이며 이 통합 수정으로 로컬에서 해소했다. 개별 팀원 제출 완료와 최종 전체 개발 완료를 자동 승계하지 않는다.
