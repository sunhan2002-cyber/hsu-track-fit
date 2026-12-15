# ADR-001 Python 연결·OpenAI·PDF 개발 정책

상태: **확정(개발 정책)**. 2026-12-15 사용자가 팀장 결정 권한으로 요청한 사항을 확정했다. 실제 서버 구현·API 키 등록·모델 접근·과금 설정 완료를 의미하지 않는다. 기준 main=a3fa868, 검토 PR [#1](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/1), head=202277a4374e2658747fd4d1c6d6252059ea8332. PR은 draft 유지, 자동 병합하지 않는다.

## 1. Python 모듈 연결

**Python 3.12 + FastAPI를 주 API 서버로 사용하고, 기존 `trackfit_pdf`를 Python 함수로 직접 import한다.** 별도 PDF 마이크로서비스·Node↔Python shell 호출·Celery/Redis 도입은 첫 주에 하지 않는다. 프런트는 HTTP만 호출하고 Python·OpenAI를 직접 호출하지 않는다. 이 결정으로 서버 Python 경계는 확정하되 프런트 도구·호스팅 업체·DB 제품까지 확정했다고 해석하지 않는다.

재겸 서버가 `extract_pdf`, `generate_drafts`, `validate_question`을 사용한다. 추출·검증 엔진은 원광이 소유하며 재겸은 중복 파서를 만들지 않는다. 서버가 세션 소유자·문서/과목 ID를 확정해 전달한다. `ownerId`는 **세션 소유자 ID**, `studentId`는 가상 학적 프로필 ID로 구분한다. PR의 ownerId를 studentId로 이름만 바꾸지 않는다. 같은 프로필을 고른 다른 세션의 자료를 공유하지 않는다.

### 실행 흐름

1. `POST /api/documents` multipart(file, courseId). 서버가 소유권·실제 바이트 상한 검사 후 파일과 DB 문서/작업 레코드를 저장한다. `202 {documentId, jobId, status:"queued"}` 반환.
2. 단일 개발 인스턴스의 제한된 worker가 DB 작업을 가져온다. 별도 **spawn 자식 프로세스**에서 `extract_pdf`를 호출하고 30초 제한 시 실제 프로세스를 종료·join한다. `Future.result(timeout)` 또는 이벤트 루프 timeout만으로 파서가 종료됐다고 취급하지 않는다. 프로세스별 IPC를 정리한다.
3. 성공 시 페이지·원문·해시를 저장하고 document=ready. 실패 시 failed + 안전한 errorCode. 요청 핸들러에서 파서를 동기 실행해 웹 API 전체를 막지 않는다.
4. `POST /api/documents/{id}/quests`: ready 문서만 허용. 생성 job 레코드와 예산 예약 후202 반환. worker가 create_model_call→generate_drafts를 호출한다. PDF 원본은 외부 업로드하지 않고 선택한 페이지의 추출 텍스트를 전송한다.
5. 문항은 검증 후 draft로 DB 저장. 서버가 questId/objectiveId/version=1 부여, 검수·승인·풀이용 DTO·채점·시도저장 별도 처리.
6. `GET /api/jobs/{jobId}`를 2초 간격으로 조회. queued/running/succeeded/failed 상태와 stage/extract 또는 generate, 안전한 errorCode 반환. 소유자 검사 필수. document 상태와 job 상태를 혼동하지 않는다.

개발 배포는 단일 API 인스턴스/worker 큐로 시작한다. job·예산 원장은 DB에 영속 저장하며 메모리 BackgroundTasks만으로 처리완료/복구를 보장하지 않는다. 서버 재시작 때 실행 중이던 작업은 `INTERRUPTED`로 실패 처리하고 사용자가 재시도한다. OpenAI 작업을 재시작 후 자동 재실행하지 않는다. 이 정책은 작업큐 구현이 이미 있다는 뜻이 아니다.

## 2. OpenAI 모델·호출

모델: **`gpt-5.4-mini-2026-03-17`** 고정 스냅샷. Responses API, Structured Outputs, `reasoning.effort="none"`, `store=false`, tools 없음. 실제 계정 접근 실패 시 실패를 보고하고 모델을 몰래 대체하지 않는다. 모델 변경은 별도 결정한다. 초기 평가는 한국어 문항·근거 품질과 지연을 함께 측정하며 더 비싼 모델로 자동 승격하지 않는다.

- 한 작업에 3문항, 문항마다 선지3개·정답1개·해설·근거페이지/인용. PR의2개선지 허용은 앱 경계에서3개로 제한하고 테스트를 추가한다.
- 한 요청 전체 입력 상한20,000토큰(지시·JSON schema·본문 포함). 원광이 직렬화 입력 토큰을 계산하고 여유분을 포함해 차단한다. 업로드30쪽을 무조건 한 번에 보내지 않는다.
- 처음에는 사용자 선택 단원/최대5쪽으로 생성. 입력 초과 시 범위를 줄이도록 안내하고 출처 페이지를 유지한다. 조용한 잘라내기·자동 다중호출 금지.
- 출력 최대4,096토큰. 60초 요청 제한, 자동 재시도0회. 429/timeout/불완전응답도 사용자에게 구분해 알린다. 사용자 재시도는 새 유료 시도이며 예산 재검사.
- 같은 owner/documentHash/선택페이지/모델/프롬프트버전의 진행 작업은 중복 생성하지 않는다. 새 문제 요청은 명시 조작으로 구분한다.

### 비용 정책(팀 전체, USD)

| 항목 | 상한 |
|---|---|
| 첫 주 실제 API 사용 | $3.00 |
| 전체3주 누적 | $10.00 |
| 일일(KST 00시 기준) | $1.00 |
| 일일 외부요청 수 | 팀50회 / 소유세션10회 |
| 동시 OpenAI 요청 | 팀 전체1개 |
| 요청 전 예약금 | $0.04 |

이는 지출의 **상한 정책**이며 선결제·충전·자동결제/새 상품 구입 허가가 아니다. 프로젝트의 기존 정상 API 자격과 이용 가능한 잔액이 있어야 실호출한다. 여기서 유료 호출은 수행하지 않았다.

재겸은 DB transaction으로 일/주/전체예산을 동시에 예약·검사하고, 원광은 응답의 usage·requestId·model을 반환한다. 완료 시 실제 비용으로 정산하고, timeout/응답유실은 제공자에서 처리됐을 수 있으므로 예약금을 유지한다. 원장 없거나 비용 미상·사용량 상한 위반이면 새 호출 차단. UI 버튼 제한·메모리 카운터·OpenAI 대시보드 경고만을 지출 차단으로 삼지 않는다. 첫 주 한도3달러와 전체10달러는 같은 사용량에 중첩 적용한다.

공식 Standard 텍스트 단가 확인: 입력100만토큰당$0.75, 출력$4.50.20,000입력+4,096출력 가정 최대예상$0.033432 → 요청예약$0.04. 캐시할인 가정없음, 도구/이미지/OCR별도 API 사용없음. 입력계수오차·미확인사용량은 보수적으로 처리하며 이 앱 제한이 제공자 청구의 절대적 보증은 아니다. 모델/가격 변경이나 외부 키 사용은 별도 통제한다.

## 3. PDF 업로드 정책

| 항목 | 확정값 |
|---|---|
| 한 파일 실제 바이트 | **10MiB = 10,485,760 bytes 이하** |
| 페이지 | **1~30쪽**, 빈페이지 포함 |
| 요청당 파일 | 1개 |
| 세션별 진행 중 업로드·추출 | 1개 |
| 세션별 보관 | 10개 / 총100MiB 이하 |
| 추출 hard timeout | 30초 |
| worker 실행 전체 | 120초(추출+생성 단계합산시에도 적용) |
| queue 최대 대기 | 30초 후 QUEUE_TIMEOUT |
| 첫 주 정상 지원 | 텍스트 PDF |
| 스캔/암호화/빈본문 | OCR_REQUIRED / ENCRYPTED_PDF / EMPTY_TEXT 실패 안내 |

10MiB는 file part 한도다. 프록시 multipart 요청 전체는11MiB로 제한하고 파일을스트리밍읽는중실제바이트를세어10MiB+1에서중단한다. MIME/확장자/Content-Length만믿지않는다. 파싱 후31쪽을 발견하면거부. 스캔/OCR 전체기능은둘째주연결 대상으로유지하고금주위험실험은가능하되별도승인없이외부OCR유료API추가금지.

경계검사:10MiB-1/정확히10MiB 허용,10MiB+1 거부;30쪽 허용/31쪽 거부. 크기검사 통과가 정상PDF/내용유효 판정을 대신하지 않는다. 파일은 임의 UUID 경로로 저장하고 원래 이름은표시메타데이터만,타인원문접근금지. 실패임시파일정리·보관쿼터예약복원·개인삭제를구현한다.

## 4. 담당별 다음 구현

- **재겸:** Python/FastAPI 골격·DB jobs/예산원장·spawn worker·HTTP·소유권·파일/세션쿼터·에러매핑·진행조회·영속성·배포. 원광패키지직접import.
- **원광:** 현재패키지유지, 정확히3선지/3문항·입력토큰/페이지범위·모델/reasoning/store설정·출력상한·실패구분. create_model_call 결과에 텍스트뿐아니라 usage/requestId/model 반환하도록 재겸과 DTO합의. 요청전원장예약훅·응답후정산훅을 통과하지않는실호출금지.
- **기훈:** API세션·job polling/취소·errorCode/한도설정화면전달. 브라우저에 키/직접OpenAI 없음.
- **우영:** 선택페이지·문항검수·3선지풀이·실패/예산초과/대기표시. 실패문항의fixture 대체를실제생성처럼표시금지.
- **선한:** 위정책을공통기준으로관리, 실제두PDF생성·정답논리·한도·원장·재시작을검수.

PR1은로컬6개테스트통과를직접확인했다(Python3.12.16/pypdf6.21.4). PR고정요구pypdf6.6.0과버전이다르므로해당고정환경재현은팀검사필요. 실제OpenAI·HTTP·원장·서버hard timeout·DB·배포는미검증. 단순히정책이확정됐다고WG01/04/05/06을완료로바꾸지않는다.

## 5. 비교·선택 근거와 출처

- 직접import 단일Python API를채택: 이미Python패키지가있고서버스택코드는없으므로3주안에언어간경계를줄일수있다. 별도마이크로서비스는배포·인증·계약추가비용으로보류.
- gpt-5.4-mini를채택: 공식페이지상현재종료표시없음·Responses/구조화출력지원·낮은요청예상비용. gpt-5-mini는공식페이지Shut down표시이므로선정안함. 실제품질은향후평가로확인.
- PDF10MiB/30쪽을채택:현재fixture/PR테스트와일치하며자원/대기상한을만들기쉽다. 토큰상한은파일크기와별개로두어비용통제.

공식출처 확인일2026-12-15:

- [선정모델·스냅샷·가격·기능](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
- [구조화출력·거절/불완전응답 처리](https://developers.openai.com/api/docs/guides/structured-outputs)
- [FastAPI background task 문서](https://fastapi.tiangolo.com/tutorial/background-tasks/)
- [Python3.12 프로세스·spawn](https://docs.python.org/3.12/library/multiprocessing.html)

자원한도·스택·예산은위자료가강제하는값이아니라본프로젝트의설계결정이다.
