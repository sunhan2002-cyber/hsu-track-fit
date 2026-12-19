# JG-NOW-02 — 프런트 포함 CI·이미지 (W1R2-JG-09)

- 담당: 김재겸(작성 AI: Claude) · 2026-12-19 KST
- 구현: `w1/jaegyeom/server`의 `11d375b` · 통합 작업 브랜치: `w1/jaegyeom/integration-gates`(`7361221`)
- 자체 판정: **완료**(독립 산출물). 같은 통합 코드에서 프런트 검사·이미지·게이트가 GitHub Actions로 실제 실행됐다. HTTPS 배포는 포함하지 않는다.

통합 작업 브랜치는 게시된 통합 코드 `2dcb1da`(audit/gihoon-d79c005-20261218)에 재겸 브랜치를 합친 것이다. 기훈 manifest·lockfile은 바꾸지 않았고 main에 제품을 병합하지 않았다.

## 바뀐 점

| 전 | 후 |
|---|---|
| `frontend/`가 없으면 검사를 건너뛰고 job은 성공 | 없으면 실패. 타입·테스트·빌드·경로 검사 중 하나라도 실패하면 실패 |
| 이미지에 서버만 있음 | 기본 이미지가 프런트를 빌드해 포함하고 한 주소로 제공. 서버만 필요하면 `docker build --target server .` |
| 건너뛴 job을 막는 장치 없음 | `gate` job이 python·frontend·container가 **모두 success**일 때만 통과. GitHub은 건너뛴 job을 필수 검사에서 통과로 친다 |
| 화면이 실제로 들어갔는지 확인 없음 | `tools/server/check_web.py`가 index·js·css·직접 경로·실행 중인 커밋을 확인 |
| 산출물 없음 | CI가 `frontend-dist`를 올림. 비어 있으면 실패 |

**PR #3의 CI는 이제 `frontend`와 `gate`가 실패로 나온다.** 그 브랜치에 `frontend/`가 없기 때문이며 의도한 결과다. 세 job이 모두 실행되는 곳은 통합 작업 브랜치다.

## 로컬 검증

통합 작업 브랜치 `de6ee4f`에서 실행했다. 이후 `7361221`까지 바뀐 것은 서버 README와 서버 검사뿐이다.

| 검사 | 결과 | 근거 |
|---|---|---|
| `npm ci && npm run verify` | 타입·94개 테스트·빌드·직접 경로 10개 통과, 종료 0 | [frontend-verify.txt](evidence/frontend-verify.txt) |
| 빌드 결과를 서버가 제공 | index 395바이트, js 408,100바이트, css 6,939바이트, 직접 경로 5개, 커밋 일치 | [web-image-local.txt](evidence/web-image-local.txt) |
| 저장 → `kill -9` → 재시작 → 복원 | 같은 세션·로드맵·문서 | 같은 파일 |
| 파이썬 전체(`857d8ed`) | 학사 61, PDF·fixture 18, 서버 63 통과 | [integration-python.txt](evidence/integration-python.txt) |
| 기훈 E2E 러너 교차실행 | 20 통과 / 3 실패, 종료 1. 실패 3개는 팀장 검수와 같은 세션 범위 문제([JG-NOW-03](jaegyeom-session-proposal.md)) | [e2e-results.json](evidence/e2e-results.json) |

일부러 망가뜨린 입력([gate-negative.txt](evidence/gate-negative.txt)):

| 망가뜨린 것 | 결과 |
|---|---|
| `frontend/` 없음 | 종료 1 |
| 타입 오류 | `verify` 종료 1, 이미지가 쓰는 `build`도 종료 1 |
| 테스트 1개 실패 | 종료 1 |
| 빌드 결과에서 js만 삭제(서버는 200으로 index.html을 돌려줌) | `check_web` 종료 1 |
| 빌드 결과 없음 | `check_web` 종료 1 |
| 실행 중인 커밋이 다름 | `check_web` 종료 1 |
| job 하나가 failure 또는 skipped | `gate` 종료 1 |

환경: macOS, Node 26.8.1(CI와 이미지는 24), Python 3.12.16. 이 Mac에는 Docker가 없어 이미지는 GitHub Actions에서만 확인했다.

## GitHub Actions

| 실행 | head SHA | python | frontend | container | gate |
|---|---|---|---|---|---|
| [50365161581](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/50365161581) 통합 작업 브랜치(push) | `7361221` | success | success | success | **success** |
| [50364012400](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/50364012400) 통합 작업 브랜치(push), 첫 실행 | `857d8ed` | **failure** | success | skipped | failure |
| [50364019417](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/50364019417) PR #3, 첫 실행 | `af18a3c` | success | **failure**(`frontend/` 없음) | skipped | failure |
| [50365174179](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/50365174179) PR #3 | `c5f9107` | success | **failure**(`frontend/` 없음) | skipped | failure |

- **첫 실행의 실패:** 서버 검사 63개 중 `test_hard_timeout_kills_the_process_then_retry_succeeds` 1개. 실제 추출이 0.01초 제한을 확인하기 전에 끝나면 실패하는 재겸의 검사 결함이었다. 그 순서를 강제하면 5번 중 5번 같은 오류가 났다. 끝나지 않는 추출로 바꿨고(`c5f9107`) 서버 코드는 바꾸지 않았다. 그때 container가 건너뛰어졌고 `gate`가 전체를 실패로 막았다.
- **프런트(Node 24.24.0):** `npm ci`, `npm run verify`가 건너뛰지 않고 실행됐다. 산출물은 [실행 화면](https://github.com/sunhan2002-cyber/hsu-track-fit/actions/runs/50365161581)의 `frontend-dist`(압축 129,904바이트, 2027-03-18까지 보관)다.
- **이미지:** `docker build`가 프런트를 빌드해 포함했다. 컨테이너가 index 395바이트, js 408,100바이트, css 6,939바이트와 직접 경로 5개를 제공했고 `commitSha`가 head와 같았다. 저장한 뒤 컨테이너를 지우고 새로 띄워도 같은 세션·로드맵·문서가 복원됐다. 이미지는 CI 안에서만 만들고 어디에도 올리지 않는다.
- PR 실행이 검사하는 코드는 head가 아니라 main과 합친 임시 커밋이다. 통합 작업 브랜치는 push 실행이라 head와 같다.

## 배포 형식 선택지(팀장 결정 필요)

| 안 | 좋은 점 | 나쁜 점 |
|---|---|---|
| **A. 한 이미지·한 주소(추천)** | CORS 불필요, 쿠키가 그대로 동작, 화면과 서버의 커밋이 항상 같음 | 화면만 고쳐도 서버를 다시 띄움 |
| B. 화면을 따로 배포 | 화면만 빠르게 교체 | `TRACKFIT_CORS_ORIGINS` 설정 필요. 두 주소가 같은 사이트가 아니면 `SameSite=Lax` 쿠키가 붙지 않아 세션이 동작하지 않음 |

둘 다 인스턴스 1개와 지속 디스크(`/data`)가 필요하다. 호스팅·계정·비용은 정하지 않았다.

## 기훈 E2E job 제안(GH-R3-03)에 대한 답

같은 `ci.yml`에 두는 데 동의한다. 다만 지금 넣으면 세션 범위 문제 3개 때문에 항상 실패하므로, `scopeId`가 승인돼 23/23이 된 커밋에서 추가하고 `gate`의 `needs`에 넣기를 제안한다. 허용 목록으로 실패를 숨기지는 않는다.

## 남은 것

- HTTPS 배포(팀장의 호스팅 결정 뒤)
