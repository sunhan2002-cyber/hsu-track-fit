# WG-NOW-01 어댑터 계약

- 범위: `trackfit_pdf/openai_adapter.py`, `tests/week1/test_wongwang_now.py`. 실제 유료 API 호출 없음.
- 입력: 서버 `adapter_options`의 model/timeout_seconds/max_output_tokens/max_input_tokens/reasoning_effort/store. 결과: 모두 수용하고 `store=false`, `reasoning.effort=none`, 도구 없음. 정책 위반 설정은 `INVALID_CONFIG`.
- 모델 요청 전 직렬화된 전체 payload의 UTF-8 바이트 수에 1024 여유를 더해 20,000 상한을 검사한다. 초과하면 `INPUT_TOO_LARGE`, 네트워크 0회. 이는 보수적인 토큰 상한이며 정밀 토큰 사용량 추정치는 아니다.
- 성공 반환: `text`, 원본 `usage`, `requestId`, `model`. 응답 metadata 누락은 `MODEL_METADATA_MISSING`; 임의 0을 채우지 않는다.
- 실패 분류: 429=`MODEL_RATE_LIMIT`, 401/403=`MODEL_AUTH_ERROR`, timeout=`MODEL_TIMEOUT`, 미완료=`MODEL_INCOMPLETE`, 거절=`MODEL_REFUSAL`. 자동 retry 0회. `MODEL_METADATA_MISSING`과 `MODEL_AUTH_ERROR`는 서버 공개 errorCode 목록 반영이 필요한 제안 사항이다.
- 검증: `python -m unittest discover -s tests/week1 -p 'test_wongwang*.py' -v` 종료 0, 12개 통과. `urlopen` 모의 검사이며 실 OpenAI, DB 원장, 실 UI, 배포 증거 아님. 원광 코드에서 5쪽 초과와 3선지 미만도 모델 호출/저장 전에 거부한다.
- 남은 연결: 재겸 서버가 신규 오류 코드(`MODEL_METADATA_MISSING`, `MODEL_AUTH_ERROR`, `MODEL_TIMEOUT`, `TOO_MANY_SOURCE_PAGES`)를 안전한 HTTP 오류로 매핑하고 실제 usage 예약금 정산을 확인해야 한다. 유효 키와 승인된 원장 없이는 실호출하지 않는다.
