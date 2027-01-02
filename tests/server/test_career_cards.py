"""직업 카드: AI에 보내는 것, 역량마다 준비함·계획함·부족함, 채울 과목과 비교과. 과목은 학교가 공개한 교육과정의 것이거나 합성이고 AI는 가짜다."""
import json
from unittest.mock import patch

from server import db, roadmaps, seed
from server.career_model import create_call
from tests.server.fakes import fake_careers
from tests.server.test_history import change
from tests.server.test_plan_checks import STUDENT, PlanCheckCase, items

COURSE, ACTIVITY = {"credits": 3, "category": "major_elective"}, {"type": "contest", "term": "2026-2"}


def taken(title, status="completed", term="2026-1", code="SYN-TAKEN"):
    """이력의 과목. 코드가 달라도 이름이 같으면 같은 과목이다."""
    return {**COURSE, "term": term, "courseCode": code, "title": title, "status": status}


def program(pid, title, closes=None, **extra):
    return {"id": pid, "title": title, "organizer": "합성 기관", "eligibility": "unknown", "tags": [], "points": None,
            "application": closes and {"opensAt": "2026-12-01T00:00:00+09:00", "closesAt": closes},
            "source": {"kind": "official", "label": "합성 공고", "url": f"https://example.invalid/{pid}", "checkedOn": "2026-12-15"}, **extra}


class CareerCardCase(PlanCheckCase):
    """needs에 [(역량, [과목·활동·공고의 이름이나 번호])]를 적어 두면, 가짜 AI가 보낸 목록에서 그 이름의 번호를 찾아 답한다."""
    PROGRAMS = [program("P-OPEN", "합성 자료 캠프", "2027-01-31T18:00:00+09:00"), program("P-CLOSED", "합성 마감 캠프", "2026-12-10T18:00:00+09:00")]

    def setUp(self):
        self.sent, self.needs, self.titles = [], [("합성 역량", [])], ["데이터 사이언티스트"]

        def call(payload):
            self.sent.append(payload)
            known = {**{fact["text"].split(" · ")[0]: fact["id"] for fact in payload["facts"]},
                     **{title: key for key, title in (row.split("|", 1) for row in [*payload["courses"], *payload["programs"]])}}
            reply = fake_careers(payload)
            [card] = json.loads(reply["text"])["careers"]
            needs = [{"ability": ability, "ids": [known.get(name, name) for name in names]} for ability, names in self.needs]
            return {**reply, "text": json.dumps({"careers": [{**card, "title": title, "needs": needs} for title in self.titles]}, ensure_ascii=False)}
        self.career_call = call
        listing = patch("server.program_catalog.listing", lambda conn: self.PROGRAMS)
        listing.start()
        self.addCleanup(listing.stop)
        super().setUp()

    def save(self, *courses, activities=(), goal="데이터 분석", **extra):
        version = self.ok(self.client.get("/api/history"))["version"]
        return self.ok(self.client.patch("/api/history", json=change(version, courses, activities, **{"goal": goal, **extra})))

    def ask(self):
        return self.client.post("/api/careers", json={"studentId": STUDENT, "expectedHistoryVersion": self.ok(self.client.get("/api/history"))["version"]})

    def cards(self, *needs):
        """이 역량들로 답을 받아 첫 카드의 {역량: 카드 안의 모양}을 돌려준다."""
        self.needs = needs
        return self.read(self.ok(self.ask()))

    def also_listed(self, *extra):
        """학교 과목 목록에 합성 과목을 더한다. extra는 [(이름, 바꿀 값)]이다."""
        real = roadmaps.catalog

        def listed(conn, scope, on):
            found = real(conn, scope, on)
            blank = {**found["courses"][0], "category": "major_elective", "trackSlots": [1], "tracks": {}, "offerings": []}
            return {**found, "courses": [*({**blank, "courseId": f"SYN-X{n}", "title": title, **more} for n, (title, more) in enumerate(extra)), *found["courses"]]}
        return patch("server.roadmaps.catalog", listed)

    def read(self, result=None):
        result = result or self.ok(self.client.get("/api/careers"))
        self.assertEqual("ready", result["status"])
        return {need["ability"]: need for need in result["careers"][0]["needs"]}


