# WG-NOW-03 OCR·근거질문 로컬 실험

- OCR 입력 후보: `fixtures/week-01/pdf/invalid/scan-only.pdf`. `tesseract --version` 실행 결과 종료 1, PowerShell `CommandNotFoundException`. 현재 환경에서 OCR 실행 및 정확도 대조는 **확인 불가**. 설치나 외부 OCR 비용은 이번 범위에 포함되지 않는다. 이후 OCR 도구 설치/선택 담당은 팀과 조율 필요.
- 무료 근거 실험: `trackfit_pdf/source_probe.py::find_exact_evidence`로 실제 추출된 `structures.pdf` 본문을 검색했다. 문서 안 문장 `스택은 나중에 넣은 항목을 먼저 꺼내는 LIFO 구조다.` → `probe-doc` 1쪽과 원문 인용 반환. 문서 밖 `화성에서 감자를 재배한다` → 빈 목록. 없는 쪽·다른 문서를 만들어 내지 않는다.
- 이 실험은 정확한 문구 검색이다. 자연어 질문의 의미 이해, 답변 생성, OCR, 실 OpenAI 성공으로 표시하지 않는다.
- 재현: `python -m unittest discover -s tests/week1 -p 'test_wongwang*.py' -v` 종료 0. 검색 실험은 `python -c`로 실행했고 안쪽 1건/밖 0건을 확인했다. OCR 성공 증거는 없다.
