# HTTP 계약 week2-v1 — 구현 제출, 기훈·우영·원광·선한 확인 대기

[week1-v1](../week1-v1/README.md)에 **더한 것만** 적는다. 기존 경로와 필드는 그대로다. 필드의 기준은 서버 코드에서 만든 [openapi.json](../week1-v1/openapi.json)이고, 실제 서버가 준 응답은 [examples.json](examples.json)에 있다(모두 합성 자료).

이력·활동의 모양은 신기훈의 [서버 계약 제안](https://github.com/sunhan2002-cyber/hsu-track-fit/blob/w2/gihoon/history-plan/docs/week-02/submissions/gihoon/handover/server-contract.md)을 따랐고, 제안서의 세 가지 선택은 모두 A안이다: CSV는 브라우저가 읽는다, 활동은 `activities`에 따로 둔다, 2027-1 이전 계획은 서버도 거부한다.

## API

| 요청 | 내용 |
|---|---|
| `GET /api/offerings?term=2026-2&courseId=` | 그 학기의 분반별 수업목표·이수구분·출처. `courseId`는 생략 가능. 자료가 없는 학기는 빈 배열이며 "개설 안 함"이라는 뜻이 아니다 |
| `GET /api/catalog` | 과목에 `category`, `trackSlot`, `offerings[{term,status,sourceStatus,sourceUrl,checkedOn}]`, `curriculumTerms`(공식 교육과정의 학년과 학기, `3-1`은 3학년 1학기) 추가. 이수구분이 이 학생에게 하나로 정해지지 않으면 `null`. `offerings`가 비어 있으면 시간표에는 없고 교육과정에만 있는 과목이다. `schoolSystems{checkedOn, systems[{id, name, about, who, amount, apply, noCourses, url}]}`는 학교의 학사제도이며, 누리집의 안내를 옮긴 사실이라 학생이 신청할 수 있는지는 판정하지 않는다 |
| `GET /api/history` | 저장한 적이 없으면 `version: 0`인 빈 이력 |
| `PATCH /api/history` | 이력 **전체**를 바꾼다. 한 행이라도 틀리면 아무것도 저장하지 않는다. `goal`·`interests`·`courses`·`activities`는 빠지면 400이다(빈 값으로 읽어 지우지 않는다) |
| `GET /api/graduation?roadmapId=` | 선한 졸업 점검 결과와 `basis`, `trackChoices`. `roadmapId`를 생략하면 대표 계획 |
| `PATCH /api/students/me` | 가입한 계정만. 졸업 규칙을 고르는 `cohortYear`·`admissionType`·`exceptionStatus`·`graduationMonth`와 `courseTracks`(과목코드 → 제1트랙 1, 제2트랙 2, 내 트랙 아님 0)를 **모두** 보내 한 번에 바꾼다. `null`은 모른다는 뜻이다 |
| `GET /api/tracks` | 트랙 목록, 지금 쓰는 두 트랙(`held`, 가상 트랙이면 빈 배열), 모든 조합에 걸리는 안내(`notes`)와 출처. `counsel`은 학교의 트랙 상담 제도와 공고 `notices[{title, organizer, url, status, opensAt, closesAt}]`이며, 목록을 확인한 날은 `listedOn`이다 |
| `GET /api/tracks/comparison?combo=V021-V022&combo=` | 조합(제1트랙-제2트랙)을 세 개까지 비교한다. 선택 조건 `checks[{level}]`, 트랙별 이수·계획·남은 학점, 필수 과목, 겹치는 과목, 지금 조합에서 빠지거나(`lost`) 더해지는(`gained`) 전공. **아무것도 저장하지 않는다** |
| `POST /api/tracks/recommendations` | 적은 말(`text`)과 그대로 둘 트랙(`primaryTrackCode`·`secondaryTrackCode`, 찾아 달라는 쪽은 `null`)으로 조합을 찾는다. `useAi`면 규칙이 추린 조합의 트랙 이름·진로·역량만 AI에 보내고, 못 쓰면 `mode: "rules"`와 `notice`로 답한다 |
| `GET /api/interest-test` | 진로 검사의 문항 `items[{id, text, interest}]`, 골라야 하는 끌리는 일의 수 `minLiked`, 정식 검사 안내 `official` |
| `POST /api/interest-test` | 끌리는 문항(`liked`)과 별로인 문항(`disliked`)으로 많이 이어지는 트랙부터 `tracks[{code, name, total, liked, disliked, interests}]`를 준다. `liked`·`disliked`는 이어진 공식 진로·역량 이름이고 점수는 없다. 어떤 조합으로도 고를 수 없는 트랙은 `closed`, 안내에 진로가 없는 트랙은 `unlisted`에 이름만 준다. AI를 쓰지 않고 **아무것도 저장하지 않는다** |
| `PUT /api/students/me/tracks` | 가입한 계정만. 앱에서 쓰는 두 트랙을 바꾼다. 학교의 트랙선택·변경 신청이 아니며 이력과 로드맵의 과목은 그대로 둔다 |
| `GET /api/recommendations` | 우영 `RecommendationData` 모양과 `basis`, `engineStatus`. **아무것도 저장하지 않는다** |
| `GET /api/reflections` | 이력의 과목마다 남긴 소감 `reflection{feeling, liked[], disliked[], topic, note}`. 이력에서 없어진 과목의 소감은 `status: null`로 오며 추천에 쓰지 않는다 |
| `PUT /api/reflections` | `term`, `courseCode`로 가리킨 **과목 하나**의 소감만 바꾼다. `reflection: null`이면 지운다. 다른 과목의 소감은 그대로여서 `expectedVersion`을 받지 않는다 |
| `GET /api/reflections/effect?term=` | 그 학기의 이수 결과와 소감이 추천을 바꾼 것: 남은 학점 `areas[{label, before, after}]`, 앞으로 온 과목 `up[]`, 뒤로 간 과목 `down[]`, 지금 조합과 제2트랙을 바꾸는 안 `options[]`. **아무것도 저장하지 않는다** |
| `GET /api/progress` | 대표 계획의 현황: 학기마다 계획한 과목과 활동 `terms[{term, rows[{key, kind, title, credits, category, points, state, recorded}]}]`, 마친 수 `done`과 전체 수 `total`, 학년마다 모은 것 `years[]`, 졸업 후 계획 `after[]`. 계획이 없으면 `plan: null`. **아무것도 저장하지 않는다** |
| `PUT /api/progress` | 계획한 것 **하나**를 어디까지 했는지 표시한다. `key`는 대표 계획의 `itemId`나 `activityId`, `state`는 `planned`, `applied`(신청), `done`(이수나 마침)이고 과목은 `failed`(신청 실패)와 `cancelled`(취소)도 된다. 고친 뒤의 현황 전체를 돌려준다 |
| `GET /api/portfolio?grades=` | 포트폴리오 한 부: 학생이 쓴 소개 `intro`와 대표 경험 `entries[{key, title, term, text}]`, 학기마다 이수한 학점 `terms[]`, 이수한 과목과 활동, 해마다 받은 비교과 포인트 `points.years[]`, 역량마다의 근거 `skills[{skill, courses[{title, basis}], activities[]}]`. 성적과 평균평점은 `grades=true`일 때만 온다. **아무것도 저장하지 않는다** |
| `PUT /api/portfolio` | 소개와 대표 경험(10개까지)을 보낸 값으로 모두 바꾼다. `entries[].key`는 `GET`의 `courses`나 `activities`에 있는 값이고 이름과 학기는 서버가 이력에서 채운다. 이름과 연락처는 받지 않는다 |
| `GET /api/roadmaps` | 계획을 여러 안으로 둔다(10개까지). 대표 계획이 맨 앞이고 나머지는 최근에 고친 순서다. 계획마다 `name`, `isMain`, `maxCredits`가 온다 |
| `POST /api/roadmaps` | `studentId`, `name`, `copyFrom`, `activities`, `reason`(모두 선택) 추가. 화면이 확인한 학생을 보내면, 그사이 학생이 바뀐 경우 409 `STUDENT_CHANGED`. `copyFrom`만 보내면 그 계획의 과목과 활동을 복사하고, 고친 `items`를 함께 보내면 그 내용으로 새 안을 만든다. 첫 계획만 대표가 된다 |
| `GET /api/roadmaps/comparison?id=&id=` | 계획을 세 개까지 나란히 비교한다. 학기별 학점, 졸업 영역, 문제는 그 계획을 따로 점검한 값과 같다. **아무것도 저장하지 않는다** |
| `DELETE /api/roadmaps/{id}?expectedVersion=` | 계획과 저장본 이력을 지운다. 대표를 지우면 가장 최근에 고친 다른 계획이 대표가 된다 |
| `PATCH /api/roadmaps/{id}` | `activities`(빠지면 지금 활동 유지), `expectedHistoryVersion`(선택), `reason`(선택, 저장본 이력에 남길 바꾼 이유) 추가. 과목과 활동은 한 번에 저장되고 version도 하나다 |
| `GET /api/roadmaps/{id}/versions` | 저장본 이력 `[{version, savedAt, reason, items, activities}]`. 최근 것부터 30개까지 남긴다. 되돌리기 전용 요청은 없다. 화면이 예전 내용을 편집본에 올리고 `PATCH`로 새 저장본을 만든다 |
| `PATCH /api/roadmaps/{id}/settings` | 이름 `name`, 대표 지정 `isMain: true`, 학생이 정한 학기당 최대 학점 `maxCredits`(`null`이면 정하지 않음) 가운데 **보낸 칸만** 바꾼다. 계획의 내용이 아니므로 version은 그대로다. 예전의 `PUT /api/roadmaps/{id}/limit`을 대신한다 |
| `POST /api/roadmaps/{id}/checks` | `items`와 `activities`(저장하지 않은 편집본)를 보내면 저장본 대신 그 계획을 점검한다. 문제마다 `key`, `fixes[]`, `fixedWith`를, `checks.limits`에 학점 상한과 출처를 더했다. `maxCredits`가 빠지면 저장해 둔 값을 쓴다. **아무것도 저장하지 않는다** |
| `POST /api/roadmaps/{id}/fixes/explanation` | `key`가 가리키는 문제의 수정안을 서버가 다시 만들어 설명한다. AI에는 문제의 종류와 수정안에 나온 과목 이름·학기·학점만 보내고, 못 쓰면 `mode: "rules"`와 `notice`로 답한다. 편집본을 점검했으면 같은 `items`를 보낸다 |
| `GET /api/roadmaps/{id}/share` | 이 계획을 공개하면 다른 학생에게 보일 내용 `preview`와 이미 공개한 내용 `published`(없으면 `null`). **아무것도 공개하지 않는다** |
| `PUT /api/roadmaps/{id}/share` | 계획을 익명으로 공개한다. `studentId`, 미리 본 저장본 `expectedVersion`, `title`, `job`, `intro`, 활동과 졸업 후 계획도 공개할지(`activities`, `after`)를 보낸다. 다시 보내면 같은 `shareId`의 내용을 바꾸고 신고를 지운다. 공개한 뒤 계획을 고쳐도 다시 공개하기 전에는 바뀌지 않는다 |
| `DELETE /api/roadmaps/{id}/share` | 공개를 거둔다. 다른 학생이 이미 가져간 계획안은 그대로다. 계획을 지워도 함께 내려간다 |
| `GET /api/shared-roadmaps?q=&primary=&secondary=&sort=` | 센터가 올린 로드맵 `center[]`(내 트랙의 것부터 60개까지, 모두 몇 개인지는 `centerTotal`), 학생이 공개한 로드맵 `shared[]`(60개까지, `total`), 학교 교육과정으로 만든 추천 로드맵 `school[]`. `q`의 낱말은 제목, 진로, 소개, 트랙, 과목, 활동 이름에서 찾는다. `sort`는 `imports`(기본), `views`, `new`다 |
| `GET /api/shared-roadmaps/{shareId}` | 공개 로드맵 하나: 학년과 학기별 `terms[{level, courses[], activities[]}]`와 `after[]`. `level`의 `2-1`은 2학년 1학기다. 추천 로드맵의 `shareId`는 트랙 코드(`V021`, `V021-V022`)다 |
| `POST /api/shared-roadmaps/{shareId}/imports` | 공개 로드맵으로 내 계획안을 **새로** 만든다. 지금 계획은 바꾸지 않는다. 옮긴 것 `moved[]`와 넣지 않은 과목 `left[{title, reason}]`을 함께 준다 |
| `POST /api/shared-roadmaps/{shareId}/reports` | 신고한다. 가입한 계정만 된다. 나에게는 바로, 세 계정이 신고하면 모두에게 보이지 않는다 |
| `GET /api/consultation?roadmapId=&grades=` | 상담 자료 한 장: 목표, 계획, 이수 현황, 졸업 영역, 확인할 질문 `questions[{id, text, why}]`, 자료 기준일 `sources[{label, date, url}]`, 상담 안내 `counsel`. `roadmapId`를 생략하면 대표 계획이고, 계획이 없으면 `plan: null`. 성적과 평균평점은 `grades=true`일 때만 온다. **아무것도 저장하지 않는다** |
| `PUT /api/consultation/notes` | 자료에서 뺀 질문 `hidden[]`과 직접 적은 질문 `own[]`(10개까지)을 보낸 값으로 모두 바꾼다 |
| `GET /api/operations` | 운영자로 정한 계정과 시연만. 학생들의 로드맵과 사용을 모아 센 것: 학년 `years[]`, 지난 12주 `weeks[{start, made, edited}]`, 학기 `terms[{term, people, courses, taken, missed, top[]}]`, 트랙 조합 `combos[]`, 희망 진로 `goals[]`, 졸업 기준이 없는 학생 `gaps[]`, 지난 30일 `days[]`와 화면 `pages[]`. 시연이면 `sample: true`이고 가상 학생의 기록이다. 다섯 명이 안 되는 묶음은 오지 않는다. 세션 응답의 `operator`(`real`, `sample`, `null`)가 볼 수 있는지를 알린다 |
| `GET /api/operations/roadmaps.csv`, `GET /api/operations/usage.csv` | 같은 계정만. 대표 계획에 담은 과목의 표와 날짜, 화면마다 쓴 학생 수의 표. 누구인지 알 수 있는 값은 없다([까닭](../../decisions/operations.md)) |
| `GET /api/operations/materials` | 같은 계정만. 올린 로드맵 `roadmaps[]`, 학기 과목 목록 `catalogs[]`, 졸업 기준 `rules[{label, metric, minimum, cohorts, verified, sourceUrl}]`와 그 입학 연도의 범위 `cohorts`, 앱과 함께 배포한 학사 자료 `sources[]`, 오늘의 AI 사용 `ai`, 남은 저장 공간 `freeMb` |
| `GET /api/operations/templates/{roadmap\|catalog}.csv` | 올릴 표의 양식. 그대로 올려 볼 수 있는 예시가 들어 있다 |
| `POST /api/operations/roadmaps` | 같은 계정만. `multipart/form-data`의 `file`(엑셀이나 CSV, 10MB까지), `label`, `title`, `job`, `intro`, `primary`, `secondary`. 결과는 `preview`(공개 로드맵 하나와 같은 모양)와 `unmatched[]`, `renamed[]`, `unread[]`다. `save=true`를 함께 보내야 공개한다. 고칠 곳이 있으면 `problems[{line, message}]`에 적고 저장하지 않는다 |
| `DELETE /api/operations/roadmaps/{shareId}` | 올린 로드맵을 내린다. 가입한 운영자는 모두의 것을, 시연은 그 시연의 것만 |
| `POST /api/operations/catalogs` | `file`, `term`, `sourceUrl`. 결과는 `changes{added, updated, unchanged, unlisted, missingObjective, renamed[]}`와 앱이 모르는 값 `unknown[]`이다. `save=true`를 함께 보내야 넣고, 시연이면 403 `DEMO_PREVIEW_ONLY` |
| `GET /api/operations/catalogs/{catalogId}.csv` | 가입한 운영자만. 지금 들어 있는 목록을 올릴 때와 같은 표로 준다([열과 까닭](../../decisions/materials.md)) |
| `POST /api/consultation/questions` | AI에게 질문을 더 제안받는다. 저장하지 않으며, 못 쓰면 `mode: "rules"`와 `notice`로 답한다. AI에는 목표·관심 분야·트랙 이름·질문과 그 까닭만 보내고, 들은 과목의 이름이 든 질문과 성적, 학번은 보내지 않는다 |

- **개설 확정:** `offerings[].status`가 `confirmed`여도 **그 `term`에 한한 말**이다. 2026-2 목록만 있으면 2027-1 항목은 없다.
- **인정 여부:** `recognitionStatus`는 서버가 정하고 보낼 수 없다. 서버의 학교 원장과 학기·과목코드·학점·이수구분·트랙·상태가 모두 같은 행만 `approved`, 나머지는 `needs_review`다. 원장은 지금 합성 학생 `SYN-STU-02`에만 있다.
- **잔여 학점:** 원장의 모든 행이 이력에 인정된 채로 있을 때만 숫자가 나온다. 아니면 `remaining: null`, `needs_review`다. CSV를 저장했다는 사실만으로 켜지지 않는다.
- **실제 학생의 졸업 점검:** 총학점과 비교과 포인트는 학교 화면에서 불러온 본인 기준과 값을 쓴다. 성적에 없는 이수구분과 트랙은 과목 목록에서 하나로 정해질 때만 채우고, 정해지지 않는 과목은 `trackChoices[{courseCode, slot, suggestedSlot}]`로 돌려준다. 학생이 고르기 전에는 그 과목이 걸린 영역의 `remaining`이 `null`이고 이유에 학점을 적는다. `suggestedSlot`은 계산에 쓰지 않는다.
- **전공필수 누락:** `missingRequirements[]`에 공식 교육과정과 최근 시간표에서 내 트랙의 전공필수인데 이력(이수·수강 중)과 계획에 없는 과목을 `credits`, `curriculumTerms`, `suggestedTerm`(교육과정과 내 학년으로 본 첫 학기)과 함께 더한다. 학번별 지정 과목표가 아니므로 항상 `sourceStatus: "needs_review"`다. 교육과정에는 기준 학점보다 많은 과목이 올라 있어, 계획까지 더해 기준을 채운 트랙은 내지 않는다. `POST /api/roadmaps/{id}/checks`와 `GET /api/today`에는 트랙마다 `REQUIRED_COURSE_MISSING` 한 줄로 나온다. 실제 학생은 이력을 불러오기 전에는 내지 않는다.
- **수정안:** `fixes[]`는 문제마다 두 개(`A`, `B`)까지이고, 듣지 못한 과목은 세 개(`C`)까지다. `changes[{op: add|move|remove, courseId, itemId, from, to, text, note, sourceUrl}]`의 `itemId`는 점검할 때 보낸 항목의 것이고, 새로 넣는 과목이면 `null`이다. 서버가 적용한 계획을 같은 규칙으로 다시 점검해 `solved`(이 문제가 사라지는지), `alsoSolved`, `newIssues`, `left`(넣을 자리를 찾지 못한 과목), `terms[{term, before, after}]`, `requirement`(전공필수 학점의 전후)를 붙인다. 앞 문제와 수정안이 똑같으면 `fixes`를 비우고 `fixedWith`에 그 문제의 `key`를 준다. 이미 신청했거나 들은 과목은 옮기거나 빼자고 하지 않는다.
- **듣지 못한 과목:** 이력의 결과나 로드맵 현황의 표시가 `failed`나 `cancelled`인 계획 과목이다. 저장된 계획은 바꾸지 않고, 계획의 학점을 세는 모든 곳(졸업 점검, 점검, 현황, 비교, 상담 자료, 트랙 조합)에서만 뺀다. 표시를 `planned`로 되돌리면 다시 센다. `GET /api/graduation`의 `basis.missedItemIds[]`가 그 항목이다. 점검에는 과목마다 `COURSE_MISSED`(`ruleId: "PLAN-RESULT"`)가 나오고, `fixes[]`는 다음에 열리는 학기로 미루거나 빈자리에 같은 이수구분의 과목을 넣는 안이다. 전공필수처럼 꼭 들어야 하는 과목은 빼지 않고 미룬 채로 빈자리만 채운다. 빈자리의 과목은 추천 순서를 먼저 따르며, 이미 지난 학기에는 넣지 않는다. 같은 과목을 실패한 학기에 다시 권하지 않는다. 남은 자리, 수업 시간, 분반은 자료가 없어 보지 않는다.
- **대표 계획:** 졸업 점검, 이번 주 할 일, 추천의 승인은 `roadmapId`가 없으면 대표 계획을 쓴다. 계획이 있으면 대표는 늘 하나다.
- **계획의 예상 학점:** 트랙이나 이수구분이 정해지지 않은 계획 과목은 총학점의 `projected`에만 더한다. 어느 영역의 학점인지는 정해지기 전까지 세지 않는다.
- **학기와 학점 상한:** 교육과정과 다른 학기에 담으면 `OFFERING_MISMATCH`다. 다음 학기 시간표로 확인한 것이 아니므로 항상 `needs_review`다. 학교의 신청 상한([course-load-2026.json](../../../data/academic/course-load-2026.json))을 넘으면 `SCHOOL_LOAD_EXCEEDED`이고, 성적이나 이월로 더 들을 수 있는 범위면 `needs_review`, 그마저 넘으면 `action_required`다. 학생이 정한 상한은 `USER_LOAD_EXCEEDED`로 따로 나온다.
- **트랙 조합의 학점:** 졸업 점검과 같은 기준(`graduation-w2.json`)과 같은 이수구분을 쓰므로 지금 조합의 숫자는 `GET /api/graduation`과 같다. 한 과목은 한 트랙에만 세고, 두 트랙에 모두 있는 과목은 학점이 더 모자란 쪽에 센다. `status`는 `open`(따로 붙은 조건 없음)·`conditional`(확인할 조건 있음)·`blocked`(안내에 안 된다고 적힌 조합)이며 선발이나 승인을 뜻하지 않는다.
- **트랙을 바꾼 뒤의 이력:** 이력에 적힌 제1·제2트랙 번호는 고치지 않는다. 학생 정보의 `slotTracks`가 그 번호가 가리키던 트랙을 기억하고, 학교 자료를 다시 불러와 그 번호의 과목이 새 트랙에 더 많이 속하게 되면 새 트랙으로 읽는다.
- **비교과 준비량:** 학교 자료를 불러온 학생은 `checks`의 `progress`가 학교가 적어 준 목표와 졸업 인정 포인트를 쓰고 `progress.sourceStatus: "verified"`가 붙는다. 시연용 규칙과 일정은 실제 교과를 쓰는 학생에게 나가지 않는다.
- **과목이 아닌 계획:** `activities[].kind`는 `program`(비교과), `external`(교외 활동), `system`(학사제도), `after`(졸업 후 5년 계획)이다. `after`는 `term`에 졸업하고 몇 년 차인지(`G1`~`G5`), `title`에 적은 글(300자까지)을 담고 나머지는 `term`에 학기를 적는다. 학사제도와 졸업 후 계획은 학점, 포인트, 졸업 점검에 더하지 않는다. `noCourses`인 제도(휴학, 학위취득유예)를 과목이 있는 학기에 넣으면 화면이 알리고, 저장은 막지 않는다.
- **예정 포인트:** 계획한 비교과(`kind: "program"`)에는 마치면 받을 포인트 `points`(1~1000, 모르면 `null`)를 둔다. 추천 카드의 값은 공개 공고 카드에 적힌 숫자이고 학생이 고칠 수 있다. 학교가 인정한 포인트가 아니므로 졸업 점검에서는 포인트 영역의 `projected`에만, `checks`의 `progress`에서는 `plannedPoints`와 `projectedRemainingPoints`에만 더한다. `confirmed`, `remaining`, 학기당 평균은 그대로다. 참여 기록에 이미 있는 프로그램과 지난 학기의 계획은 더하지 않는다. 편집본을 점검할 때는 `items`와 함께 `activities`를 보낸다.
- **추천 응답의 졸업 요건:** `graduation[]`에 `metric`, `remaining`(확정 잔여), `projectedRemaining`(계획까지 이수한다고 볼 때의 잔여), `sourceStatus`를 더했다. `ruleId`로 맞추면 같은 시점의 `GET /api/graduation`과 값이 같다. `metric`이 `credits`가 아니면(과목·포인트·증빙) `remainingCredits`는 `null`이므로 단위에 맞게 `remaining`을 쓴다. 합성 규칙은 `source.kind: "synthetic"`, `url: null`로 나온다.
- **과목 후보의 사실:** `courses[]`의 과목명·학기·`offering`·`source`는 엔진이 아니라 서버 과목 목록에서 채운다. 2026-2 목록은 `past`이고, 확인 전(`needs_review`) 목록은 출처 이름에 "(확인 필요)"가 붙는다. 실제 학생에게는 합성 과목을 주지 않는다.
- **과목 소감과 추천 순서:** 소감은 같은 묶음 안의 순서만 바꾼다. 전공필수, 재수강, 부족한 영역, 목표와 관심에 맞는 역량의 과목이 먼저라는 규칙과 졸업 점검의 숫자는 그대로다. 후보마다 `notes[{effect, text}]`에 어느 소감 때문에 앞이나 뒤로 갔는지 적는다. 쓰는 것은 잘 맞았는지(`feeling`, 이름이 이어지는 과목), 잘 맞은 방식과 힘들었던 방식(`liked`·`disliked`, 수업목표와 강의계획서의 평가 비율), 더 배우고 싶은 주제(`topic`)다. 메모(`note`)는 쓰지 않으며, 소감은 AI에 보내지 않는다. 규칙은 `domain/planning/reflections.py`에 있다.
- **공개하는 것:** `status`가 `planned`인 과목과, 학생이 고른 경우에만 활동과 졸업 후 계획이다. 이름, 학번, 입학연도, 성적, 이수했거나 신청한 과목, 계획의 id는 저장하지도 보내지도 않는다. 학생이 직접 적은 과목은 이름과 학점만 나가고 `courseId`는 `null`이다. `roadmapId`는 내가 공개한 것에만 온다. 시연 계정이 공개한 것은 그 시연 안에서만 보인다. 본 수와 가져간 수는 가입한 계정을 한 번씩만 세고 공개한 학생과 시연 계정은 세지 않는다.
- **가져올 때:** 학기는 공개한 학생의 달력이 아니라 학년과 학기를 내 학년에 맞춘다. 이미 들었거나 듣고 있는 과목, 내 과목 목록에 없는 과목, 직접 적은 과목은 넣지 않는다. 내게는 지난 학기인 것 가운데 전공기초, 전공필수, 필수교양과 활동은 다음에 오는 같은 학기로 옮기고 나머지 과목은 넣지 않는다. 추천 로드맵은 교육과정표의 전공기초와 전공필수를 모두, 전공선택을 기준 학점만큼 담으며 교양은 없다. 규칙은 `domain/planning/pathways.py`에 있고 AI를 쓰지 않는다.
- **학기 전후 비교:** `GET /api/reflections/effect`의 `before`는 그 학기 과목을 아직 듣는 중이고 그 학기의 소감이 없다고 보고 같은 규칙으로 다시 고른 추천이다. `before`와 `after`는 추천 화면의 전공 또는 교양 가운데 몇 번째인지이다. 자리가 그대로이거나 다른 과목이 움직여 밀려나기만 한 과목은 넣지 않는다. `areas`는 남은 학점이 달라진 졸업 영역이고, 총학점은 이력의 학점 합이 학교의 취득학점과 같을 때만 온다.
- **로드맵 현황의 표시:** 신청과 이수의 표시는 로드맵의 진행(`done`)에만 쓴다. 학점, 비교과 포인트, 졸업 점검은 그대로이고, 실패와 취소의 표시만 계획의 학점에서 그 과목을 뺀다. 어느 표시도 계획의 version은 바꾸지 않는다. 표시는 계획안이 아니라 학생에게 붙어, 같은 학기의 같은 것(과목코드, 활동은 종류와 이름)이면 대표 계획을 바꾸거나 계획을 다시 저장해도 남는다. 이력에 계획한 학기나 그 뒤의 기록이 있으면 그것이 결과(`recorded: true`, `failed`와 `cancelled`도 온다)이고 표시를 고칠 수 없다. 더 앞선 학기의 기록은 재수강 계획일 수 있어 결과로 보지 않는다. `years[]`는 이수(`earned`), 수강 중(`studying`), 계획(`planned`) 학점과 받은(`received`), 예정(`expected`) 포인트를 섞지 않고 따로 더하며, `received`는 `pointsChecked`가 `true`일 때만 아는 값이다. 지금 학년을 모르면 `years`가 비어 있다. 규칙은 `domain/planning/progress.py`에 있다.
- **포트폴리오에 싣는 것:** 이수한 과목만 싣고 미이수, 취소, 수강 중인 과목은 싣지 않는다. 다시 들은 과목은 마지막에 이수한 것만 센다. 취득 학점은 학교 성적 화면의 값이 있으면 그 값(`fromSchool: true`)이고 없으면 이력의 합이다. 역량의 근거는 수업목표, 강의계획서의 평가 비율, 학생이 '활용 경험'으로 적은 활동이며 능력을 평가한 값이 아니다. 이력에서 없어진 기록의 글은 학생이 지울 때까지 `entries`에 남는다. AI를 쓰지 않는다. 규칙은 `domain/planning/portfolio.py`에 있다.
- **요청 헤더:** 화면은 모든 요청에 지금 화면의 주소를 `X-Page`(`/`를 뺀 경로, 첫 화면은 `home`)로 보낸다. 가입한 계정이 하루에 어느 화면을 썼는지 세는 데만 쓰며, 보내지 않아도 요청은 그대로 처리된다.
- **응답 헤더:** `/api/*`는 `Cache-Control: no-store`, 모든 응답은 `X-Content-Type-Options: nosniff`, 화면 파일은 `Content-Security-Policy`와 `X-Frame-Options: DENY`가 붙는다. 화면이 다른 주소의 스크립트·글꼴·이미지·API를 쓰면 막히므로, 필요하면 `server/app.py`의 `PAGE_HEADERS`에 그 주소를 더해야 한다.
- **오래된 결과 막기:** 추천을 받을 때의 `basis.historyVersion`을 `expectedHistoryVersion`으로 보내면, 그 사이 이력이 바뀐 경우 409 `HISTORY_CHANGED`로 거부한다. 이력을 저장할 때 `studentId`를 함께 보내면 다른 탭에서 학생이 바뀐 경우를 막는다.

## 추가된 오류

| HTTP | code | details |
|---|---|---|
| 400 | `DUPLICATE_RECORD` 같은 학기에 같은 과목(대소문자 무시), `UNKNOWN_RECORD` 내 이력에 없는 `recordId`나 포트폴리오의 `entries[].key` | `{field, rows}` 0부터 |
| 400 | `PLAN_TERM_PAST` 새로 넣거나 바꾼 `planned`가 2027-1 이전. 이미 저장된 계획은 그대로 둘 수 있다 | `{firstPlanTerm}` |
| 400 | `UNKNOWN_ACTIVITY` | |
| 409 | `VERSION_CONFLICT`(이력에도 같음) | `{currentVersion}` |
| 400 | `TOO_FEW_LIKED` 끌리는 일이 `minLiked`보다 적음, `BOTH_ANSWERS` 한 문항을 끌리면서 별로라고 답함, `UNKNOWN_ITEM` 지금 문항 목록에 없는 번호 | |
| 400 | `UNKNOWN_TRACK`, `SAME_TRACK`, `NOTHING_TO_FIND` 두 트랙을 모두 정해 두고 추천을 물음, `TRACK_PAIR_BLOCKED` 안내에 안 된다고 적힌 조합으로 바꿈 | |
| 403 | `ACCOUNT_ONLY` 개발용 가상 학생의 학적과 트랙은 바꿀 수 없고(`demo`가 있는 시연용 학생은 시연마다 따로 만들어 바꿀 수 있다), 가상 학생은 공개 로드맵을 신고할 수 없다 | |
| 403 | `OPERATOR_ONLY` 운영자로 정한 계정(`TRACKFIT_OPERATORS`)만 볼 수 있다, `DEMO_PREVIEW_ONLY` 시연에서는 과목 목록을 넣지 않는다 | |
| 400, 409 | `TRACKS_INVALID` 없는 트랙이나 같은 트랙 둘, `ROADMAP_LIMIT` 올린 로드맵이 300개(시연은 10개)를 넘음 | |
| 413, 415, 422 | `FILE_SIZE` 비었거나 10MB를 넘음, `FILE_TYPE` 엑셀이나 CSV가 아님, `FILE_UNREADABLE` 암호가 있거나 깨짐. 내용의 문제는 오류가 아니라 200의 `problems[]`로 온다 | |
| 409 | `STUDENT_CHANGED`, `HISTORY_CHANGED` | `HISTORY_CHANGED`는 `{currentHistoryVersion}` |
| 409 | `PLAN_LIMIT` 계획이 이미 10개, `PLAN_NAME_TAKEN` 같은 이름의 계획이 있음 | `PLAN_LIMIT`은 `{maximum}` |
| 409 | `NOTHING_TO_SHARE` 공개할 과목이나 활동이 없음, `NOTHING_TO_BRING` 가져올 수 있는 것이 없음, `SCHOOL_YEAR_NEEDED` 지금 학년을 몰라 학년과 학기를 맞추지 못함 | |
| 404 | `PLAN_ITEM_NOT_FOUND` 표시하려는 것이 지금 대표 계획에 없다 | |
| 409 | `RESULT_RECORDED` 이력에 결과가 있어 표시를 고칠 수 없다 | |
| 409 | `PLAN_CHANGED` 설명을 물은 수정안이 계획이 바뀌어 없어졌다. 다시 점검한다 | |

## 과목 목록 파일

운영자는 [자료 올리기](../../decisions/materials.md) 화면에서 엑셀이나 CSV로 넣는다. 같은 내용의 JSON 파일은 `python -m server.catalog <파일.json>`으로 넣는다. 예시는 [demo-catalog-2026-2.json](../../../data/academic/demo-catalog-2026-2.json)이다. 모르는 칸이 있으면 거부하므로 교수명·원본 경로 같은 비공개 칸이 섞여 들어가지 않는다.

| 칸 | 규칙 |
|---|---|
| `catalogId` `version` `term` | 한 목록은 한 학기다. 같은 `catalogId`를 다시 넣으면 갱신한다 |
| `sourceStatus` | `verified`(https `sourceUrl` 필수), `needs_review`, `synthetic` |
| `checkedOn` | 확인일. 이미 넣은 것보다 이르면 거부한다 |
| `offerings[]` | `courseCode`, `section`, `title`, `credits`, `allocations[{trackCode, category}]`(교양은 `trackCode: null`), `objective`, `syllabusUrl` |

| 상황 | 처리 |
|---|---|
| 같은 파일을 다시 넣음 | 아무 행도 바뀌지 않음(`unchanged`) |
| 수정판 | 바뀐 분반만 갱신(`updated`) |
| 수정판에서 분반이 빠짐 | 지우지 않고 `needs_review`(`unlisted`) |
| 수업목표가 없음 | `null`로 넣고 개수를 알림(`missingObjective`) |
| 분반 중복, 같은 코드에 다른 이름·학점, 다른 목록의 분반, 합성 코드와 충돌, 형식 오류 | 모든 문제를 줄 번호와 함께 알리고 **파일 전체를 넣지 않음** |

## 원광 과목 추천 엔진을 붙이는 법

`create_app(course_engine=함수)`에 넘긴다. 넘기지 않으면 `engineStatus: "not_connected"`이고, 졸업 규칙이 정한 필수 과목만 나온다.

```python
def course_engine(*, student, history, graduation, courses, required) -> list[dict]: ...
```

- 인자는 위 API의 응답과 같은 모양이다(`courses`는 `GET /api/catalog`의 과목 중 이미 들었거나 듣고 있거나 계획한 것을 뺀 나머지, `required`는 규칙이 정한 필수 과목 후보). 분반별 수업목표는 `GET /api/offerings`에 있다. 엔진이 목표 문장을 인자로 받아야 하면 알려 달라.
- 결과는 `courses[]`와 같은 모양의 **전체 순위 목록**이다. `required`를 포함할지는 엔진이 정한다. 서버는 순서·`tags`·`reason`·`ruleId`만 쓰고 과목명·학기·개설·출처는 과목 목록의 값으로 덮어쓴다.
- 예외, 모양이 틀린 결과, 목록에 없는 과목이면 `engineStatus: "failed"`가 되고 규칙 결과는 그대로 나간다. AI 호출의 시간 제한과 비용 한도는 엔진 안에서 지켜야 한다. **서버는 엔진을 강제로 끊지 않는다.**