class RequestTests(CareerCardCase):
    def test_only_names_of_what_the_student_could_take_are_sent(self):
        self.save(taken("합성 자료 개론"), taken("컴퓨터구조", code="SYN-MOVED"), taken("운영체제", "failed", code="SYN-FAILED"), taken("알고리즘", "registered", "2026-2", "SYN-NOW"), interests=["인공지능"])
        self.ok(self.client.post("/api/custom-courses", json={"studentId": STUDENT, "title": "직접 적은 실습", "credits": 3, "category": "major_elective", "trackSlot": 1}), 201)
        self.cards(("합성 역량", []))
        [sent] = self.sent
        self.assertEqual({"facts", "tracks", "courses", "programs"}, set(sent))
        self.assertEqual(["모바일소프트웨어트랙", "빅데이터트랙"], [track["name"] for track in sent["tracks"]])
        self.assertTrue(all(set(track) == {"name", "jobs", "skills"} for track in sent["tracks"]))
        names = [row.split("|", 1)[1] for row in sent["courses"]]
        self.assertIn("데이터베이스", names)
        self.assertIn("데이터마이닝", names)  # 계획에 있는 과목도 보낸다. 상태는 서버가 안다.
        self.assertFalse({"컴퓨터구조", "알고리즘"} & set(names))  # 이수하거나 수강 중인 과목은 이미 facts에 있다.
        self.assertNotIn("직접 적은 실습", names)
        self.assertIn("운영체제", names)  # 미이수한 과목은 다시 들을 수 있다.
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual([f"C{n}" for n in range(1, len(names) + 1)], [row.split("|")[0] for row in sent["courses"]])
        self.assertEqual(["P1|합성 자료 캠프"], sent["programs"])  # 마감한 공고는 보내지 않는다.
        text = json.dumps(sent, ensure_ascii=False)
        for hidden in (STUDENT, "2027-2", "2028-1", "학점", "SYN-TAKEN", self.roadmap["roadmapId"]):
            self.assertNotIn(hidden, text)

    def test_general_courses_are_sent_only_when_their_name_meets_the_goal_or_a_basic_skill(self):
        self.save()
        with self.also_listed(*((title, {"category": "liberal_elective", "trackSlots": []}) for title in ("합성 체육", "합성 글쓰기", "데이터의 합성", "데이터 글쓰기 합성"))):
            found = self.cards(("합성 역량", ["합성 글쓰기"]))["합성 역량"]
        names = [row.split("|", 1)[1] for row in self.sent[0]["courses"]]
        self.assertEqual(["데이터 글쓰기 합성", "데이터의 합성", "합성 글쓰기"], [name for name in names if "합성" in name])
        self.assertEqual([("general", "liberal_elective")], [(c["kind"], c["category"]) for c in found["courses"]])

    def test_the_largest_request_still_fits(self):
        long = "가" * 190
        self.save(*(taken(f"{n}{long}", code=f"SYN-{n}") for n in range(60)), activities=[{**ACTIVITY, "title": f"{n}{long}", "summary": long * 2} for n in range(60)],
                  goal=long, interests=["나" * 99 + str(n) for n in range(10)])
        self.PROGRAMS = [program(f"P{n}", f"{'다' * 180}{n}") for n in range(30)]
        many = [(f"{kind}{n} {'라' * 16}", {"category": category, "trackSlots": slots}) for kind, category, slots in (("전공", "major_elective", [1]), ("글쓰기", "liberal_elective", [])) for n in range(100)]
        with self.also_listed(*many):
            self.cards(("합성 역량", []))
        self.assertEqual((86, 10), tuple(len(self.sent[0][key]) for key in ("courses", "programs")))
        with patch("server.openai_json.urlopen", side_effect=OSError) as http, self.assertRaises(Exception) as error:
            create_call(self.settings.policy)(self.sent[0])
        self.assertEqual((1, "CAREER_MODEL_UNAVAILABLE"), (http.call_count, error.exception.code))  # 크기 검사를 지나 실제로 보내려고 했다.

    def test_a_finished_course_that_did_not_fit_in_the_facts_can_still_be_evidence(self):
        self.save(taken("운영체제", term="2023-1", code="SYN-OLD"), *(taken(f"합성 과목 {n}", code=f"SYN-{n}") for n in range(20)))
        found = self.cards(("체제 이해", ["운영체제"]))["체제 이해"]
        self.assertNotIn("운영체제", str(self.sent[0]["facts"]))
        self.assertEqual(("ready", [("운영체제", "2023-1")]), (found["state"], [(e["title"], e["term"]) for e in found["evidence"]]))

    def test_a_student_without_official_tracks_gets_cards_too(self):
        self.client = self.session()
        saved = self.ok(self.client.patch("/api/history", json=change(0, goal="정치")))
        result = self.ok(self.client.post("/api/careers", json={"studentId": saved["studentId"], "expectedHistoryVersion": 1}))
        self.assertEqual([], self.sent[0]["tracks"])
        self.assertEqual([], result["trackGuide"]["tracks"])
        self.assertEqual("missing", result["careers"][0]["needs"][0]["state"])

    def test_changing_a_track_asks_for_a_new_answer(self):
        self.save()
        self.cards(("합성 역량", []))
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            row = json.loads(conn.execute("SELECT record_json FROM students WHERE student_id = ?", (STUDENT,)).fetchone()["record_json"])
            seed.make_upsert(conn)("students", "studentId", {**row, "secondaryTrackCode": "V024"})
        self.assertEqual("not_generated", self.ok(self.client.get("/api/careers"))["status"])


