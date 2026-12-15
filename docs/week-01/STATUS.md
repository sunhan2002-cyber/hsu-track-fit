> 갱신: draft PR #1 head202277a의 PDF추출·근거검증·주입생성 테스트6개 로컬통과 확인. 서버/실OpenAI/배포는 미검증. 기존 전부미제출 문장은 발행당시 기록이다. Python·모델·예산·PDF정책은 [ADR-001](../decisions/ADR-001-python-openai-pdf.md) 참조.

# v2 현재 상태 — 앱 구현 미완료

revision2 재배정 직후 상태다. 과제문서수정·데이터준비와개발완료를분리한다. 초기코드확인기준1c02dfb. 현재 draft PR1에 Python제품모듈이 제출됐고 통합앱/서버/배포는 아직 없다. 개인로컬은미신고/확인불가.

| 영역 | 준비자료 | 구현 | 자동검사 | 실제앱/배포실행 | 통합 |
|---|---|---|---|---|---|
| 김선한도메인 | 가상자료/PDF있음 | 미제출 | fixture12개만통과,도메인검사없음 | 미실행 | 미완료 |
| 김재겸서버/DB | 계약초안있음 | 미제출 | 없음 | 미실행 | 미완료 |
| 김우영퀴즈/3D | 기존Figma·독립데모참고 | 통합코드미제출 | 없음 | 미실행 | 미완료 |
| 김원광PDF/AI | 참조정답/PDF있음 | PR1 추출/검증·어댑터 일부구현 | 로컬6개통과,의존고정버전재현대기 | 실OpenAI미검증 | 미완료 |
| 신기훈앱/로드맵/입력 | 과제/계약초안있음 | 미제출 | 없음 | 미실행 | 미완료 |

**전체앱 시연: 현재불가. main에문서가있어도앱배포완료아님.** [v2 전체계획](THREE_WEEK_PLAN.md),[기존평가정정](REVISION.md).

## 작업별 추적

| 작업ID | 담당 | 구현상태 | 근거·다음동작 |
|---|---|---|---|
| W1R2-SH-01 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-02 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-03 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-04 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-05 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-06 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-07 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-08 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-09 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-SH-10 | 김선한 | 미완료(구현미제출) | [지시서](assignments/sunhan.md),실제구현·검사·연결필요 |
| W1R2-JG-01 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-02 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-03 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-04 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-05 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-06 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-07 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-08 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-09 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-JG-10 | 김재겸 | 미완료(구현미제출) | [지시서](assignments/jaegyeom.md),실제구현·검사·연결필요 |
| W1R2-WY-01 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-02 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-03 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-04 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-05 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-06 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-07 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-08 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-09 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WY-10 | 김우영 | 미완료(구현미제출) | [지시서](assignments/wooyoung.md),실제구현·검사·연결필요 |
| W1R2-WG-01 | 김원광 | 부분완료(PR1 로컬구현·검사,연결미완료) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-02 | 김원광 | 부분완료(PR1 로컬구현·검사,연결미완료) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-03 | 김원광 | 부분완료(PR1 로컬구현·검사,연결미완료) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-04 | 김원광 | 부분완료(PR1 로컬구현·검사,연결미완료) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-05 | 김원광 | 부분완료(PR1 로컬구현·검사,연결미완료) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-06 | 김원광 | 부분완료(PR1 로컬구현·검사,연결미완료) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-07 | 김원광 | 부분완료(PR1 로컬구현·검사,연결미완료) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-08 | 김원광 | 미완료(구현미제출) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-09 | 김원광 | 미완료(구현미제출) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-WG-10 | 김원광 | 미완료(구현미제출) | [지시서](assignments/wongwang.md),실제구현·검사·연결필요 |
| W1R2-GH-01 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-02 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-03 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-04 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-05 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-06 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-07 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-08 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-09 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
| W1R2-GH-10 | 신기훈 | 미완료(구현미제출) | [지시서](assignments/gihoon.md),실제구현·검사·연결필요 |
