"""직접 입력 과목: 글 정리(규칙·AI), 저장, 로드맵에서 쓰기, 남에게 보이지 않기."""
from tests.server.fakes import fake_assistant
from tests.server.support import STUDENT_1, STUDENT_2, ServerCase


class CustomCourseTests(ServerCase):
    def setUp(self):
        self.calls = []

        def counted(name, payload):
            self.calls.append((name, payload))
            return fake_assistant(name, payload)
        self.assistant_call = counted
        super().setUp()
        self.client = self.session(STUDENT_2)

    def parse(self, text, client=None, student=STUDENT_2, **more):
        return self.ok((client or self.client).post("/api/custom-courses/parse", json={"studentId": student, "text": text, **more}))

    def create(self, client=None, student=STUDENT_2, status=201, **changes):
        body = {"studentId": student, "title": "합성 머신러닝 실습", "professor": "김하나", "section": "02", "credits": 3,
                "category": "major_elective", "trackSlot": 1, **changes}
        return self.ok((client or self.client).post("/api/custom-courses", json=body), status)

    def test_clear_line_is_read_without_ai(self):
        before = self.dump()
        result = self.parse("2027-1학기 합성 로봇개론, 김하나 교수님, 02분반, 3학점, 전공 선택, 1트랙")
        draft = result["drafts"][0]
        self.assertEqual(("rules", None, []), (result["source"], result["usage"], self.calls))
        self.assertEqual({"title": "합성 로봇개론", "professor": "김하나", "section": "02", "credits": 3, "category": "major_elective",
                          "trackSlot": 1, "term": "2027-1"}, {k: draft[k] for k in ("title", "professor", "section", "credits", "category", "trackSlot", "term")})
        self.assertEqual(before, self.dump())  # 정리만으로는 아무것도 저장하지 않는다

    def test_every_category_word_is_understood(self):
        for word, category in {"선택필수교양": "liberal_distribution", "선필교": "liberal_distribution", "필수교양": "liberal_required",
                               "일반교양": "liberal_elective", "일반선택": "free_elective", "전필": "major_required",
                               "전공 기초": "major_basic"}.items():
            self.assertEqual(category, self.parse(f"합성 과목 이름 / 3학점 / {word}")["drafts"][0]["category"], word)
        self.assertEqual([], self.calls)
        # '선택교양'은 선택필수교양인지 일반교양인지 갈리므로 정하지 않고 묻는다. 과목 이름에는 섞이지 않는다.
        unsure = self.parse("합성 과목 이름 / 3학점 / 선택교양", useAi=False)["drafts"][0]
        self.assertEqual(("합성 과목 이름", None), (unsure["title"], unsure["category"]))
        # '전기'가 과목 이름의 일부이면 전공기초로 읽지 않는다.
        self.assertIsNone(self.parse("합성 전기회로 3학점", useAi=False)["drafts"][0]["category"])

    def test_free_sentence_uses_ai_once_and_drops_invented_values(self):
        sentence = "다음에 합성 머신러닝 실습 듣고 싶어요 김하나 교수님 수업이고 전선이에요"
        result = self.parse(sentence)
        draft = result["drafts"][0]
        self.assertEqual(("ai", 9), (result["source"], result["remainingToday"]))
        self.assertEqual(("합성 머신러닝 실습", "김하나", "major_elective"), (draft["title"], draft["professor"], draft["category"]))
        self.assertEqual((None, None), (draft["section"], draft["credits"]))  # 적지 않은 분반·학점은 AI가 채워도 버린다
        again = self.parse(sentence)
        self.assertEqual(("cached", 9, 1), (again["source"], again["remainingToday"], len(self.calls)))
        sent = str(self.calls)
        self.assertNotIn(STUDENT_2, sent)
        self.assertNotIn(sentence, str(self.sql("SELECT * FROM ai_cache WHERE kind = 'custom_courses'")))

    def test_ai_failure_still_returns_what_rules_can_read(self):
        def broken(name, payload):
            raise OSError("down")
        self.assistant_call = broken
        self.shutdown()
        self.boot()
        client = self.session(STUDENT_2)
        result = self.parse("합성 머신러닝 실습 듣고 싶어요 3학점", client)
        self.assertEqual("rules", result["source"])
        self.assertIn("AI", result["notice"])
        self.assertEqual(3, result["drafts"][0]["credits"])
        self.assertEqual("retained", self.sql("SELECT status FROM ai_ledger")[0]["status"])  # 결과를 모르면 예약금을 돌려주지 않는다

    def test_known_course_fills_blanks_and_is_offered(self):
        result = self.parse("시연 전공기초 입문")
        draft = result["drafts"][0]
        self.assertEqual([], self.calls)
        self.assertEqual(("SYN-BASIC-01", True), (draft["matches"][0]["courseId"], draft["matches"][0]["exact"]))
        self.assertEqual({"credits", "category", "trackSlot"}, set(draft["filled"]))

    def test_created_course_works_in_the_roadmap_only_for_its_owner(self):
        course = self.create()
        self.assertTrue(course["courseId"].startswith("MY-"))
        self.assertEqual(("major_elective", 1, "needs_review"), (course["category"], course["trackSlot"], course["sourceStatus"]))
        self.assertEqual(course["courseId"], self.create()["courseId"])  # 두 번 눌러도 하나다
        roadmap = self.ok(self.client.get("/api/roadmaps"))[0]
        items = [{k: i[k] for k in ("itemId", "courseId", "term", "kind", "status")} for i in roadmap["items"]]
        change = {"expectedVersion": roadmap["version"], "items": [*items, {"courseId": course["courseId"], "term": "2027-1"}]}
        saved = self.ok(self.client.patch(f"/api/roadmaps/{roadmap['roadmapId']}", json=change))
        self.assertIn(course["courseId"], [i["courseId"] for i in saved["items"]])
        checks = self.ok(self.client.post(f"/api/roadmaps/{roadmap['roadmapId']}/checks", json={}))["checks"]
        self.assertGreaterEqual(checks["credits"]["plannedCreditsByTerm"]["2027-1"], 3)
        self.ok(self.client.get("/api/graduation"))
        self.ok(self.client.get("/api/recommendations"))
        self.fails(self.client.delete(f"/api/custom-courses/{course['courseId']}"), 409, "CUSTOM_COURSE_IN_USE")

        other = self.session(STUDENT_2)  # 같은 가상 학생을 고른 다른 사람
        self.assertNotIn(course["courseId"], [c["courseId"] for c in self.ok(other.get("/api/catalog"))["courses"]])
        theirs = self.ok(other.get("/api/roadmaps"))[0]
        self.fails(other.patch(f"/api/roadmaps/{theirs['roadmapId']}", json={"expectedVersion": theirs["version"], "items": [
            {"courseId": course["courseId"], "term": "2027-1"}]}), 400, "UNKNOWN_COURSE")
        body = {"studentId": STUDENT_2, "title": "바꾸기", "credits": 3}
        self.fails(other.put(f"/api/custom-courses/{course['courseId']}", json=body), 404, "COURSE_NOT_FOUND")
        self.fails(other.delete(f"/api/custom-courses/{course['courseId']}"), 404, "COURSE_NOT_FOUND")

    def test_edit_delete_and_validation(self):
        course = self.create(category=None, trackSlot=None, professor=None, section=None)
        self.assertIsNone(course["category"])
        changed = self.ok(self.client.put(f"/api/custom-courses/{course['courseId']}", json={
            "studentId": STUDENT_2, "title": "합성 새 이름", "credits": 2, "category": "free_elective"}))
        self.assertEqual(("합성 새 이름", 2, "free_elective"), (changed["title"], changed["credits"], changed["category"]))
        self.assertEqual(204, self.client.delete(f"/api/custom-courses/{course['courseId']}").status_code)
        for bad in ({"title": " "}, {"credits": 0}, {"credits": 2.3}, {"category": "liberal_distribution", "trackSlot": 1}, {"section": "A B"}):
            self.fails(self.client.post("/api/custom-courses", json={"studentId": STUDENT_2, "title": "합성", "credits": 3, **bad}), 400, "INVALID_INPUT")
        self.fails(self.client.post("/api/custom-courses", json={"studentId": STUDENT_1, "title": "합성", "credits": 3}), 409, "STUDENT_CHANGED")
        self.fails(self.guest().post("/api/custom-courses", json={"studentId": STUDENT_2, "title": "합성", "credits": 3}), 401, "SESSION_REQUIRED")
