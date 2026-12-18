# 선한 학사 도메인 실연결 검증

담당: 김선한 / SH07·SH08·SH09. 기존 재겸 서버·기훈 화면을 직접 실행한다. 별도 서버나 화면을 중복 구현하지 않는다. 테스트 전용 고정 시계는 2026-12-15 09:00 KST이며 합성 일정의 재현을 위한 값이다. 실제 실행일과 구분한다.

Python 3.12, Node 22.22 이상, Chrome/Chromium이 필요하다. 확인한 브라우저 라이브러리는 Playwright 1.62.1이다. `requirements-server-dev.txt`를 설치하고 `frontend`에서 `npm ci`를 실행한다. Playwright가 없다면 저장소 임시 폴더에 준비한다:

```powershell
npm install --prefix tmp/planning-browser playwright@1.62.1
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD/tmp/playwright-browsers"
node tmp/planning-browser/node_modules/playwright/cli.js install ffmpeg
python tools/planning/verify_integration.py --playwright "$PWD/tmp/planning-browser/node_modules/playwright" --browser "C:/Program Files/Google/Chrome/Application/chrome.exe" --output tmp/planning-run
```

`--node`와 `--npm`으로 실행 파일을 지정할 수 있다. 소스를 먼저 커밋해야 하며 변경 중인 코드를 커밋 SHA의 증거로 표시하지 않는다. 출력 폴더는 실행마다 새 경로를 권장한다.

실행 순서: 프런트 타입검사·테스트·빌드·경로 검사 → 도메인 및 실제 DB 검사 → 실제 계획 API 검사 → 격리된 빈 SQLite에 seed 2회 → 실제 uvicorn·Chrome 기동 → 학생 선택·승인 전 미저장·필수 삭제·today 경고·복원·새로고침·학생 전환·소유권 격리. 로그와 JSON, 화면 PNG, 실제 실행 영상 WebM을 저장한다. 실패는 종료 코드 1이며 앞서 통과한 단계가 전체 성공을 의미하지 않는다.

실제 API 응답을 조작하지 않는다. 이 경로는 OpenAI 키를 빈 값으로 덮어 쓰며 유료 호출하지 않는다. PDF/AI/클릭풀이 전체 흐름, 실기기·HTTPS 배포, 팀원의 교차실행을 통과했다는 의미가 아니다. 기존 팀 E2E 러너와의 최종 편입·교차실행은 기훈 검토 후 완료 처리한다.

개별 검사:

```powershell
python -m unittest discover -s tests/planning -p test_planning.py -v
python -m unittest discover -s tests/planning -p test_server_integration.py -v
python -m unittest tests.server.test_planning_api -v
```

고정 시계 앱 `tools.planning.test_app:app`은 로컬 검사 전용이다. 배포에서는 `server.app:app`을 사용한다. 원본 강의자료·쿠키·API 키는 결과물에 넣지 않는다. `verified` 출처 보존 검사는 합성 테스트 입력을 이용하며 실제 학교 규정 검증을 뜻하지 않는다.
