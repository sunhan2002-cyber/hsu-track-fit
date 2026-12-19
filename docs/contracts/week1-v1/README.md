# HTTP 계약 week1-v1 — 구현 제출, 기훈·우영·원광 확인 대기

서버 코드에서 만든 [openapi.json](openapi.json)이 필드의 기준이다. 코드와 다르면 자동 검사가 실패한다(`python -m server.contract`로 갱신). 실행 중인 서버의 `/api/docs`에서 직접 호출해 볼 수 있다.

## 초안(CONTRACT v0.1)에서 정하거나 달라진 것

| 항목 | 내용 |
|---|---|
| 세션 | `HttpOnly` 쿠키 하나가 소유자 하나다. 30일 유지(제안). `ownerId`는 응답에 없다. |
| 세션 복원 | 앱 시작 시 `GET /api/demo/sessions/current`. 401이면 `GET /api/demo/students`로 고르고 `POST /api/demo/sessions`. **POST는 항상 새 소유자**를 만들어 이전 자료를 볼 수 없게 된다. |
| 세션 범위 표식 | 세 세션 응답의 `scopeId`. 새 세션이면 바뀌고, 학생 전환·재시작에는 그대로다. `scopeId`와 `studentId`가 **둘 다** 같을 때만 같은 범위다. 비밀이 아니며 서버는 이 값으로 권한을 주지 않는다. |
| 학생 전환 | `PUT /api/demo/sessions/current`. 자료는 학생별로 나뉘고, 돌아오면 그대로 있다. 이전 학생 자료에 대한 늦은 요청은 404다. |
| 첫 로드맵 | 학생을 처음 고르면 합성 로드맵이 새 ID로 복사된다. `GET /api/roadmaps`로 찾는다. `sourceRoadmapId`가 원본 ID다. |
| 로드맵 수정 | `PATCH`에 **전체 items**와 `expectedVersion`을 보낸다. 새 항목(삭제했다 되살린 항목 포함)은 `itemId` 없이 보낸다. `recognitionStatus`는 보낼 수 없다. |
| 점검·today | `POST /api/roadmaps/{id}/checks`, `GET /api/today?roadmapId=`. 결과 안쪽은 [선한 도메인 계약](../planning-domain-v1.md) 그대로다. |
| PDF 업로드 | 202 `{documentId, jobId, status:"queued"}` → `GET /api/jobs/{jobId}`를 2초 간격으로 조회 → `GET /api/documents/{id}`. |
| 문서 상태 | `uploaded → extracting → ready / failed`. 작업 상태(`queued/running/succeeded/failed`)와 다르다. `canRetry`가 참일 때만 `POST .../retry`. |
| 문서 삭제 | 그 자료로 만든 **문항과 시도 기록까지** 지운다. 화면에서 미리 알려야 한다. |
| 문항 수정 | 항상 새 version의 draft가 된다. 승인된 문항을 고치면 다시 승인할 때까지 풀이 목록에서 빠진다. 잘못된 내용도 저장은 되며 `validationErrors`에 이유가 나오고, 승인은 422로 거부된다. |
| 풀이 목록 | 정답·해설·인용문이 없다. 근거는 쪽 번호만 준다. |
| 답안 제출 | 누를 때마다 새 `clientRequestId`, 재전송은 같은 값. 처음은 201, 재전송은 200과 같은 시도. |

## 오류

모든 오류는 `{code, message, requestId, details}`다. 화면 분기는 `code`로 한다. 남의 자료는 존재 여부를 숨기려고 403이 아니라 404다.

| HTTP | code |
|---|---|
| 400 | `INVALID_INPUT` `UNKNOWN_STUDENT` `UNKNOWN_COURSE` `UNKNOWN_ITEM` `UNKNOWN_OPTION` `DUPLICATE_ID` `INVALID_PAGES` `EMPTY_FILE` `INVALID_FILENAME` |
| 401 | `SESSION_REQUIRED` |
| 404 | `ROADMAP_NOT_FOUND` `DOCUMENT_NOT_FOUND` `JOB_NOT_FOUND` `QUEST_NOT_FOUND` `ATTEMPT_NOT_FOUND` |
| 409 | `VERSION_CONFLICT` `DOCUMENT_NOT_READY` `DOCUMENT_BUSY` `RETRY_NOT_ALLOWED` `QUEST_NOT_APPROVED` `REQUEST_ID_REUSED` |
| 413 / 415 | `FILE_TOO_LARGE` `REQUEST_TOO_LARGE` / `NOT_PDF` |
| 422 | `QUEST_INVALID` (`details.errors`) |
| 429 | `UPLOAD_IN_PROGRESS` `EXTRACTION_IN_PROGRESS` `STORAGE_QUOTA_EXCEEDED` `AI_DAILY_LIMIT` `AI_BUDGET_EXCEEDED` |
| 503 | `AI_NOT_CONFIGURED` `AI_ADAPTER_NOT_READY` `AI_LEDGER_REVIEW_REQUIRED` `DATABASE_UNAVAILABLE` |

작업 실패 이유는 `GET /api/jobs/{id}`의 `errorCode`에 나온다. 추출: 엔진 코드(`DAMAGED_PDF` `ENCRYPTED_PDF` `EMPTY_TEXT` `OCR_REQUIRED` `TOO_MANY_PAGES` 등)와 `TIMEOUT`. 생성: 어댑터 코드(`MODEL_RATE_LIMIT` `MODEL_REFUSAL` 등)와 `MODEL_TIMEOUT` `INVALID_MODEL_OUTPUT`. 공통: `QUEUE_TIMEOUT` `INTERRUPTED` `WORKER_FAILED`.

## 원광 어댑터에 필요한 것

서버는 아래처럼 호출한다. 인자를 하나라도 받지 못하면 `AI_ADAPTER_NOT_READY`로 실호출을 막는다. PR #1의 `202277a`는 뒤의 세 인자가 없어 **현재 막혀 있다.**

```python
call = create_model_call(model=..., timeout_seconds=60, max_output_tokens=4096,
                         max_input_tokens=20000, reasoning_effort="none", store=False)
call(pages, count) == {"text": "<JSON 문자열>", "usage": {"inputTokens": 0, "outputTokens": 0},
                       "requestId": "...", "model": "gpt-5.4-mini-2026-03-17"}
```

- `text`는 서버가 꺼내 `generate_drafts`에 넘기므로 그 함수는 바꾸지 않아도 된다.
- `API_KEY_MISSING` `INPUT_TOO_LARGE` `INVALID_CONFIG`는 **요청을 보내기 전**에만 써야 한다. 이 세 코드일 때만 예약금을 돌려준다.
- 선지는 서버가 정확히 3개인지 다시 검사한다.
