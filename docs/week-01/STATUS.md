> 재검증 정정(2026-12-15): **SH02~04 완료, SH01/05/06/07 부분완료, SH08~10 미완료**. 추가 요구조건5개 실패. [실제 결과와 보완 지시](submissions/sunhan/v2/RECHECK.md). 아래 최초 검사 통과만으로 완료 처리하지 않는다.

> 2026-12-15 김선한 구현 갱신: 순수 도메인43개 + 기존 fixture12개 검사 통과. SH02~06 로컬 완료, SH01/07 부분완료, SH08~10 미완료. [제출 요약](submissions/sunhan/v2/IMPLEMENTATION.md). 전체 앱 통합·배포는 여전히 미완료.

> 갱신: draft PR #1 head202277a의 PDF추출·근거검증·주입생성 테스트6개 로컬통과 확인. 서버/실OpenAI/배포는 미검증. 기존 전부미제출 문장은 발행당시 기록이다. Python·모델·예산·PDF정책은 [ADR-001](../decisions/ADR-001-python-openai-pdf.md) 참조.

# v2 현재 상태 — 앱 구현 미완료

revision2 재배정 직후 상태다. 과제문서수정·데이터준비와개발완료를분리한다. 초기코드확인기준1c02dfb. 현재 draft PR1에 Python제품모듈이 제출됐고 통합앱/서버/배포는 아직 없다. 개인로컬은미신고/확인불가.

| 영역 | 준비자료 | 구현 | 자동검사 | 실제앱/배포실행 | 통합 |
|---|---|---|---|---|---|
| 김선한도메인 | 합성 규칙·가상자료 | 스키마/조회/학점/점검/포인트/today/seed 구현 | 도메인43개+fixture12개 통과 | 로컬 도메인 실행; 앱/배포 미실행 | 미완료 |
| 김재겸서버/DB | 계약초안있음 | 미제출 | 없음 | 미실행 | 미완료 |
| 김우영퀴즈/3D | 기존Figma·독립데모참고 | 통합코드미제출 | 없음 | 미실행 | 미완료 |
| 김원광PDF/AI | 참조정답/PDF있음 | PR1 추출/검증·어댑터 일부구현 | 로컬6개통과,의존고정버전재현대기 | 실OpenAI미검증 | 미완료 |
| 신기훈앱/로드맵/입력 | 과제/계약초안있음 | PR2 실행골격 제출; 로드맵/today는 placeholder | 작성자14개 보고; 이번 검수 독립재실행 안함 | 본 검수 미실행 | 미완료 |

**전체앱 시연: 현재불가. main에문서가있어도앱배포완료아님.** [v2 전체계획](THREE_WEEK_PLAN.md),[기존평가정정](REVISION.md).

## 작업별 추적

| 작업ID | 담당 | 구현상태 | 근거·다음동작 |
|---|---|---|---|
| W1R2-SH-01 | 김선한 | 부분완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-01.md) |
| W1R2-SH-02 | 김선한 | 완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-02.md) |
| W1R2-SH-03 | 김선한 | 완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-03.md) |
| W1R2-SH-04 | 김선한 | 완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-04.md) |
| W1R2-SH-05 | 김선한 | 부분완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-05.md) |
| W1R2-SH-06 | 김선한 | 부분완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-06.md) |
| W1R2-SH-07 | 김선한 | 부분완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-07.md) |
| W1R2-SH-08 | 김선한 | 미완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-08.md) |
| W1R2-SH-09 | 김선한 | 미완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-09.md) |
| W1R2-SH-10 | 김선한 | 미완료 | [코드·검사·한계](submissions/sunhan/v2/W1R2-SH-10.md) |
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
