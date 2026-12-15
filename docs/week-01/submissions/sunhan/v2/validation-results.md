# 실제 실행 검사 기록

- 실행시각KST: 2026-12-15T09:57:33.968075+09:00
- 기준코드: 1c02dfbc13b8a906fa4e70dc78099111b4d8585b + 이번 제출의 파일SHA256(아래 JSON)
- Python: 3.12.16; 라이브러리: {'reportlab': '4.4.9', 'pypdf': '6.21.4', 'pypdfium2': '5.13.0'}
- 결과: 통과
- fixture 파일·페이지·인용·해시 검사: exit 0
- unittest: exit 0, 12 tests
- 문서링크·50개작업ID·중복·자격증명 패턴 검사: 0개 문제
- PDF 렌더: 이전 제출에서 확인한 동일 파일을 이번에는 해시로 재검증했다. 과제 개정 중 PDF는 변경하거나 다시 렌더하지 않았다.
- 상세명령·원시로그·입력파일 SHA256: [validation-results.json](validation-results.json)

## 재현 명령

```text
python tools/week1/validate_fixtures.py
python -m unittest discover -s tests/week1 -v
python tools/week1/record_validation.py
```

`requirements-fixtures.txt`는 테스트자료 도구 의존성으로 앱 기술선정이 아니다. 번들Python과 위 버전으로 실제 실행했다. 손상/확장자위장 PDF 검사 중 EOF/header 경고는 의도한 불량입력에서 발생하며 exit0/예외거부 조건을 확인했다.

실제 앱·DB·서버·브라우저·OpenAI·권한격리·배포·INT01~12는 **미실행**이다. 여기서 cross-owner 반례를 거부했다는 것은 fixture 관계검사이며 서비스의 인증·접근제어 성공 증거가 아니다. 독립 검수는 재겸/기훈 대기다.
