# 김원광 PDF·문항 모듈 (서버 연결 전)

이 모듈은 HTTP 서버나 DB를 만들지 않는다. `extract_pdf`에 서버가 발급한 documentId/courseId/ownerId, PDF bytes, 승인된 `Limits`를 넘긴다. 결과는 1부터 시작하는 페이지 목록이다. 오류는 `EngineError.code`로 분기한다. 서버가 세션 소유권, 영속 저장, 작업 큐, 프로세스 수준 시간 제한을 담당해야 한다.

`generate_drafts(document, count, model_call)`은 주입된 모델 호출 결과만 사용한다. `model_call`의 실서비스 구현은 `create_model_call(model, timeout_seconds, max_output_tokens)`이다. 이 어댑터는 서버 환경변수 `OPENAI_API_KEY`만 읽고 자동 재시도하지 않는다. 모델 출력은 JSON Schema 형식으로 요청하고, 로컬 검증 후 `draft`로 반환한다. 형식과 인용이 통과해도 내용의 정답성은 사람 검수가 필요하다. 문항 승인·버전·채점은 재겸/우영의 서버 및 UI 경계에 남는다.

실행 예시 (Python 3.12):

```text
python -m pip install -r requirements-pdf-engine.txt
python -m unittest tests/week1/test_wongwang_engine.py -v
```

현재 Python 모듈 경로와 오류 코드·필드명은 D1 계약 승인 전 제안이다. 재겸 서버가 실제로 호출하기 전에는 WG-01/04/05/06을 완료로 판정하지 않는다. 실제 OpenAI 요청은 승인 모델·키·비용 상한을 설정한 뒤 별도로 검증한다.
