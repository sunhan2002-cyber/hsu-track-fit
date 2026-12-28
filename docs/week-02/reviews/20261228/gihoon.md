# 신기훈 담당 AI에게 전달할 보완 요청

아래부터 그대로 전달하세요.

트랙 fit 2주차 신기훈 담당 W2-GH-01~04를 맡아줘. 검수 시점은 PR #7 6edfb83이며 통합 기준은 a6fb234야. AGENTS.md, docs/week-02/README.md, docs/week-02/assignments/gihoon.md, docs/week-02/STATUS.md와 최신 원격 PR·로컬 변경을 먼저 확인해. 아래 번호는 W2-GH 작업번호의 끝 두 자리야. 담당 경로에서 기존 기능과 다른 사람의 변경을 보존하고 공통 계약 변경은 담당자와 먼저 조율해.

01. #8의 이력 API를 붙인 상태에서 b1c57bc의 실행기 제안을 검토하고 본인 브랜치에 필요한 변경만 옮겨. 목표·비교과 공란, 잘못된 CSV 행 수정, 취소 시 0건, 승인·새로고침·중복 차단을 서버 재조회로 확인해.
02. 2027-1 과목 및 활동을 편집하고 재접속해. 2026-2의 개설 미확인 표시 유지, 잘못된 학기 거절을 검증해.
03. frontend/src/approval/RecommendationWorkspace.tsx의 기본 loadDemoRecommendations 경로를 우영과 협의해 실제 학생 요청으로 연결해. #8 recommendations-api.patch는 제안이므로 계약을 먼저 대조해. 미리보기와 취소는 쓰기 0회, 승인 1회, 학생 변경·지연 응답 무효, 409 후 재조회·재승인을 검증해.
04. frontend/e2e/week2.mjs의 W2-P2-GRADUATION-REMAINING, W2-P3-EXCEPTION-DETAIL, W2-P3-AI-FAILURE를 실제 화면 단언으로 교체해. CSV 승인 후 미이수·잔여, 예외 사유·출처, 엔진 오류 때 규칙 후보 유지를 검증해. 조건이 빠지면 실패 사유를 기록해. 기존 PDF→풀이→재시작 결과 복원도 포함해.
frontend에서 npm run verify 후 npm run e2e를 실제 로컬 서버 대상으로 실행하고 데스크톱·모바일 에뮬레이션·실기기를 구분해.

목표 미정 시작, 학생 승인 후 저장, 가상·직접·CSV 입력을 유지해. 기존 1주차 PDF 흐름을 보존하고 원본 학사자료·키·실제 학생 기록은 올리지 마. 다른 사람 작업이 필요한 항목은 합성 표본으로 독립 검증한 범위와 의존 작업 번호를 남겨.

본인 브랜치에서 커밋·push 후 PR에 연결하고 docs/week-02/submissions/gihoon/verification.md에 번호별 변경 경로, 입력·기대·실제, 명령·환경·SHA, 실행 증거와 남은 의존성을 기록해. 구현·자동검사·실행·배포를 구분하고 완료/부분 완료/미완료/확인 불가로 보고해. 실행하지 못한 검사는 이유와 후속 담당을 밝혀줘.
