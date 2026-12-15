# v2 현재 상태 — 1주차 통합검사 후 수정 필요

2026-12-15. 원광·기훈·재겸 제출을 합친 제품 코드 `ae5f296`을 독립 검사했다. [검수 결과·30개 판정·AI 수정 지시](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>). [실행 로그](integration-review-20261215/README.md).

143개 자동검사는 통과했으나 실제 어댑터 계약4개가 실패했다. 실제 HTTP/DB/PDF·fake 모델 흐름은 부분통합됐고, 실제 모델·브라우저 전체 흐름·HTTPS 배포는 미완료다. 감사 브랜치의 제품 코드를 main에 병합한 것은 아니다.

| 담당 | 제출/검증 상태 | 남은 핵심 |
|---|---|---|
| 김원광 | PR1, 고정pypdf6.6.0 엔진6+fixture12 통과 | 실제 factory/metadata·정책·혼합PDF·OCR/근거질문·배포 |
| 신기훈 | PR2, Node24 테스트14/type/build/routes 통과 | 6업무 화면 placeholder, 공통client/세션/실제기능/E2E |
| 김재겸 | PR3, 서버55·실제HTTP/SQLite/PDF/재시작 통과 | 실제어댑터·UI·프런트포함CI·HTTPS배포·운영인수 |
| 김선한 | 개인브랜치 수정 구현, 이번 도메인56 재통과 | 기존 계약/실DB·UI/E2E/배포 과제 판정은 별도. 아래 기존 기록 동기화 |
| 김우영 | GitHub 구현제출 확인 안 됨; 이번 상세 검수대상 아님 | 개인PC 진행은 확인불가, 기존 담당 책임 유지 |

**전체 앱 최종 통과·시연 가능 여부: 불가.** API fake-model 시연과 전체 앱 실 AI/클릭 시연을 구분한다.

## 작업별 판정

원광·기훈·재겸30개는 이번 독립검사, 선한10개는 기존 제출 판정의 동기화(새 완료 승계 아님), 우영10개는 이전 발행 상태 유지다.

| 작업ID | 담당 | 판정 | 근거 |
|---|---|---|---|
| W1R2-SH-01 | 김선한 | 부분완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-02 | 김선한 | 완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-03 | 김선한 | 완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-04 | 김선한 | 완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-05 | 김선한 | 완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-06 | 김선한 | 완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-07 | 김선한 | 부분완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-08 | 김선한 | 미완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-09 | 김선한 | 미완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-SH-10 | 김선한 | 미완료 | [선한 기존 제출](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/05c64aff1630b12f02c2a7890bd96de57a1c0d7d/docs/week-01/submissions/sunhan/v2/FIX.md) |
| W1R2-JG-01 | 김재겸 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-02 | 김재겸 | 완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-03 | 김재겸 | 완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-04 | 김재겸 | 완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-05 | 김재겸 | 완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-06 | 김재겸 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-07 | 김재겸 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-08 | 김재겸 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-09 | 김재겸 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-JG-10 | 김재겸 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WY-01 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-02 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-03 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-04 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-05 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-06 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-07 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-08 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-09 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WY-10 | 김우영 | 미완료 | [기존 과제](assignments/wooyoung.md) |
| W1R2-WG-01 | 김원광 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-02 | 김원광 | 완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-03 | 김원광 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-04 | 김원광 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-05 | 김원광 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-06 | 김원광 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-07 | 김원광 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-08 | 김원광 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-09 | 김원광 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-WG-10 | 김원광 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-01 | 신기훈 | 부분완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-02 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-03 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-04 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-05 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-06 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-07 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-08 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-09 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
| W1R2-GH-10 | 신기훈 | 미완료 | [통합검수](<../../숙제검사-미완료항목/1주차 숙제검사후 수정할것.md>) |
