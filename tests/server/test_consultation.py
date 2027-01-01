"""상담 자료 한 장: 담기는 것, 확인할 질문, 학생이 정한 질문, AI 제안. 성적과 계정은 합성이고 과목은 합성이거나 학교가 공개한 교육과정의 것이다."""
import json

from server.errors import ApiError
from tests.server.fakes import fake_assistant
from tests.server.support import STUDENT_1, ServerCase
from tests.server.test_history import change as history_change
from tests.server.test_plan_checks import BASICS, STUDENT, PlanCheckCase, items, without
from tests.server.test_real_account_checks import COURSES, TRACKS, RealAccountCase, grade


def asked(sheet):
    return {q["id"]: q["text"] for q in sheet["questions"]}


class PlanSheetTests(PlanCheckCase):
    def sheet(self, client=None, **query):
        return self.ok((client or self.client).get("/api/consultation", params=query))

    def test_one_page_holds_the_plan_the_gaps_and_what_to_ask(self):
        self.ok(self.client.patch(self.url, json={"expectedVersion": 1, "items": [*without(BASICS), *items("V024003@2027-1", "V020002@2027-1")],
                                                  "activities": [{"kind": "program", "title": "합성 프로그램", "term": "2027-1", "points": 10}]}))
        before = self.dump()
        sheet = self.sheet()
        self.assertEqual(before, self.dump())  # 보는 것만으로 저장되는 것은 없다.
        self.assertEqual(("1안", True, 2), tuple(sheet["plan"][k] for k in ("name", "isMain", "version")))
        self.assertEqual((1, "2026-2", 2026, 203002, ["모바일소프트웨어트랙", "빅데이터트랙"]),
                         tuple(sheet["student"][k] for k in ("year", "term", "cohortYear", "graduationMonth", "tracks")))
        self.assertEqual("데이터 분석 및 서비스 기획 탐색", sheet["goal"])

        terms = {t["term"]: t for t in sheet["plan"]["terms"]}
        self.assertEqual(sheet["plan"]["plannedCredits"], sum(t["credits"] for t in terms.values()))
        self.assertEqual(sorted(terms), [t["term"] for t in sheet["plan"]["terms"]])
        self.assertEqual(([{"title": "데이터베이스설계", "credits": 3.0, "category": "major_required", "trackSlot": 2}], [{"kind": "program", "title": "합성 프로그램", "points": 10}]),
                         ([c for c in terms["2028-2"]["courses"] if c["trackSlot"] == 2], terms["2027-1"]["activities"]))

        graduation = self.ok(self.client.get("/api/graduation"))["areas"]  # 점검 화면과 같은 값이다.
        self.assertEqual([(a["label"], a["projected"], a["reason"]) for a in graduation], [(a["label"], a["projected"], a["reason"]) for a in sheet["areas"]])
        checks = self.check()["issues"]
        self.assertEqual([(i["message"], i["status"]) for i in checks], [(i["message"], i["status"]) for i in sheet["issues"]])

        questions = asked(sheet)
        self.assertEqual(["required:majorRequired2", "term", "offering", "certification", "points", "goal"], list(questions))
        self.assertTrue(questions["required:majorRequired2"].startswith("빅데이터기초, "), questions["required:majorRequired2"])
        self.assertIn("웹프로그래밍을 교육과정과 다른 학기에 들어도", questions["term"])
        self.assertIn("2027년 1학기에 들으려는 자료구조가 그 학기에 열리나요", questions["offering"])  # 다른 학기에 담은 과목은 한 번만 묻는다.
        self.assertIn("'데이터 분석 및 서비스 기획 탐색'에 가까워지려면", questions["goal"])
        self.assertTrue(all(q["why"] for q in sheet["questions"]))

        dated = {row["label"].split(":")[0]: row["date"] for row in sheet["sources"]}
        self.assertEqual({"계획", "교육과정과 트랙", "졸업 기준", "학기당 신청 학점", "상담 공고"}, set(dated))  # 이수 내역이 없으면 그 기준일도 없다.
        self.assertTrue(all(dated.values()))

    def test_another_plan_or_none(self):
        other = self.ok(self.client.post("/api/roadmaps", json={"name": "가볍게", "items": items("V021003@2027-2")}), 201)
        self.assertEqual(("가볍게", False, 3.0), tuple(self.sheet(roadmapId=other["roadmapId"])["plan"][k] for k in ("name", "isMain", "plannedCredits")))
        self.assertEqual("1안", self.sheet()["plan"]["name"])
        self.fails(self.session(STUDENT).get("/api/consultation", params={"roadmapId": other["roadmapId"]}), 404, "ROADMAP_NOT_FOUND")

        empty = self.sheet(self.session(STUDENT))
        self.assertEqual((None, [], 0), (empty["plan"], empty["issues"], empty["record"]["earnedCredits"]))
        self.assertNotIn("offering", asked(empty))
        self.assertIn("goal", asked(empty))

    def test_questions_follow_the_plan(self):
        self.assertNotIn("required:majorRequired2", asked(self.sheet()))  # 전공필수를 다 담은 계획
        self.ok(self.client.post("/api/custom-courses", json={"studentId": STUDENT, "title": "합성 직접 입력", "credits": 3, "category": "major_elective", "trackSlot": 1}), 201)
        custom = next(c["courseId"] for c in self.ok(self.client.get("/api/catalog"))["courses"] if c["title"] == "합성 직접 입력")
        heavy = [*without(), *items("V024003@2027-2"), {"courseId": custom, "term": "2028-1"}]
        self.ok(self.client.patch(self.url, json={"expectedVersion": 1, "items": heavy}))
        questions = asked(self.sheet())
        self.assertEqual("2027년 2학기에 학기당 신청 상한보다 많이 들으려면 어떤 조건이 필요한가요?", questions["load"])
        self.assertIn("합성 직접 입력은 어느 이수구분의 학점으로", questions["custom"])

    def test_the_demo_rules_are_named_as_demo_data(self):
        sheet = self.sheet(self.session(STUDENT_1))
        self.assertTrue(sheet["student"]["isSynthetic"])
        self.assertEqual([None], [s["date"] for s in sheet["sources"] if "가상 자료" in s["label"]])
        self.assertFalse({"choose-track", "certification", "cohort"} & set(asked(sheet)))


