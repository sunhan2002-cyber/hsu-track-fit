# WG-NOW-03 OCR·근거질문 로컬 실험

- OCR 입력: `fixtures/week-01/pdf/invalid/scan-only.pdf`, 1쪽. `tesseract --version`은 명령 미설치로 종료 1이었다. 대신 무료 로컬 `rapidocr-onnxruntime==1.4.4`, `pymupdf==2.2`를 설치해 `python tools/wongwang_ocr_probe.py`를 실행했다(종료 0). 텍스트층 길이 0, OCR 결과는 2배 렌더에서 `1.≤卧`, `：AB,CC`, `structures / page 1 of 3`; 3배에서는 `1.`, `：ABC号C`, `号号`, `hhhBk`, `structures / page 1 of 3`였다. 출력은 1쪽에 매핑됐다.
- 원본 이미지를 눈으로 대조하면 제목 `자료구조 학습 실습`, 본문 `스택은 ... LIFO 구조다.`가 있으나 OCR은 한국어 본문과 핵심 LIFO 문장을 읽지 못했다. **OCR 실행은 성공, 한국어 근거 추출 품질은 실패**다. 이 결과를 문제 생성에 전달하지 않는다. 다음 단계는 한국어 지원 OCR 모델/도구 비교이며 팀의 정식 OCR 채택 결정은 별도다.
- 무료 근거 실험: `trackfit_pdf/source_probe.py::find_exact_evidence`로 실제 추출된 `structures.pdf` 본문을 검색했다. 문서 안 문장 `스택은 나중에 넣은 항목을 먼저 꺼내는 LIFO 구조다.` → `probe-doc` 1쪽과 원문 인용 반환. 문서 밖 `화성에서 감자를 재배한다` → 빈 목록. 없는 쪽·다른 문서를 만들어 내지 않는다.
- 이 실험은 정확한 문구 검색이다. 자연어 질문의 의미 이해, 답변 생성, OCR, 실 OpenAI 성공으로 표시하지 않는다.
- 재현: `python -m pip install -r requirements-ocr-probe.txt`, `python tools/wongwang_ocr_probe.py` 종료 0. `python -m unittest discover -s tests/week1 -p 'test_wongwang*.py' -v` 종료 0, 12개 통과. 검색 실험은 안쪽 1건/밖 0건을 확인했다. OCR은 로컬 실험 결과이며 제품 OCR 지원 완료 증거가 아니다.
