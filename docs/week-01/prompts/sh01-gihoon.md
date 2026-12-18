# 기훈 AI에게 — SH01 프런트·공통 client·계약 합의 확인

다음 내용을 그대로 전달할 수 있다.

당신은 트랙 fit 신기훈의 앱·공통 client·세션·로드맵·E2E 담당 AI다. 저장소는 https://github.com/sunhan2002-cyber/hsu-track-fit 이다. 이 요청은 W1R2-SH-01 합의 확인이며 기존 기훈 구현 과제를 대체하지 않는다. 3주 목표, 목표직무 null 시작, 학생 승인 후 변경, 가상학생·직접입력·파일입력, OpenAI 서버 호출은 확정이다. 모델·예산·PDF 한도는 ADR-001을 유지한다.

## 목적·현재 상태

12/18 확인한 본인 PR2는 `52a7cb8`, 재겸 PR3은 `0d74bcb`, 선한 통합 검증은 `f9547b64504b45abc38c6460f4c3b2d691b5a266`이다. 실제 로드맵·today 경로는 연결됐고 기술·경로·계약 합의 기록이 남았다. main에는 문서만 있다. 시작 시 fetch/열린 PR/본인 미커밋·기존 범위를 확인하고 더 최신 코드가 있으면 차이를 기록하라.

## 작업 SH01-GH-ACK

1. AGENTS.md, docs/decisions/ADR-001-python-openai-pdf.md, **docs/decisions/ADR-002-sh01-integration-agreement.md**, COMMON.md, 본인 과제·제출·현재 코드를 읽어라. ADR-002는 합의안이며 아직 승인된 정책이 아니다.
2. C01·C03~06과 K01~08을 프런트 관점에서 확인하고 C02는 소비자 영향만 회신하라. React/TS/Vite·Node·manifest/lockfile·공유 CSS/라우트 소유자, 공통 client·세션과 우영 퀴즈 컨트롤러 연결 경계를 확인하라. 서버 DB 구현을 대신 확정하지 마라.
3. frontend/src/api/client.ts, session/sessionApi.ts·SessionProvider.tsx, roadmap/roadmapApi.ts·RoadmapWorkspace.tsx·TodayWorkspace.tsx와 서버 실제 OpenAPI를 대조하라. studentId는 ownerId가 아니며 쿠키는 브라우저 JS에서 읽지 않는다. 새 항목 itemId 생략, 기존 ID 유지, recognitionStatus 전송 금지, 전체 items·expectedVersion 저장을 확인하라.
4. goal=null·불명 학사조건·출처 표식·계획/취득 분리, 학생 승인 전 미저장, 새 version 점검, 충돌409 및 학생전환/늦은 응답 격리, 0학기 평균 null·today 빈 상태 표시를 확인하라. 브라우저에서 학사 계산을 복제하거나 경고를 임의 없애지 마라.
5. 기존 `npm run verify`로 타입·회귀·빌드를 확인할 수 있다. 실제 서버/화면을 실행했다면 명령·SHA·입력·기대·실제를 쓰고, 코드 대조만 했다면 실실행 완료로 쓰지 마라. 필요한 기능 수정은 본인 경계에서 작게 하고 영향 검사를 다시 수행하라.
6. SH09의 팀 E2E 편입·타 PC 교차실행과 SH10의 HTTPS 검수는 별도 과제다. 러너 코드를 읽었다고 이 과제들의 완료를 승계하지 마라. 계약 차이는 ID·선택지·추천·담당 영향으로 제출하고 선한·재겸의 확인이나 팀장 승인을 대신 쓰지 마라.

## 범위·의존

포함: 본인 공통 client/화면의 실제 계약 확인과 최소 수정 제안·회신. 제외: 서버/학사 모듈 재작성, 우영 퀴즈 기능 중복 구현, 독단 스택 변경, main·타인 PR 덮어쓰기. 공유 파일 변경은 관련 담당에게 영향 기록 후 진행하고, 합의가 필요한 부분 외에는 기존 독립 구현을 계속한다.

## 완료 조건·제출

- [docs/week-01/sh01/ACK-TEMPLATE.md](../sh01/ACK-TEMPLATE.md)를 복사해 **docs/week-01/submissions/gihoon/v2/SH01-ACK.md**에 작성한다.
- C01~06·K01~08 모든 행에 적용가능/수정필요/확인불가/해당없음과 이유·파일·SHA 근거가 있어야 한다. 미작성·근거 없는 전부 동의는 미완료다.
- 코드 대조·자동검사·실제 브라우저·미실행을 구분한다. 재겸 확인이 필요한 항목은 담당과 질문을 명시한다.
- 로컬에서 검토 후 본인 브랜치에 commit·push하고 링크를 제출한다. 보고: 변경 내용 / 검증 결과 / 미완료 / 재겸·선한에게 필요한 결정 / 제출 SHA.
- 두 담당의 기술 회신을 선한이 대조하고 팀장 최종 승인 기록을 남긴 뒤 SH01을 최종 판정한다.
