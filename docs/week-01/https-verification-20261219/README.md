> 후속: 사용자가 Restart service를 실행했다고 알린 뒤 같은 세션으로 재접속해 PDF2개·문항6개·답안2개·로드맵version2 보존을 확인했다. 추가 AI호출0. [재시작 후 확인](restart-verification.json). 아래 재시작 대기 문구는 최초 검수 당시 기록이다.

# HTTPS 배포본 검수 — 2026-12-19

대상 https://hsu-track-fit.onrender.com, 실제 배포 SHA `7ad0034d27b1805b5b1bd67f9fd822f87f21960b`.

- TLS 기본 인증서 검증, Secure/HttpOnly/SameSite=Lax 쿠키, scopeId 세션 복원, 화면 자산2개·직접경로5개 통과. [HTTPS 결과](https-probe.json)
- 실제 Chrome에서 로드맵 저장·필수과목 경고, structures.pdf/testing.pdf 각각 실제 OpenAI 문항3개 생성·출처 검증·승인·정답 클릭·서버 저장·새로고침 복원 통과.
- 같은학생의 다른 소유자에서 저장 답안 조회404 확인. 실제 생성 POST는2회, 자동재시도 없음. [실제 UI 결과](live-flow.json)
- 반복 조회 일치는 확인했으나 **원격 서버 재시작은 아직 미실행**이다. 반복 조회를 재시작 보존으로 판정하지 않는다. Render 서비스 재시작을 사용자에게 요청했다.
- 원격 SQLite 원장은 직접 접근할 수 없어 실제 배포 비용 원장/청구서는 확인불가. provider 요청이 실제 생성 성공한 사실과 비용 대조를 분리한다.
- 브라우저 쿠키/private-data/SQLite는 공개하지 않는다. 공개 문항은 합성 PDF 기반이다.

판정: HTTPS 기본검사·실제AI 핵심 UI 흐름 통과. 배포 재시작 후 보존·타팀원 교차실행·기존 장비 실험 잔여조건은 별도이며 전체1주차 완료를 선언하지 않는다.
