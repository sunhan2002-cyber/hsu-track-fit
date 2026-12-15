> **v1 과거 자료입니다.** [v2 개정](../../REVISION.md)으로 작업범위·완료기준이 변경됐습니다. 여기의 완료/부분완료는 구자료작업 평가이며 새W1R2 구현과제에는 승계되지 않습니다. 최신상태는 [STATUS](../../STATUS.md) 참조.

# 실제 실행 검사 기록

- 실행시각KST: 2026-12-15T09:43:37.136817+09:00
- 기준코드: f1030d470b2b1f245a01bfcd733500766758ec74 + 이번 제출의 파일SHA256(아래 JSON)
- Python: 3.12.16; 라이브러리: {'reportlab': '4.4.9', 'pypdf': '6.21.4', 'pypdfium2': '5.13.0'}
- 결과: 통과
- fixture 파일·페이지·인용·해시 검사: exit 0
- unittest: exit 0, 12 tests
- 문서링크·50개작업ID·중복·자격증명 패턴 검사: 0개 문제
- PDF 렌더 확인: 정상6쪽·이미지전용1쪽·빈페이지 확인. 한글·행잘림 문제 발견 없음.
- 상세명령·원시로그·입력파일 SHA256: [validation-results.json](validation-results.json)

## 재현 명령

```text
python tools/week1/validate_fixtures.py
python -m unittest discover -s tests/week1 -v
python tools/week1/record_validation.py
```

`requirements-fixtures.txt`는 테스트자료 도구 의존성으로 앱 기술선정이 아니다. 번들Python과 위 버전으로 실제 실행했다. 손상/확장자위장 PDF 검사 중 EOF/header 경고는 의도한 불량입력에서 발생하며 exit0/예외거부 조건을 확인했다.

실제 앱·DB·서버·브라우저·OpenAI·권한격리·배포·INT01~12는 **미실행**이다. 여기서 cross-owner 반례를 거부했다는 것은 fixture 관계검사이며 서비스의 인증·접근제어 성공 증거가 아니다. 독립 검수는 재겸/기훈 대기다.