class RecordSheetTests(RealAccountCase):
    FAILED = {**grade("2025-1", "CTA9009", "합성 다시 들을 과목", "liberal_required"), "status": "failed", "grade": "F"}
    sent = None

    def setUp(self):
        self.assistant_call = self.answer
        super().setUp()

    def answer(self, name, payload):
        self.sent = payload
        return fake_assistant(name, payload)

    def sheet(self, client=None, **query):
        return self.ok((client or self.client).get("/api/consultation", params=query))

    def test_grades_come_only_when_the_student_asks(self):
        self.school([*COURSES, self.FAILED], earnedCredits=19.0)
        record = self.sheet()["record"]
        self.assertEqual((19.0, True, 0, None), tuple(record[k] for k in ("earnedCredits", "fromSchool", "unconfirmedCredits", "gpa")))
        self.assertEqual({None}, {c["grade"] for c in record["courses"]})
        with_grades = self.sheet(grades=True)["record"]
        self.assertEqual((4.0, {"A0", "F"}), (with_grades["gpa"], {c["grade"] for c in with_grades["courses"]}))
        self.assertEqual(sorted(c["term"] for c in with_grades["courses"]), [c["term"] for c in with_grades["courses"]])
        self.assertIn("이수하지 못한 합성 다시 들을 과목을 다시 들어야 하나요", asked(self.sheet())["retake"])

        source = next(s for s in self.sheet()["sources"] if s["label"].startswith("이수 내역"))
        self.assertEqual(("이수 내역: 학교 성적 화면", "2026-12-15"), (source["label"], source["date"][:10]))
        mine = self.ok(self.client.get("/api/history"))  # 불러온 값을 고치면 학교 값이라고 하지 않고 성적도 넣지 않는다.
        rows = [{k: v for k, v in c.items() if k != "recognitionStatus"} for c in mine["courses"]]
        rows[0]["credits"] = 2
        self.ok(self.client.patch("/api/history", json=history_change(mine["version"], rows)))
        sheet = self.sheet(grades=True)
        self.assertEqual((False, None, {None}), (sheet["record"]["fromSchool"], sheet["record"]["gpa"], {c["grade"] for c in sheet["record"]["courses"]}))
        self.assertIn("학생이 고침", next(s["label"] for s in sheet["sources"] if s["label"].startswith("이수 내역")))

    def test_missing_credits_are_asked_only_when_the_record_is_complete(self):
        self.school()
        self.assertNotIn("credits", asked(self.sheet()))  # 학번과 트랙을 모르는 동안은 모자란다고 말하지 않는다.
        self.assertIn("트랙 가운데 어느 쪽", asked(self.sheet())["track-choice"])
        self.ok(self.tell(courseTracks=TRACKS))
        questions = asked(self.sheet())
        self.assertIn("교양 28학점", questions["credits"])
        self.assertIn("등이 모자랍니다", questions["credits"])
        self.assertNotIn("track-choice", questions)
        self.assertEqual("비교과 졸업 인정 포인트가 600점 남았습니다.", next(q["why"] for q in self.sheet()["questions"] if q["id"] == "points"))

    def test_hand_written_records_and_open_choices(self):
        courses = [{"term": "2026-1", "courseCode": "V020901", "title": "합성 공통 선택", "credits": 3, "category": "major_elective", "trackSlot": None, "status": "completed"},
                   {"term": "2026-1", "courseCode": "CTA9003", "title": "합성 취소", "credits": 2, "category": "liberal_required", "trackSlot": None, "status": "cancelled"}]
        self.ok(self.client.patch("/api/history", json=history_change(courses=courses)))
        self.ok(self.tell())
        sheet = self.sheet(grades=True)
        self.assertEqual((3, False, ["합성 공통 선택"]), (sheet["record"]["earnedCredits"], sheet["record"]["fromSchool"], [c["title"] for c in sheet["record"]["courses"]]))
        total = next(a for a in sheet["areas"] if a["areaId"] == "total")
        self.assertEqual((3, 0), (sheet["record"]["unconfirmedCredits"], total["confirmed"]))  # 직접 적은 과목은 졸업 영역에 세지 않으므로 그 까닭을 적을 수 있게 한다.
        self.assertIn("이수 내역: 학생이 직접 적은 자료", [s["label"] for s in sheet["sources"]])
        self.assertEqual("저에게는 어느 학번의 졸업요건이 적용되나요?", asked(self.sheet(self.newcomer(trackNames=["웹공학트랙", "빅데이터트랙"], year=2)))["cohort"])
        first = self.sheet(self.newcomer())
        self.assertEqual([], first["student"]["tracks"])
        self.assertEqual("choose-track", first["questions"][0]["id"])
        self.assertNotIn("certification", asked(first))

    def test_a_failed_course_is_asked_only_until_it_is_taken_again(self):
        row = {"credits": 3, "category": "major_elective", "trackSlot": None, "status": "failed"}
        courses = [{**row, "term": "2025-1", "courseCode": "V020901", "title": "합성 공통 선택"}, {**row, "term": "2026-1", "courseCode": "V020901", "title": "합성 공통 선택", "status": "completed"},
                   {**row, "term": "2025-1", "courseCode": "V022901", "title": "합성 데이터 필수"}, {**row, "term": "2025-1", "courseCode": "CTA9009", "title": "합성 다시 들을 과목"}]
        self.ok(self.client.patch("/api/history", json=history_change(courses=courses)))
        self.plan("V022901")  # 다시 듣기로 계획한 과목
        self.assertEqual("이수하지 못한 합성 다시 들을 과목을 다시 들어야 하나요, 다른 과목으로 대신할 수 있나요?", asked(self.sheet())["retake"])

    def newcomer(self, **profile):
        client = self.guest()
        self.ok(client.post("/api/auth/register", json={"username": f"new{profile.get('year', 1)}", "password": "fixture-password-123", "year": 1,
                                                        "collegeId": "IT공과대학", "trackNames": [], **profile}), 201)
        return client

    def ask(self, text="", **more):
        return self.ok(self.client.post("/api/consultation/questions", json={"studentId": self.me()["studentId"], "text": text, **more}))

    def test_ai_suggests_more_without_seeing_what_i_took(self):
        self.school([*COURSES, self.FAILED], earnedCredits=19.0)
        before = self.dump("ai_cache", "ai_ledger")
        answer = self.ask("대학원에 가고 싶어요. 제 학번은 1234567이고 메일은 me@example.com입니다.")
        self.assertEqual(("ai", None, ["검증용 질문입니다. 대학원에 가려면 무엇을 준비해야 하나요?"]), tuple(answer[k] for k in ("mode", "notice", "questions")))
        self.assertEqual(before, self.dump("ai_cache", "ai_ledger"))  # 제안은 학생이 담을 때까지 저장하지 않는다.
        sent = json.dumps(self.sent, ensure_ascii=False)
        self.assertIn("대학원에 가고 싶어요", sent)
        self.assertIn("track-choice", asked(self.sheet()))  # 화면에는 들은 과목의 이름이 든 질문이 있다.
        for secret in ("1234567", "me@example.com", "A0", "4.0", "student1", self.me()["studentId"], *(c["title"] for c in (*COURSES, self.FAILED))):
            self.assertNotIn(secret, sent)
        again = self.ask("대학원에 가고 싶어요. 제 학번은 1234567이고 메일은 me@example.com입니다.")
        self.assertEqual(("cached", answer["questions"], answer["remainingToday"]), (again["mode"], again["questions"], again["remainingToday"]))

    def test_the_sheet_works_without_ai(self):
        def refuse(name, payload):
            raise ApiError(503, "AI_MODEL_UNAVAILABLE", "AI가 응답하지 못했습니다.")
        self.answer_with(refuse)
        answer = self.ask("진로")
        self.assertEqual(("rules", []), (answer["mode"], answer["questions"]))
        self.assertEqual("AI가 응답하지 못했습니다. 점검 결과로 만든 질문은 그대로 쓸 수 있습니다.", answer["notice"])
        for reply in (["질문이 아닙니다."], ["졸업 가능한가요?"], [asked(self.sheet())["certification"]], ["무엇?"]):  # 물음이 아니거나, 판정이거나, 이미 있거나, 너무 짧다.
            with self.subTest(reply=reply):
                self.answer_with(lambda name, payload, reply=reply: {**fake_assistant(name, payload), "text": json.dumps({"questions": reply}, ensure_ascii=False)})
                self.assertEqual(("rules", []), tuple(self.ask(f"진로 {reply[0]}")[k] for k in ("mode", "questions")))

    def answer_with(self, call):
        self.shutdown()
        self.assistant_call, cookies = call, self.client.cookies
        self.boot()
        self.client = self.guest()
        self.client.cookies = cookies


