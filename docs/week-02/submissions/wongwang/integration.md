# 추천 엔진 연결 실행 결과

본인 브랜치에 origin/w2/jaegyeom/integration을 정상 merge해 기존 서버·화면을 소비했다. 타 담당 원본 브랜치와 공통 계약 파일은 수정하지 않았다.

## 실행

- Python 3.12, `python -X utf8 -m unittest discover -s tests/week2 -v`: 순수 엔진과 실제 SQLite/FastAPI 연결 검증.
- `npm.cmd test -- src/features/recommendations/recommendations.test.tsx src/approval/approval.test.tsx`: 2파일 33검사 통과. 기존 화면의 DOM 검사이며 실제 브라우저 관찰은 아니다.
- `npm.cmd run build`: TypeScript 및 Vite 빌드 통과.
- `gh auth status`: 기존 토큰 invalid. draft PR 생성은 이 인증으로 불가하며 Git push와 별개다.

## 연결된 동작

`trackfit_courses.server_adapter.create_course_engine(db_path)`를 기존 create_app(course_engine=...)에 주입한다. `python -m uvicorn trackfit_courses.app:app`로 원광 엔진 연결 앱을 실행할 수 있다. 어댑터는 기존 DB에서 분반별 objective를 읽어 사용한다. 과거 자료를 다음 학기 확정으로 승격하지 않는다.

검사에서 SYN-STU-02 추천 API의 engineStatus=ready, 전공/교양 후보 존재, 발표 목표 태그 확인, 조회 DB 무변경, 기존 offerings API로 원문 조회, 선택한 한 과목만 2027-1 로드맵에 저장, GET 재조회 복원을 확인했다. 모델 호출은 0이다.

ObjectiveIndex(index_path)는 로컬 JSON 파일 저장과 재시작 재사용을 지원한다. 사용 경로는 배포 담당이 지정한다. 단일 writer용이며 여러 worker가 같은 파일을 동시에 수정하는 운영 용도로 쓰지 않는다.

## 남은 조건과 책임

- 공식 수업목표/카탈로그: 지시서상 팀장 PC에 있는 자료다. 현재 공개 합성 목록만으로 공식 원문 정확성·출처를 검증할 수 없다. 인계 후 같은 색인 경로로 검사해야 한다.
- 영역별 순위: 현재 부족 영역 ID=category 합성 검증이다. 선한의 실제 영역/트랙별 매핑 확인과 선호/직무 연계가 남았다.
- AI 설명: 현재는 새 사실 생성을 막기 위해 기존 이유 그대로 반환하는 모의 계약만 허용한다. 유용한 자연어 재서술과 서버 원장 연결은 아직 완료하지 않았다. 실제 유료 호출을 실행하지 않았다.
- UI: 기존 화면 DOM 검사는 통과했으나 실브라우저 원문 근거 열기, 개인화 선택값의 서버 전달, 동일 SHA HTTPS 검증은 미실행이다. source는 목록 출처이며 강의계획서 근거 링크의 공개 계약 합의가 필요하다.
- 담당자별 공개 계약 승인·팀장 판정은 작성하지 않았다. 네 과제는 여전히 부분 완료다. 위 연결 결과가 기존 verification.md의 초기 미연결 상태보다 최신이다.