class StateTests(CareerCardCase):
    def test_each_ability_is_ready_planned_or_missing_with_its_evidence(self):
        self.save(taken("컴퓨터구조"), taken("운영체제", "registered", "2026-2", "SYN-NOW"), taken("컴파일러", "failed", code="SYN-FAILED"), activities=[{**ACTIVITY, "title": "합성 경진대회"}])
        found = self.cards(("기계 이해", ["컴퓨터구조"]), ("체제 이해", ["운영체제", "데이터마이닝"]), ("실제 자료 다루기", ["데이터베이스", "합성 경진대회"]), ("번역기 만들기", ["컴파일러", "데이터베이스", "웹프로그래밍", "합성 자료 캠프"]))
        self.assertEqual(["ready", "planned", "ready", "missing"], [need["state"] for need in found.values()])
        self.assertEqual([{"kind": "course", "title": "컴퓨터구조", "term": "2026-1", "state": "completed"}], found["기계 이해"]["evidence"])
        self.assertEqual([("운영체제", "2026-2", "registered"), ("데이터마이닝", "2028-1", "planned")], [(e["title"], e["term"], e["state"]) for e in found["체제 이해"]["evidence"]])
        self.assertEqual([{"kind": "activity", "title": "합성 경진대회", "term": "2026-2", "state": "completed"}], found["실제 자료 다루기"]["evidence"])
        gap = found["번역기 만들기"]
        self.assertEqual([], gap["evidence"])
        self.assertEqual(["컴파일러", "데이터베이스"], [course["title"] for course in gap["courses"]])  # 미이수한 과목도 채울 수 있고, AI가 적은 순서로 두 개까지다.
        self.assertEqual(["P-OPEN"], [p["id"] for p in gap["programs"]])
        self.assertEqual([[]] * 6, [found[ability][key] for ability in ("기계 이해", "체제 이해", "실제 자료 다루기") for key in ("courses", "programs")])  # 부족할 때만 채울 것을 적는다.

    def test_taking_a_finished_course_again_keeps_it_as_evidence(self):
        self.save(taken("컴퓨터구조", "registered", "2026-2", "SYN-AGAIN"), taken("컴퓨터구조", code="SYN-FIRST"))
        found = self.cards(("기계 이해", ["컴퓨터구조"]))["기계 이해"]
        self.assertEqual(("ready", ["2026-1"]), (found["state"], [e["term"] for e in found["evidence"]]))

    def test_editing_the_plan_changes_the_state_without_asking_again(self):
        self.save()
        need = ("체제 이해", ["운영체제"])
        self.assertEqual("missing", self.cards(need)["체제 이해"]["state"])
        code = next(c["courseId"] for c in self.ok(self.client.get("/api/courses")) if c["title"] == "운영체제")
        saved = self.ok(self.client.patch(self.url, json={"expectedVersion": self.roadmap["version"], "items": items(f"{code}@2027-1")}))
        self.assertEqual([("운영체제", "2027-1", "planned")], [(e["title"], e["term"], e["state"]) for e in self.read()["체제 이해"]["evidence"]])
        self.ok(self.client.put("/api/progress", json={"studentId": STUDENT, "key": saved["items"][0]["itemId"], "state": "failed"}))  # 수강신청에 실패했다.
        again = self.read()["체제 이해"]
        self.assertEqual(("missing", ["운영체제"]), (again["state"], [c["title"] for c in again["courses"]]))
        self.assertEqual(1, len(self.sent))

    def test_a_course_is_recognised_by_its_code_or_by_its_name(self):
        codes = {c["title"]: c["courseId"] for c in reversed(self.ok(self.client.get("/api/courses")))}
        own = self.ok(self.client.post("/api/custom-courses", json={"studentId": STUDENT, "title": "데이터베이스", "credits": 3, "category": "major_elective", "trackSlot": 2}), 201)
        self.ok(self.client.patch(self.url, json={"expectedVersion": self.roadmap["version"], "items": items(f"{own['courseId']}@2027-1")}))
        self.save(taken("예전 이름", code=codes["운영체제"]))
        found = self.cards(("체제 이해", ["운영체제"]), ("자료 저장", ["데이터베이스"]))
        self.assertEqual(["ready", "planned"], [need["state"] for need in found.values()])

    def test_the_same_thing_is_written_once(self):
        code = next(c["courseId"] for c in self.ok(self.client.get("/api/courses")) if c["title"] == "운영체제")
        self.ok(self.client.patch(self.url, json={"expectedVersion": self.roadmap["version"], "items": items(f"{code}@2027-1")}))
        self.save(taken("운영체제", "failed", code="SYN-FAILED"))
        self.PROGRAMS = [program("P-OPEN", "합성 자료 캠프"), program("P-MORE", "합성 둘째 캠프")]
        found = self.cards(("다시 듣는 과목", ["F2", "운영체제"]), ("채울 것", ["데이터베이스", "데이터베이스", "알고리즘", "합성 둘째 캠프", "합성 자료 캠프"]))
        self.assertEqual([("운영체제", "2027-1")], [(e["title"], e["term"]) for e in found["다시 듣는 과목"]["evidence"]])
        self.assertEqual((["데이터베이스", "알고리즘"], ["합성 둘째 캠프"]), tuple([row["title"] for row in found["채울 것"][key]] for key in ("courses", "programs")))

    def test_programs_count_as_planned_or_done_and_disappear_when_they_close(self):
        self.save()
        need = ("자료 모으기", ["합성 자료 캠프"])
        self.assertEqual(["합성 자료 캠프"], [p["title"] for p in self.cards(need)["자료 모으기"]["programs"]])
        rows = [{key: item[key] for key in ("itemId", "courseId", "term")} for item in self.roadmap["items"]]
        self.ok(self.client.patch(self.url, json={"expectedVersion": self.roadmap["version"], "items": rows, "activities": [{"kind": "program", "title": "합성 자료 캠프", "term": "2027-1"}]}))
        found = self.read()["자료 모으기"]
        self.assertEqual(("planned", [{"kind": "activity", "title": "합성 자료 캠프", "term": "2027-1", "state": "planned"}]), (found["state"], found["evidence"]))
        self.ok(self.client.patch(self.url, json={"expectedVersion": self.roadmap["version"] + 1, "items": rows, "activities": []}))
        self.PROGRAMS = [program("P-OPEN", "합성 자료 캠프", "2026-12-10T18:00:00+09:00")]
        found = self.read()["자료 모으기"]
        self.assertEqual(("missing", [], []), (found["state"], found["courses"], found["programs"]))
        self.PROGRAMS = []
        self.assertEqual([], self.read()["자료 모으기"]["programs"])

    def test_a_joined_program_is_evidence(self):
        self.PROGRAMS = [program("P-OPEN", "합성 자료 캠프"), program("P-DONE", "합성 지난 캠프")]
        self.save(activities=[{**ACTIVITY, "type": "program", "title": "합성 지난 캠프"}])
        found = self.cards(("자료 모으기", ["합성 지난 캠프"]))["자료 모으기"]
        self.assertEqual(("ready", ["합성 지난 캠프"]), (found["state"], [e["title"] for e in found["evidence"]]))
        self.assertEqual(["P1|합성 자료 캠프"], self.sent[0]["programs"])  # 이미 참여한 비교과는 고를 것으로 보내지 않는다.

    def test_an_activity_the_student_wants_to_practise_more_is_not_evidence(self):
        for level, state in (("needs-practice", "missing"), ("demonstrated", "ready")):
            with self.subTest(level=level):
                self.save(activities=[{**ACTIVITY, "title": "합성 발표", "skill": "presentation", "level": level}])
                self.assertEqual(state, self.cards(("발표", ["F2"]))["발표"]["state"])

    def test_ids_that_were_not_sent_or_cannot_be_experience_are_dropped(self):
        self.save(taken("컴퓨터구조"), goal="컴퓨터구조")
        found = self.cards(("없는 번호", ["C999", "P7", "F99", "아무 말"]), ("목표는 경험이 아니다", ["F1"]), ("컴퓨터  구조", ["컴퓨터구조", "컴퓨터구조"]), ("컴퓨터 구조", ["데이터베이스"]),
                           ("  ", ["컴퓨터구조"]), ("넷째", []), ("다섯째", []))
        self.assertEqual(["없는 번호", "목표는 경험이 아니다", "컴퓨터 구조", "넷째"], list(found))  # 빈 이름과 겹치는 이름을 빼고 네 개까지다.
        self.assertEqual(["missing", "missing", "ready", "missing"], [need["state"] for need in found.values()])
        self.assertEqual(1, len(found["컴퓨터 구조"]["evidence"]))

    def test_a_course_to_fill_the_gap_says_where_it_is_listed(self):
        self.save()
        [course] = self.cards(("자료 저장", ["데이터베이스"]))["자료 저장"]["courses"]
        self.assertEqual(("major", "major_elective", 3, None, "unverified"), tuple(course[key] for key in ("kind", "category", "credits", "term", "offering")))
        self.assertTrue(course["curriculumTerms"])
        self.assertEqual(("official", "2027-01-01"), (course["source"]["kind"], course["source"]["checkedOn"]))
        self.assertIn("교육과정", course["source"]["label"])
        self.assertTrue(course["source"]["url"].startswith("https://www.hansung.ac.kr/"))

    def test_the_latest_timetable_is_shown_when_a_course_has_one(self):
        terms = [{"term": term, "status": "needs_review", "sourceStatus": "official", "sourceUrl": "https://example.invalid/list", "checkedOn": "2026-12-20"} for term in ("2025-2", "2026-2")]
        self.save()
        with self.also_listed(("합성 실습", {}), ("합성  실습", {"offerings": terms})):
            [course] = self.cards(("실습", ["합성  실습"]))["실습"]["courses"]
        self.assertEqual(1, sum("실습" in row and "합성" in row for row in self.sent[0]["courses"]))  # 이름이 같으면 시간표에 나온 과목만 보낸다.
        self.assertEqual(("SYN-X1", "2026-2", "past", "2026-2 과목 목록(확인 필요)"), (course["courseId"], course["term"], course["offering"], course["source"]["label"]))


