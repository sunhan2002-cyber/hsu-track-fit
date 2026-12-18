# 선한 독립 과제 2개 제출

2026-12-18 KST. 담당 김선한·작성지원 AI. 원래 지시의 SH-NOW-01/02 독립 준비 범위를 수행했다. **두 산출물은 작성·자체검증 제출이며, 재겸/기훈 교차검수는 대기다. 원래 SH01·09·10 최종 완료를 선언하지 않는다.**

| ID | 결과물 | 완료 조건과 확인 범위 |
|---|---|---|
| SH-NOW-01 | [계약 근거·미결정 목록](sunhan-contract-evidence.md) | ADR C01~06·K01~08 총14개. 선한 관련성·실제함수·고정SHA·기존검사/결과·미확인·재겸/기훈에게 받을 질문을 대조 |
| SH-NOW-02 | [INT01~12 인계](sunhan-int-handoff.md) | 입력·기대·기존실제·관찰ID/코드/원로그·명령·담당·미래게이트. 로컬5/부분6/미실행1과 실패/미실행 구분 |

[구조화 근거와 원본 SHA256 목록](evidence-index.json) · [재실행 검증기](verify_evidence.py) · [자체검증 결과](validation.json) · [실행 로그](validation.txt)

```powershell
python docs/week-01/submissions/sunhan/v2/independent-now/verify_evidence.py --output docs/week-01/submissions/sunhan/v2/independent-now/validation.json
```

검증기는 로컬 Git의 고정 commit:file을 읽어 SHA256·코드 줄/함수·관찰ID와 실제 성공/실패값·14개 계약/12개INT 누락·실패보존·제품트리동일성·문서 링크를 검증한다. 네트워크·키·앱·실모델을 사용하지 않는다. 새 제품 동작 검사로 쓰지 않는다. 참조 Git 커밋이 없는 shallow checkout이면 필요한 감사 커밋을 fetch한 뒤 실행한다.

현재 확인한 차단: 동일세션 focus의 편집/선택 유실2건, 과거간헐 재시작 예약금 실패, 원광어댑터 계약4실패, 프런트 CI skipped, 실모델·HTTPS·물리장비 미검증. 후속담당·재현명령은 인계표에 연결했다. 12/18 원격확인 시 관련자 SH01 ACK 미제출이며 본 문서에서 대신 작성하지 않았다.

관련자에게 인계: 재겸/기훈은 14개 질문에 항목별 ACK·코드/실행근거를 제출하고, 기훈은 INT 인계를 본인 runner·교차실행에 편입한다. 우영·재겸·기훈은 같은인증범위 보존/새범위 초기화 양쪽을 검사한다. 배포 후 선한이 같은SHA 최종검수를 수행한다.

제품·공개계약·manifest·다른담당의 ACK·기존50개 판정은 수정하지 않았다. 본인 문서 작성·자체검증을 실제 팀장 정책 승인·타인 동의·교차검수 완료로 표기하지 않는다.
