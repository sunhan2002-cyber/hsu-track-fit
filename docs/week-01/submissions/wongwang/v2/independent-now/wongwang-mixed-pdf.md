# WG-NOW-02 혼합 PDF

- 범위: `trackfit_pdf/engine.py`, `generation.py`, `tests/week1/test_wongwang_now.py`.
- 기존 `documentId/courseId/ownerId/pages[{pageNumber,text}]/pageCount` 필드는 유지한다. 새 `extractionStatus`는 텍스트가 있으면 `extracted`, 없으면 `unknown`이다. 빈쪽과 스캔쪽을 이 필드만으로 확정 구분하지 않는다.
- 합성 혼합 4쪽(기존 텍스트 3쪽+빈 1쪽)을 실제 pypdf로 읽었다. 기대/실제: 4쪽 `unknown`, 생성 모델에 전달한 쪽 번호 1~3, 4쪽 가짜 인용 `SOURCE_QUOTE_NOT_FOUND`.
- 기존 fixture의 텍스트 2종, 스캔 전용, 손상, 암호화, 빈 파일 회귀도 같은 명령에서 통과했다. 빈 본문 전용 PDF는 기존대로 `OCR_REQUIRED`/`EMPTY_TEXT` 실패하며 OCR 성공이 아니다.
- 새 페이지 필드의 HTTP 저장·화면 노출은 재겸/기훈 계약 확인 전까지 요구하지 않는다. 서버가 기존 필드를 저장해도 이 엔진 내부의 빈쪽 근거 차단은 작동한다.
- 검증: `python -m unittest discover -s tests/week1 -p 'test_wongwang*.py' -v` 종료 0, 총 11개 통과. 사람의 문항 내용 정확성 검수·배포 검증은 별도다.
