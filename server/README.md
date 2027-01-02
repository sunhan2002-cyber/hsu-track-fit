# 트랙 fit API 서버

담당: 김재겸(`W1R2-JG-01~10`, `W2-JG-01~04`) · Python 3.12 / FastAPI(ADR-001 확정) · SQLite(**제안, 팀장 승인 전**)

PDF 추출·문항 생성·근거 검증은 `trackfit_pdf`(원광), 학사 점검·today 계산은 `domain.planning`(선한)을 호출한다. 여기서 다시 구현하지 않는다.

## 처음 실행

저장소 루트에서 실행한다. Python 3.12가 필요하다.

```bash
python3.12 -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .venv\Scripts\Activate.ps1
python -m pip install -r requirements-server.txt
python -m server.seed            # DB 생성 + 합성 자료 적재. 여러 번 실행해도 같다
python -m uvicorn server.app:app --port 8000
```

- 상태: http://localhost:8000/api/health · API 화면: http://localhost:8000/api/docs
- 설정을 바꾸려면 `server/.env.example`을 루트의 `.env`로 복사하고 `--env-file .env`를 붙인다.
- 자료는 `.data/`에 저장된다. 처음 상태로 돌리려면 서버를 끄고 `.data/`를 지운 뒤 seed를 다시 실행한다.

## 저장·재시작 확인

서버를 띄운 채 다른 터미널에서 실행하고, 서버를 껐다 켠 뒤 **같은 명령을 한 번 더** 실행한다.

```bash
python tools/server/smoke.py http://localhost:8000
```

## 검사

```bash
python -m pip install -r requirements-server-dev.txt
python -m unittest discover -s tests/server -t .
```

실제 SQLite·PDF 엔진·worker·별도 프로세스를 쓴다. OpenAI 어댑터만 가짜다(`tests/server/fakes.py`).

## 프런트 연결

- **개발:** Vite(5173)에서 API(8000)를 직접 부르려면 `TRACKFIT_CORS_ORIGINS=http://localhost:5173`을 설정하고 `fetch(..., { credentials: "include" })`를 쓴다. 주소는 둘 다 `localhost`로 맞춘다(`127.0.0.1`과 섞으면 쿠키가 안 간다).
- **배포(제안):** `TRACKFIT_FRONTEND_DIST`에 빌드 결과 폴더를 지정하면 이 서버가 화면도 내보낸다. 주소가 하나라 CORS가 필요 없고 `/roadmap` 같은 경로를 새로고침해도 열린다.
- 요청·응답·오류 코드: [docs/contracts/week1-v1](../docs/contracts/week1-v1/README.md), 2주차 추가분은 [week2-v1](../docs/contracts/week2-v1/README.md)

## 과목 목록 넣기

합성 목록은 `server.seed`가 넣는다. 실제 목록은 저장소에 올리지 않는다. 운영자로 정한 계정은 화면의 '자료 올리기'에서 엑셀이나 CSV로 넣는다([materials.md](../docs/decisions/materials.md)). JSON 파일이면 배포 환경의 `/data`에 둔 뒤 그 안에서 한 번 실행한다. 형식과 충돌 처리는 [week2-v1](../docs/contracts/week2-v1/README.md#과목-목록-파일)에 있다.

```bash
python -m server.catalog /data/import/<파일>.json
```

문제가 있으면 exit 1과 줄 번호가 나오고 아무것도 바뀌지 않는다. 넣은 뒤 `/api/health`의 `catalogs`에서 버전을 확인하고 파일은 지운다. 넣은 내용은 `GET /api/offerings`로 이용자에게 보이므로, **수업목표 문장을 공개해도 되는지 먼저 확인한다.**

## 배포할 때 지킬 것

- 인스턴스는 **1개**, `/data`에는 재배포해도 남는 디스크. 작업 큐와 업로드 잠금이 단일 인스턴스를 전제로 한다. 이미지는 일반 사용자로 실행되므로 디스크에 쓰기 권한이 있어야 한다.
- HTTPS에서 `TRACKFIT_COOKIE_SECURE=true`(Dockerfile 기본값).
- 비교과 공고: `TRACKFIT_PROGRAM_REFRESH=true`(Dockerfile 기본값)면 학교의 공개 비교과 목록을 하루에 한 번 읽는다. 로그인하지 않고 학생 정보를 보내지 않는다. 개발과 검사에서는 꺼져 있다.
- 이미지: `docker build .`는 화면까지 포함한다(저장소에 `frontend/`가 있어야 한다). 화면을 따로 배포하면 `docker build --target server .`. 실행한 뒤 `python tools/server/check_web.py <주소> <커밋 SHA>`로 화면과 커밋을 확인한다.
- 종료·재시작: 종료 신호 뒤에는 새 작업을 집지 않는다. 실행 중이던 작업은 `INTERRUPTED`가 된다. 생성은 자동으로 다시 실행하지 않고, 모델 요청이 나갔을 수 있으면 예약금을 유지하고 나가지 않은 것이 확실하면 돌려준다.
- 백업: 서버를 끄고 `TRACKFIT_DATA_DIR` 폴더 전체를 복사한다. 복원은 그 폴더를 되돌리고 다시 켠다.

## AI 비용 원장

- 생성 요청마다 $0.04를 먼저 예약하고, 응답의 실제 사용량으로 정산한다. 시간초과처럼 결과를 모르면 예약금을 유지한다.
- 사용량을 알 수 없거나 정책과 다른 모델이 응답하면 `review` 상태가 되고 **모든 새 생성이 멈춘다**(`AI_LEDGER_REVIEW_REQUIRED`). OpenAI 사용 내역과 대조한 뒤 실제 금액(nano-USD, $1 = 1,000,000,000)으로 직접 바꿔야 풀린다.

```bash
sqlite3 .data/trackfit.sqlite3 "SELECT * FROM ai_ledger WHERE status = 'review'"
```

```bash
sqlite3 .data/trackfit.sqlite3 "UPDATE ai_ledger SET status = 'settled', charged_nano = <확인한 금액> WHERE job_id = '<job_id>'"
```