class NoteTests(ServerCase):
    def setUp(self):
        super().setUp()
        self.client = self.session(STUDENT_1)

    def save(self, client=None, **change):
        return (client or self.client).put("/api/consultation/notes", json={"studentId": STUDENT_1, "hidden": [], "own": [], **change})

    def notes(self, client=None):
        return self.ok((client or self.client).get("/api/consultation"))["notes"]

    def test_my_choices_stay_mine(self):
        self.assertEqual({"hidden": [], "own": []}, self.notes())
        saved = self.ok(self.save(hidden=["points", "points"], own=[" 교환학생을 다녀와도 되나요? "]))
        self.assertEqual({"hidden": ["points"], "own": ["교환학생을 다녀와도 되나요?"]}, saved)
        self.assertEqual(saved, self.notes())
        self.assertEqual({"hidden": [], "own": []}, self.notes(self.session(STUDENT_1)))  # 같은 가상 학생을 고른 다른 사람
        self.assertEqual({"hidden": [], "own": ["다시"]}, self.ok(self.save(own=["다시"])))  # 보낸 값으로 모두 바꾼다.

    def test_wrong_notes_change_nothing(self):
        self.ok(self.save(own=["처음"]))
        self.fails(self.save(studentId="SYN-STU-02"), 409, "STUDENT_CHANGED")
        for bad in ({"own": ["가"] * 11}, {"own": [" "]}, {"own": ["가" * 201]}, {"hidden": ["가" * 61]}, {"grade": 1}):
            with self.subTest(bad=bad):
                self.fails(self.save(**bad), 400, "INVALID_INPUT")
        self.assertEqual(["처음"], self.notes()["own"])
        self.fails(self.guest().get("/api/consultation"), 401, "SESSION_REQUIRED")