class AnswerTests(CareerCardCase):
    def test_jobs_point_to_the_official_track_pages(self):
        self.save()
        self.titles = ["데이터 사이언티스트", "합성 직무", "공무원"]
        result = self.ok(self.ask())
        first, second, third = (career["tracks"] for career in result["careers"])
        self.assertEqual(("빅데이터트랙", 2, ["데이터 사이언티스트"]), tuple(first[0][key] for key in ("name", "slot", "jobs")))
        self.assertTrue(first[0]["introUrl"].startswith("https://"))
        self.assertTrue(all(track["slot"] is None for track in first[1:]))
        self.assertEqual(([], 3), (second, len(third)))  # '공무원'을 적은 트랙은 더 많지만 셋까지만 적는다.
        self.assertEqual((["모바일소프트웨어트랙", "빅데이터트랙"], "2027-01-01"), ([t["name"] for t in result["trackGuide"]["tracks"]], result["trackGuide"]["checkedOn"]))
        self.assertEqual(db.iso(self.clock()), result["madeAt"])

    def test_an_unfounded_or_repeated_job_is_left_out_and_a_long_text_is_cut(self):
        self.save()
        usual = self.career_call

        def call(payload):
            reply = usual(payload)
            [card] = json.loads(reply["text"])["careers"]
            cards = [{**card, "title": "근거 없는 직무", "evidenceIds": ["F999"]}, {**card, "title": "UX 기획자", "evidenceIds": ["F1", "F999", "F1", "C1"], "description": "가 " * 200, "portfolio": "example@example.invalid에 낼 보고서"},
                     {**card, "title": "ux 기획자", "nextStep": "둘째"}]
            return {**reply, "text": json.dumps({"careers": cards}, ensure_ascii=False)}
        self.career_call = call
        cookie = self.client.cookies["trackfit_session"]
        self.shutdown()
        self.boot()
        self.client = self.guest()
        self.client.cookies.set("trackfit_session", cookie)
        [career] = self.ok(self.ask())["careers"]
        self.assertEqual(("career-1", "UX 기획자", ["F1"], ("가 " * 90)), tuple(career[key] for key in ("id", "title", "evidenceIds", "description")))
        self.assertEqual("[연락처 생략] 낼 보고서", career["portfolio"])

    def test_nothing_is_read_for_the_card_before_the_student_asks(self):
        self.save()
        before = self.dump()
        result = self.ok(self.client.get("/api/careers"))
        self.assertEqual(("not_generated", [], None, []), (result["status"], result["careers"], result["madeAt"], self.sent))
        self.assertEqual(before, self.dump())
