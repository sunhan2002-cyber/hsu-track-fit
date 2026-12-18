# 김우영 1주차 v2 제출

[12/18 최신 보완·검증](revision-20261218.md)과 [12/17 재검수 보완](revision-after-review.md). 아래 실행 표는 첫 제출의 기록이다.

- 구현 SHA `eabaf9eeb41446fe85fb95ee58ef7658c1c9ed0d`
- 프런트 기반 [신기훈 PR #2](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/2) (`61a0c246`)
- 서버 검증 기반 [재겸 PR #3](https://github.com/sunhan2002-cyber/hsu-track-fit/pull/3)이 포함된 감사 브랜치 `f4fef3af`
- 구현 파일은 `frontend/src/features/quests/`, `frontend/src/pages/{QuestsPage,ResultsPage}.tsx`, `frontend/src/lab/`에 있다.

## 실행 결과

| 검사 | 환경과 입력 | 실제 결과 |
|---|---|---|
| 프런트 | Windows, Node 24.19.0, npm 11.17.0. `cd frontend && npm ci && npm run verify` | 타입 검사·Vitest 19개·프로덕션 빌드·직접 경로 10개 통과. 실험 코드 별도 번들 |
| 서버 회귀 | 감사 브랜치 소스, Python 3.14.6, `requirements-server-dev.txt` 고정 의존성. `python -m unittest discover -s tests/planning -v`, `python -m unittest discover -s tests/week1 -v`, `python -m unittest discover -s tests/server -t . -v` | 도메인 56개, PDF/fixture 18개, 서버 55개, 총 129개 통과. 이번 로컬 환경에서 Python 3.12 재검증은 미실행 |
| 브라우저/HTTP | Chrome 159.0.8154.59, 360px·1440px, 합성 PDF `structures.pdf`·`testing.pdf` | 실제 업로드와 추출, 잘못된 근거 승인 차단, 수정·승인, 정답·오답 제출, SQLite 기록 2건, 결과 새로고침, 근거 쪽 표시, 과목 필터, 타 소유자 404, 생성 작업 상태·목록 갱신, 편집 후 새로고침, 학생 전환 후 결과 격리·복원 통과 |
| 미러 | Chrome 가상 카메라 장치, 권한 거부 모의 | 영상 트랙 켜기·끄기, 2D 키보드 대체 통과. 실제 웹캠은 확인 불가 |
| 실제 OpenAI / HTTPS | 팀 어댑터와 배포 환경 | 미실행. 로컬 생성 검증에서는 팀 감사용 가짜 모델을 사용했다 |

## 로컬 재현

1. 이 브랜치의 `frontend`에서 `npm ci`와 `npm run verify`를 실행한다.
2. 별도 체크아웃의 `audit/week1-integration-20261215` 서버에서 고정 의존성을 설치한다. `TRACKFIT_DATA_DIR`를 임시 폴더로, `TRACKFIT_FRONTEND_DIST`를 1번의 빌드 폴더 절대 경로로 설정한다.
3. `python -m server.seed`를 실행하고 `python -m uvicorn tools.audit.http_fixture:app --host 127.0.0.1 --port 18077`로 로컬 감사 서버를 시작한다.
4. Chrome에서 `/quests`를 열고 가상 세션을 시작한다. 같은 세션에서 가상 PDF를 `POST /api/documents`로 업로드하고, 추출 완료 뒤 `POST /api/documents/{documentId}/quests`에 `{"pageNumbers":[1]}`를 보낸다. 응답의 jobId를 검수 URL에 넘겨 대기·진행 상태를 확인한다. 생성이 끝나면 목록을 갱신한 뒤 문항을 수정·승인하고 풀이 및 결과를 확인한다.
5. `/lab/3d-mirror`의 카메라 권한 허용과 거부를 각각 시험한다. 가상 장치와 물리 장치는 구분해 기록한다.

## 통합 경계

GH-02 공통 클라이언트·전역 세션이 준비되면 `createQuestApi(request)`와 `QuestScreen`·`ResultsScreen`에 연결한다. 현재 페이지 진입은 기존 서버 쿠키에 연결한 과도기용 어댑터를 사용한다. 문서와 과목 연결은 `/quests?courseId=…&documentId=…`로 전달할 수 있다. 생성 응답의 jobId가 있으면 같은 URL에 jobId를 추가한다. 화면은 해당 문서의 생성 작업 상태를 조회하며 완료 후 목록 갱신 버튼을 제공한다. 검수·풀이·결과 컨트롤러는 김우영 담당이며 업로드·생성 호출은 앱/서버 담당의 경계를 따른다.

- [W1R2-WY-01](W1R2-WY-01.md)
- [W1R2-WY-02](W1R2-WY-02.md)
- [W1R2-WY-03](W1R2-WY-03.md)
- [W1R2-WY-04](W1R2-WY-04.md)
- [W1R2-WY-05](W1R2-WY-05.md)
- [W1R2-WY-06](W1R2-WY-06.md)
- [W1R2-WY-07](W1R2-WY-07.md)
- [W1R2-WY-08](W1R2-WY-08.md)
- [W1R2-WY-09](W1R2-WY-09.md)
- [W1R2-WY-10](W1R2-WY-10.md)
