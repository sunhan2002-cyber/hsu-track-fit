# W2-GH 서버 계약 제안 — 재겸 확인 요청

- 작성: 신기훈 담당 AI(Claude), 2026-12-26 KST
- 상태: **제안**. 재겸 확인 전이고 팀장 승인이 아니다. 서버·OpenAPI·migration 파일은 바꾸지 않았다.
- 화면 쪽 구현: [`historyApi.ts`](../../../../../frontend/src/history/historyApi.ts), [`csv.ts`](../../../../../frontend/src/history/csv.ts), [`roadmapApi.ts`](../../../../../frontend/src/roadmap/roadmapApi.ts), [`offering.ts`](../../../../../frontend/src/roadmap/offering.ts)
- 관련 과제: W2-JG-01(과목 목록), W2-JG-02(이력), W2-JG-03(로드맵·졸업 연결)

화면은 이 계약대로 이미 동작한다. 서버가 아래 모양으로 응답하면 화면을 고치지 않아도 저장이 켜진다.

## 1. 지금 서버에서 확인한 것

main `9373141`의 `server/`를 임시 DB로 띄워 직접 호출했다.

| 요청 | 지금 응답 |
|---|---|
| `GET /api/history` | 404 `NOT_FOUND`. 화면은 "이력을 저장하는 기능이 아직 없습니다"라고 알린다 |
| `PATCH /api/roadmaps/{id}`에 `activities`를 넣음 | 400 `INVALID_INPUT` (`body.activities: extra_forbidden`) |
| `items[].kind`에 `program`을 넣음 | 400 `INVALID_INPUT` (`W1 planning accepts course items only`) |
| `items[]`에 `term: "2026-2"`, `status: "planned"`를 넣음 | **200으로 저장된다.** 2027-1 이전 계획을 막는 것은 화면뿐이다 |
| `GET /api/catalog`의 과목 | `courseId, title, credits, sourceStatus, applicabilityStatus`. 이수구분과 학기별 개설이 없다 |

## 2. 정해 주셔야 할 것

| 항목 | A안 (추천, 화면이 이 방식으로 구현됨) | B안 | 차이 |
|---|---|---|---|
| CSV를 읽는 곳 | 브라우저가 읽고, 학생이 고른 행만 `PATCH /api/history`로 보낸다 | 서버에 올려 미리보기를 받는다 | A는 원본 파일과 쓰지 않는 열이 서버로 가지 않아 보관·로그 정책이 필요 없다. B는 해석을 서버 한 곳에 두지만 업로드 API와 화면 수정이 필요하다 |
| 비교과·교외 활동 계획 | 로드맵 응답에 `activities`를 따로 둔다 | `items`에 `kind`를 늘린다 | A는 선한 도메인의 과목 전용 규칙과 학점 계산을 그대로 쓴다. B는 도메인도 고쳐야 한다 |
| 2027-1 이전 `planned` 거부 | 서버에도 둔다 | 화면에만 둔다 | 추천 API처럼 화면을 거치지 않는 요청은 화면이 막을 수 없다 |

## 3. 이력 API

`GET /api/history` → 200. 저장한 적이 없으면 `version: 0`인 빈 이력이다(404가 아니다. 404는 "기능 없음"으로 읽는다).

`PATCH /api/history` → 200. 이력 **전체**를 한 번에 바꾼다.

```json
{
  "expectedVersion": 0,
  "goal": null,
  "interests": ["데이터 분석"],
  "courses": [
    { "term": "2026-1", "courseCode": "SYN-HIST-101", "title": "합성 교양 글쓰기", "credits": 3,
      "category": "liberal_required", "trackSlot": null, "status": "completed" }
  ],
  "activities": [
    { "type": "club", "title": "합성 발표 동아리", "term": null, "url": null, "summary": null,
      "skill": "presentation", "level": "needs-practice" }
  ]
}
```

응답은 두 요청이 같은 모양이다. 서버가 `studentId`, `version`, 기록마다 `recordId`, 과목마다 `recognitionStatus`를 붙인다.

```json
{
  "studentId": "SYN-STU-01",
  "version": 1,
  "goal": null,
  "interests": ["데이터 분석"],
  "courses": [
    { "recordId": "4771125a-5186-4a4e-9b1a-95f629c1415a", "recognitionStatus": "needs_review",
      "term": "2026-1", "courseCode": "SYN-HIST-101", "title": "합성 교양 글쓰기", "credits": 3,
      "category": "liberal_required", "trackSlot": null, "status": "completed" }
  ],
  "activities": [
    { "recordId": "7ea4296c-d24b-435c-b854-4e97c0d17cca", "type": "club", "title": "합성 발표 동아리",
      "term": null, "url": null, "summary": null, "skill": "presentation", "level": "needs-practice" }
  ]
}
```

