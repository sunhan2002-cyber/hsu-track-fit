# JG-NOW-01 — worker 종료·예약금 (W1R2-JG-08·10)

- 담당: 김재겸(작성 AI: Claude) · 브랜치 `w1/jaegyeom/server` · 수정 커밋 `a2b4ec8` · 2026-12-19 KST
- 자체 판정: **완료**(독립 산출물). 실제 OpenAI 호출과 배포 환경은 검사하지 않았다.

## 원인

`test_restart_never_reruns_generation`의 `retained/retained`는 **검사 결함 1개와 제품 결함 2개**에서 나올 수 있었다. 세 경우의 기록은 모두 같아서, 과거 실패가 그중 무엇이었는지는 남은 로그만으로 구분할 수 없다.

| # | 구분 | 무엇이 일어났나 | 고정한 재현 | 수정 |
|---|---|---|---|---|
| 1 | 검사 | `_claim` patch를 이전 worker가 끝나기 전에 풀었다. 그 틈에 이전 worker가 2번 작업을 정상적으로 집어 실행했으므로 `retained`가 맞는 값이었다. | patch 해제 뒤 0.7초를 끼우면 원래 검사가 3번 중 3번 실패 | patch 안에서 서버를 먼저 끈다. 기대값은 그대로다. |
| 2 | 제품 | worker가 종료 신호를 확인한 뒤 쓰기 잠금을 얻어 작업을 집는 사이에 종료가 시작돼도 새 작업을 집었다. 대기 중이던 PDF 추출도 실패로 바뀌었다. | 집기 직전에 멈춰 두고 종료 신호 뒤에 집게 함 | `Worker._claim`이 잠금을 얻은 뒤 종료 여부를 다시 본다. |
| 3 | 제품 | 자식 프로세스를 시작하기 전에 멈춰도 "요청이 나갔을 수 있음"으로 보고 $0.04를 묶었다. | 작업을 집은 뒤 종료 신호가 올 때까지 시작을 미룸 | `run_in_child`가 시작 전이면 `started=False`로 알리고, `_generate`가 예약금을 돌려준다. |

정책(ADR-001 §2)은 바꾸지 않았다. 자식 프로세스가 시작된 뒤에 죽으면 요청이 나갔는지 알 수 없으므로 지금처럼 `retained`다.

## 결과

검사는 `sleep`이 아니라 종료 신호와 실제 호출 기록으로 순서를 고정한다([tests/server/test_restart.py](../../../../../../tests/server/test_restart.py)).

| 입력 | 기대 | 수정 전 | 수정 후 |
|---|---|---|---|
| 모델 호출 중 1건 + 대기 1건 → 정상 종료 → 재시작 | 둘 다 `INTERRUPTED`, `retained`/`released`, 재호출 0 | 같음 | 같음 |
| 위와 같은 상태에서 실제 uvicorn 프로세스를 `terminate` / `kill` → 재시작 | 같음, 세션·문서 유지, 문항 0개 | 같음 | 같음 |
| 종료 신호 뒤에 생성 작업을 집으려 함 | 집지 않음 → 재시작 때 `released`, 호출 0 | **실패**(집어서 `INTERRUPTED`) | 통과 |
| 종료 신호 뒤에 추출 작업을 집으려 함 | 대기 유지 → 재시작 뒤 자동 완료 | **실패**(`INTERRUPTED`) | 통과 |
| 집은 뒤 자식 프로세스 시작 전에 종료 | `released`, 호출 0 | **실패**(`retained`) | 통과 |
| 재시작 뒤 사용자가 다시 요청 | 그 1건만 새로 호출·정산 | 같음 | 같음 |

- 수정 전: 새 검사 6개 중 3개 실패, 종료 코드 1 — [restart-before.txt](evidence/restart-before.txt)
- 수정 후: 7개 통과, 종료 코드 0 — [restart-after.txt](evidence/restart-after.txt)
- 전체 회귀: 학사 56, PDF·fixture 18, 서버 63 통과, 종료 코드 0 — [server-full.txt](evidence/server-full.txt)
- 구분: 실제 SQLite·실제 PDF 엔진·실제 프로세스, 모델만 명시적 가짜. 실행 환경은 macOS, Python 3.12.16.

```bash
python -m unittest tests.server.test_restart -v
```

## CI에서 추가로 찾은 간헐 실패

push 뒤 첫 CI에서 다른 검사 1개(`test_hard_timeout…`)가 실패했다. 재시작·예약금과는 무관한 검사 결함이며 `c5f9107`에서 고쳤다([경과](jaegyeom-build-gates.md#github-actions)). 이후 서버 검사 63개를 평상시, CPU 과부하(10코어에 작업 20개), 부모가 1.5초 늦게 확인하는 강제 순서에서 각각 실행해 모두 통과했고, 다음 CI에서도 통과했다.

## 남은 것

- 과거 실패는 Windows에서 났다. 수정 후 Windows 실행은 하지 않았다(선한 PC에서 확인 필요).
- `kill -9`로 서버만 죽으면 이미 시작한 모델 요청은 제공자 쪽에서 끝까지 처리될 수 있다. 예약금을 유지하는 이유이며, 자동 재호출은 없다.
