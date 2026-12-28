# 김재겸 담당 AI에게 전달할 보완 요청

아래부터 그대로 전달하세요.

트랙 fit 2주차 김재겸 담당 W2-JG-01~04를 맡아줘. 검수 시점은 PR #8 8ae7ebc이며 통합 기준은 a6fb234야. AGENTS.md, docs/week-02/README.md, docs/week-02/assignments/jaegyeom.md, docs/week-02/STATUS.md와 최신 원격 PR·로컬 변경을 먼저 확인해. 아래 번호는 W2-JG 작업번호의 끝 두 자리야. 담당 경로에서 기존 기능과 다른 사람의 변경을 보존하고 공통 계약 변경은 담당자와 먼저 조율해.

01. docs/week-02/submissions/sunhan/catalog-handoff.md의 비공개 인계 기준과 tools/planning/export_catalog.py를 먼저 확인해. 선한이 제공하는 비공개 2026-2 색인을 server.catalog.parse/load로 빈 임시 DB에 두 번 적재해. 같은 파일 재입력 시 추가·수정 0건, 분반별 목표 일치, 2027-1 개설 확정 0건을 검증해. 원본과 DB는 비공개로 관리하고 공개 보고서엔 집계만 남겨.
02. 기존 이력 저장 경로를 유지해. CSV 미리보기와 취소 시 원장 불변, 승인 후 본인만 조회, 오류 행 포함 시 전체 무저장, 재전송 중복 0을 회귀 검사해.
03. 기존 /api/graduation과 /api/recommendations를 재사용해. 선한의 15학점 기준에서 이수 9, 수강 중 3이면 확정 잔여 6, 예상 잔여 3이야. SYN-BASIC-01 계획 승인 후 확정 잔여 6, 예상 잔여 0을 유지해. 우영과 ruleId별 잔여 두 값 및 출처 전달을 합의하고 기훈과 응답 버전을 맞춰. 원광의 후보 공급을 연결하고 실패 시 규칙 근거를 유지해. 미로그인 401, 타인 차단, 오래된 승인 409, 추천 조회 전후 DB 불변을 검사해.
04. 기훈의 E2E와 우영 패널 연결 뒤 같은 SHA에서 CI, 마이그레이션, 재시작 복원, 개발 HTTPS의 INT-01~04를 실행해. 배포 승인 범위와 현재 배포 커밋을 확인하고 링크와 SHA를 남겨.
저장소 루트에서 python -m unittest discover -s tests/server -t . -q, frontend에서 npm run verify 및 npm run e2e를 실행해.

목표 미정 시작, 학생 승인 후 저장, 가상·직접·CSV 입력을 유지해. 기존 1주차 PDF 흐름을 보존하고 원본 학사자료·키·실제 학생 기록은 올리지 마. 다른 사람 작업이 필요한 항목은 합성 표본으로 독립 검증한 범위와 의존 작업 번호를 남겨.

본인 브랜치에서 커밋·push 후 PR에 연결하고 docs/week-02/submissions/jaegyeom/verification.md에 번호별 변경 경로, 입력·기대·실제, 명령·환경·SHA, 실행 증거와 남은 의존성을 기록해. 구현·자동검사·실행·배포를 구분하고 완료/부분 완료/미완료/확인 불가로 보고해. 실행하지 못한 검사는 이유와 후속 담당을 밝혀줘.

### PR #9 후속 인수 기준 · W2-JG-01·03·04

d540fb6의 졸업 도메인을 #8과 합친 로컬 검사에서 엔드포인트 변경 없이 새 규칙이 동작했어. 학과 승인 증빙은 기존 원장의 evidenceCode와 status로 넘겨줘. CSE-CAPSTONE-APPROVED, Y030-CAPSTONE-APPROVED, Y030-INDUSTRY-APPROVED 및 Y030-2025S1-SIX-SEMESTERS-APPROVED는 서로 다른 증빙이야. 포트폴리오 문구나 학생 자기신고로 승인값을 만들지 마. 캡스톤 면제 승인에서 aiCapstone은 충족, aiIndustry는 별도 증빙이 없으면 부족, 증빙 원장 불완전이면 확인 필요가 기대값이야. 동일 학생의 /api/graduation과 /api/recommendations를 조회해 basis·ruleId·출처를 대조하고 writes 0을 검증해. 팀장 PC의 비공개 1,489분반 인수는 [절차](../../submissions/sunhan/catalog-handoff.md)대로 재현하고 CI·HTTPS에는 학생 식별자 없이 SHA와 집계를 남겨.

8ae7ebc·a6fb234의 GitHub 체크는 5개 성공을 확인했어. 현재 개발 HTTPS는 정상 응답하나 배포 SHA가 9373141이야. 3개 화면 검사까지 반영된 후보에서 다시 CI를 돌리고, 승인된 개발 배포의 /api/health commitSha를 대조해.