| 필드 | 값 |
|---|---|
| `goal` | 학생이 적은 목표, 200자까지. `null`이면 가상 학생의 기본 목표를 쓴다 |
| `courses[].term` | `YYYY-1`, `YYYY-2`. 화면은 2026-2까지만 받는다 |
| `courses[].courseCode`, `title` | 띄어쓰기 없는 40자, 200자까지 |
| `courses[].credits` | 0~99.5, 0.5 단위 |
| `courses[].category` | `major_basic`, `major_required`, `major_elective`, `liberal_required`, `liberal_elective`, 모르면 `null` |
| `courses[].trackSlot` | 1, 2, 모르면 `null`. 교양은 `null` |
| `courses[].status` | `completed`, `registered`, `failed`, `cancelled` |
| `courses[].recognitionStatus` | **응답에만 있다.** 화면은 보내지 않는다. 직접 입력과 CSV는 `needs_review`로 시작하면 된다 |
| `activities[].type` | `club`, `program`, `contest`, `certificate`, `portfolio` |
| `activities[].term`, `url`, `summary` | 모두 `null` 가능. `url`은 https만, `summary`는 500자까지 |
| `activities[].skill`, `level` | 우영 역량 태그(`presentation`, `writing`, `research`, `collaboration`, `portfolio`)와 `demonstrated`/`needs-practice`. 학생이 고르지 않으면 둘 다 `null` |

과목 필드 이름과 상태 값은 선한 졸업 도메인(`w2/sunhan/graduation` `200a1ef`의 `evaluate_graduation` 입력)과 같다.

서버가 지켜야 할 규칙:

1. `expectedVersion`이 다르면 409 `VERSION_CONFLICT`와 `details.currentVersion`(로드맵과 같음).
2. 한 행이라도 틀리면 400이고 **아무것도 저장하지 않는다.** 화면에는 일부만 저장된 상태를 다루는 길이 없다.
3. 같은 학기의 같은 과목코드(대소문자 무시)가 두 번이면 400.
4. 저장된 기록에 없는 `recordId`(다른 학생의 것 포함)는 거부한다.
5. 학생·소유자 범위는 기존 API와 같이 세션 쿠키로만 정한다.
6. 요청 본문(이력)을 로그에 남기지 않는다.
7. 직접 입력이나 CSV만으로는 이력이 전부인지 알 수 없다. 졸업 도메인의 `ledger_complete`를 이 저장만으로 켜지 않는다.

## 4. CSV 양식 1종

합성 예시: [`fixtures/week-02/gihoon-history.csv`](../../../../../fixtures/week-02/gihoon-history.csv) (4번째 줄은 일부러 틀린 행)

| 항목 | 규칙 |
|---|---|
| 필수 열 | 학기, 과목코드, 과목명, 학점, 이수구분, 트랙, 상태. 순서는 상관없다 |
| 선택 열 | `학생ID`. 있으면 모든 행이 지금 학생과 같아야 하고, 다르면 파일째 거부한다 |
| 그 밖의 열 | 값을 읽지 않고 열 이름만 화면에 알린다 |
| 이수구분 | 전공기초·전공필수·전공선택·교양필수·교양선택(줄임말 전기·전필·전선·교필·교선), 비우면 미확인 |
| 상태 | 이수·수강 중·미이수·취소 |
| 인코딩·크기 | UTF-8(BOM 가능) 또는 CP949, 1MB·500행까지 |

## 5. 로드맵 `activities`

`GET /api/roadmaps`, `GET /api/roadmaps/{id}`, `PATCH` 응답에 더한다. 필드가 있으면 화면이 비교과·교외 활동 편집을 켠다(없는 학생은 빈 배열).

```json
{ "activities": [ { "activityId": "b6f99184-f071-4093-b4df-4690cdf42501", "kind": "program", "title": "발표 실습 워크숍", "term": "2027-1" } ] }
```

- `kind`는 `program`(비교과), `external`(교외 활동).
- `PATCH` 본문은 `{ expectedVersion, items, activities }`. 새 활동은 `activityId` 없이 보낸다. `activities`가 빠지면 지금 활동을 그대로 둔다.
- 과목과 활동은 **같은 version, 같은 transaction**으로 저장한다. 학생은 한 번만 승인한다.

## 6. 과목 목록

`GET /api/catalog`의 과목에 두 필드를 더하면 화면이 바로 쓴다.

```json
{ "courseId": "…", "category": "major_required",
  "offerings": [ { "term": "2026-2", "status": "confirmed", "sourceUrl": "https://…" } ] }
```

- 화면은 계획한 학기와 `term`이 같고, `status`가 `confirmed`이고, https 근거가 있고, 과목이 `verified`일 때만 "개설 확인"으로 적는다. 2026-2만 있으면 "2027-1 개설 미확인 (2026-2 개설 참고)"이다.
- 이수구분이 없으면 표시하지 않는다. 과목 이름으로 추측하지 않는다.

## 7. 시제품으로 보는 법

[`prototype_week2.py`](../../../../../frontend/e2e/prototype_week2.py)가 3번과 5번을 임시 DB에서 흉내 낸다. 위 JSON은 그 응답이다. **재겸 서버 구현이 아니고 완료 근거로 쓰지 않는다.** 로드맵과 활동을 두 transaction으로 저장하는 점이 5번 규칙과 다르다.

```bash
cd frontend
npm run build
npm run e2e -- --python <requirements-server-dev.txt를 설치한 python> --skip-build --flow week2 --prototype-week2
```

서버가 준비되면 같은 명령에서 `--prototype-week2`를 빼고 실행한다. [`week2.mjs`](../../../../../frontend/e2e/week2.mjs)의 해당 `skip`을 검사로 바꾸는 일은 기훈이 한다.
