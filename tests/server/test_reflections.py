"""과목 소감: 저장, 추천 순서에 반영, 학기 전후 비교, 지금 조합과 제2트랙을 바꾸는 안. 과목, 성적, 소감, 계정은 모두 합성이고 트랙 코드만 공개 자료의 것이다."""
import json
from unittest.mock import patch

from server import catalog, course_facts, db, term_review
from tests.server.support import STUDENT_2, ServerCase
from tests.server.test_history import COURSE, change as history_change
from tests.server.test_real_account_checks import RealAccountCase, grade, section
from trackfit_courses.server_adapter import create_course_engine

TERM = "2026-2"
OFFERINGS = [
    section("V022911", "영상처리", ("V022", "major_elective")), section("V022912", "데이터시각화", ("V022", "major_elective")),
    section("V022913", "토론과 의사결정", ("V022", "major_elective")), section("V022914", "운영체제", ("V022", "major_elective")),
    section("V024911", "웹보안", ("V024", "major_elective")), section("V021911", "앱프로그래밍", ("V021", "major_elective")),
    section("GEN9101", "인공지능의 이해", (None, "liberal_distribution")), section("GEN9102", "고전 읽기", (None, "liberal_distribution"))]
OFFERINGS[2]["objective"] = "발표와 토론을 연습한다."
OFFERINGS[3]["objective"] = "인공지능 서비스를 돌리는 바탕을 배운다."
SHARES = {"V022911": (40, 40, 10, 0), "V022912": (20, 20, 40, 0), "V022914": (30, 30, 10, 0), "V024911": (25, 25, 10, 0), "GEN9102": (40, 40, 0, 0)}
RECORD = [grade("2025-2", "V020911", "네트워크", "major_elective"), grade(TERM, "V022921", "데이터통신", "major_elective"),
          {**grade(TERM, "V024921", "서버구축", "major_elective"), "status": "failed", "grade": "F"}, grade(TERM, "GEN9103", "글쓰기", "liberal_required")]


def evaluation(code):
    if code not in SHARES:
        return None
    midterm, final, assignment, presentation = SHARES[code]
    return {"attendance": 0, "midterm": midterm, "final": final, "assignment": assignment, "presentation": presentation, "attitude": 0, "varies": False, "term": TERM}


class ReflectionCase(RealAccountCase):
    def boot(self):
        self.engine = create_course_engine(self.settings.db_path)
        super().boot()

    def setUp(self):
        super().setUp()
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            catalog.load(conn, catalog.parse({"catalogId": "TEST-REFLECTIONS", "term": TERM, "version": "1", "sourceStatus": "needs_review",
                                              "checkedOn": "2026-12-26", "offerings": OFFERINGS}), self.clock())
        facts = patch.object(course_facts, "evaluation", evaluation)
        facts.start()
        self.addCleanup(facts.stop)

    def offer(self, *offerings, term="2026-1"):
        """다른 학기의 합성 시간표를 더한다."""
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            catalog.load(conn, catalog.parse({"catalogId": "TEST-MORE", "term": term, "version": "1", "sourceStatus": "needs_review",
                                              "checkedOn": "2026-12-26", "offerings": list(offerings)}), self.clock())

    def reflect(self, code, feeling="neutral", client=None, term=TERM, status=200, **extra):
        client = client or self.client
        reflection = {"feeling": feeling, **extra} if feeling else None
        return self.ok(client.put("/api/reflections", json={"studentId": self.me(client)["studentId"], "term": term, "courseCode": code, "reflection": reflection}), status)

    def saved(self, client=None):
        return {c["courseCode"]: c["reflection"] for c in self.ok((client or self.client).get("/api/reflections"))["courses"]}

    def effect(self, term=TERM, client=None):
        return self.ok((client or self.client).get("/api/reflections/effect", params={"term": term}))

    def recommended(self, client=None):
        """합성 시간표의 과목만 추천 순서대로 {과목코드: 소감 근거}."""
        rows = self.ok((client or self.client).get("/api/recommendations"))["courses"]
        return {r["courseId"]: [(n["effect"], n["text"]) for n in r["notes"]] for r in rows if r["courseId"] in {o["courseCode"] for o in OFFERINGS}}


class StoringTests(ReflectionCase):
    def setUp(self):
        super().setUp()
        self.school(RECORD, earnedCredits=9.0)  # 미이수 과목은 학교의 취득학점에 들지 않는다.

    def test_each_course_keeps_its_own_reflection(self):
        empty = self.ok(self.client.get("/api/reflections"))
        self.assertEqual((0, 4, {None}), (empty["version"], len(empty["courses"]), {c["reflection"] for c in empty["courses"]}))
        self.assertEqual({"term": TERM, "courseCode": "V024921", "title": "서버구축", "credits": 3.0, "category": "major_elective", "trackSlot": None,
                          "status": "failed", "reflection": None}, next(c for c in empty["courses"] if c["courseCode"] == "V024921"))
        full = {"liked": ["assignment", "presentation"], "disliked": ["exam"], "topic": "  머신러닝 ", "note": "팀원과 잘 맞았다"}
        self.assertEqual(1, self.reflect("V022921", "good", **full)["version"])
        again = self.reflect("GEN9103", "bad")
        self.assertEqual(2, again["version"])
        self.assertEqual({"feeling": "good", **full, "topic": "머신러닝"}, self.saved()["V022921"])
        self.reflect("V022921", "neutral")  # 다시 적으면 그 과목만 바뀐다.
        self.assertEqual({"feeling": "neutral", "liked": [], "disliked": [], "topic": "", "note": ""}, self.saved()["V022921"])
        self.assertEqual("bad", self.saved()["GEN9103"]["feeling"])
        self.reflect("V022921", None)
        self.assertEqual([None, "bad"], [(self.saved()[code] or {}).get("feeling") for code in ("V022921", "GEN9103")])

    def test_wrong_values_and_other_people_are_refused(self):
        self.reflect("V022921", "good")
        before, student = self.dump(), self.me()["studentId"]
        body = {"studentId": student, "term": TERM, "courseCode": "V022921", "reflection": {"feeling": "good"}}
        for wrong in ({"feeling": "great"}, {}, {"feeling": "good", "liked": ["exam"], "disliked": ["exam"]}, {"feeling": "good", "liked": ["sleep"]},
                      {"feeling": "good", "topic": "가" * 101}, {"feeling": "good", "note": "가" * 501}, {"feeling": "good", "grade": "A+"}):
            with self.subTest(wrong=wrong):
                self.fails(self.client.put("/api/reflections", json={**body, "reflection": wrong}), 400, "INVALID_INPUT")
        self.fails(self.client.put("/api/reflections", json={k: v for k, v in body.items() if k != "reflection"}), 400, "INVALID_INPUT")  # 빠뜨린 것을 지우기로 읽지 않는다.
        self.fails(self.client.put("/api/reflections", json={**body, "courseCode": "V022999"}), 400, "UNKNOWN_COURSE")
        self.fails(self.client.put("/api/reflections", json={**body, "term": "2026-1"}), 400, "UNKNOWN_COURSE")  # 그 학기에 듣지 않았다.
        self.fails(self.client.put("/api/reflections", json={**body, "studentId": STUDENT_2}), 409, "STUDENT_CHANGED")
        self.fails(self.client.get("/api/reflections/effect"), 400, "INVALID_INPUT")
        self.fails(self.client.get("/api/reflections/effect", params={"term": "2026-9"}), 400, "INVALID_INPUT")
        self.fails(self.guest().get("/api/reflections"), 401, "SESSION_REQUIRED")
        self.assertEqual(before, self.dump())
        other = self.register("student2")
        self.assertEqual({}, self.saved(other))

    def test_reflections_survive_a_new_import_and_leave_with_the_course(self):
        self.reflect("V022921", "good", liked=["assignment"])
        mine = self.ok(self.client.get("/api/history"))
        rows = [{k: c[k] for k in COURSE} for c in mine["courses"]]
        again = self.ok(self.client.patch("/api/history", json=history_change(mine["version"], [{**rows[1], "courseCode": "v022921"}])))  # 새 기록으로 다시 적은 이력
        self.assertNotIn(again["courses"][0]["recordId"], [c["recordId"] for c in mine["courses"]])
        self.assertEqual("good", self.saved()["v022921"]["feeling"])
        self.assertIn(("up", "'데이터통신'에서 잘 맞은 과제(40%)"), self.recommended()["V022912"])

        self.ok(self.client.patch("/api/history", json=history_change(again["version"], [rows[0]])))
        left = next(c for c in self.ok(self.client.get("/api/reflections"))["courses"] if c["courseCode"].upper() == "V022921")
        self.assertEqual((None, None, "데이터통신", "good"), (left["status"], left["credits"], left["title"], left["reflection"]["feeling"]))
        self.assertEqual([], self.recommended()["V022912"])  # 이력에 없는 과목의 소감은 추천에 쓰지 않는다.
        self.reflect("V022921", None)
        self.assertEqual({"V020911": None}, self.saved())

        self.ok(self.client.patch("/api/history", json=history_change(again["version"] + 1, [{**rows[1], "status": "cancelled"}])))
        self.assertEqual({}, self.saved())


class RankingTests(ReflectionCase):
    def setUp(self):
        super().setUp()
        self.school(RECORD, earnedCredits=9.0)

    def test_reflections_reorder_the_recommendations_and_say_why(self):
        before = self.recommended()
        self.assertEqual({0}, {len(notes) for notes in before.values()})
        self.assertEqual(["V022911", "V022912", "V022914"], [c for c in before if c in SHARES and c.startswith("V022")])  # 소감이 없으면 과목코드 순서다.
        self.reflect("V022921", "good", liked=["assignment"], disliked=["exam", "presentation"], topic="인공지능")
        after = self.recommended()
        self.assertEqual({"V022912": [("up", "'데이터통신'에서 잘 맞은 과제(40%)")], "V022911": [("down", "'데이터통신'에서 힘들었던 시험(80%)")],
                          "V022913": [("down", "'데이터통신'에서 힘들었던 발표(수업목표)")], "V022914": [("up", "더 배우고 싶은 '인공지능'(수업목표)")],
                          "GEN9101": [("up", "더 배우고 싶은 '인공지능'(과목 이름)")], "GEN9102": [("down", "'데이터통신'에서 힘들었던 시험(80%)")]},
                         {code: notes for code, notes in after.items() if notes})
        order = list(after)
        self.assertLess(max(order.index("V022912"), order.index("V022914")), order.index("V024911"))
        self.assertLess(order.index("V024911"), min(order.index("V022911"), order.index("V022913")))
        self.assertLess(order.index("GEN9101"), order.index("GEN9102"))

    def test_topics_also_guide_programs_and_the_rule_answers_but_never_reach_the_ai(self):
        sent = []

        def recorder(name, payload):
            from tests.server.fakes import fake_assistant
            sent.append(json.dumps(payload, ensure_ascii=False))
            return fake_assistant(name, payload)
        self.reflect("V022921", "good", liked=["assignment"], topic="양자컴퓨팅 인공지능", note="비공개 메모")
        programs = [{"id": "P1", "title": "합성 인공지능 특강", "organizer": "합성", "eligibility": "unknown", "tags": [], "application": None,
                     "source": {"kind": "official", "label": "공고", "url": "https://example.org/1", "checkedOn": "2026-12-30"}}]
        with patch("server.program_catalog.listing", return_value=programs):
            self.assertIn("인공지능", self.ok(self.client.get("/api/recommendations"))["programs"][0]["matchReason"])
        body = {"studentId": self.me()["studentId"], "text": "", "goals": ["portfolio"], "focus": "any", "useAi": False}
        answer = self.ok(self.client.post("/api/advice", json={**body, "text": "과목 추천해줘", "goals": []}))
        self.assertIn("저장한 목표·관심·소감의 '인공지능'", answer["picks"][0]["reason"])
        self.shutdown()
        self.assistant_call = recorder
        cookie = self.client.cookies["trackfit_session"]
        self.boot()
        self.client = self.guest()
        self.client.cookies.set("trackfit_session", cookie)
        self.ok(self.client.post("/api/advice", json={**body, "text": "과목 추천해줘", "goals": [], "useAi": True}))
        self.ok(self.client.post("/api/tracks/recommendations", json={"studentId": body["studentId"], "text": "앱 개발", "primaryTrackCode": "V024", "secondaryTrackCode": None, "useAi": True}))
        self.assertEqual(2, len(sent))
        for words in ("양자컴퓨팅", "비공개 메모", "데이터통신"):
            self.assertNotIn(words, "".join(sent))


class EffectTests(ReflectionCase):
    def setUp(self):
        super().setUp()
        self.school(RECORD, earnedCredits=9.0)
        self.ok(self.tell(courseTracks={"V020911": 2, "V022921": 2, "V024921": 1}))

    def test_the_term_is_compared_with_the_recommendation_before_it(self):
        # 소감이 없어도 미이수 과목이 다시 나오고 남은 학점이 줄어든 것은 이 학기의 결과다.
        self.offer(section("V024921", "서버구축", ("V024", "major_elective")))
        before = self.dump()
        plain = self.effect()
        self.assertEqual(before, self.dump())
        self.assertEqual(("ready", 0, []), (plain["engineStatus"], plain["basis"]["reflections"], plain["down"]))
        self.assertEqual([("V024921", None)], [(r["courseId"], r["before"]) for r in plain["up"]])
        self.assertIn("미이수", plain["up"][0]["reason"])
        areas = {a["label"]: (a["before"], a["after"]) for a in plain["areas"]}
        self.assertEqual((36.0, 33.0), areas["제2트랙 전공 전체 학점"])  # 39학점 가운데 네트워크는 앞 학기에, 데이터통신은 이 학기에 들었다.
        self.assertEqual((127.0, 121.0), areas["총 졸업학점"])  # 미이수한 서버구축은 더하지 않는다.

        self.reflect("V022921", "good", liked=["assignment"], disliked=["exam"])
        self.reflect("V020911", "bad", term="2025-2", disliked=["presentation"])
        told = self.effect()
        self.assertEqual(2, told["basis"]["reflections"])
        ups = {r["courseId"]: r for r in told["up"]}
        self.assertEqual({"V024921", "V022912"}, set(ups))
        self.assertLess(ups["V022912"]["after"], ups["V022912"]["before"])
        self.assertEqual(["'데이터통신'에서 잘 맞은 과제(40%)"], ups["V022912"]["notes"])
        self.assertEqual(["V022911"], [r["courseId"] for r in told["down"]])
        self.assertGreater(told["down"][0]["after"], told["down"][0]["before"])
        # 앞 학기의 소감은 이 학기의 변화가 아니다. 그 학기를 고르면 나온다.
        self.assertNotIn("V022913", [r["courseId"] for r in told["down"]])
        self.assertIn("V022913", [r["courseId"] for r in self.effect("2025-2")["down"]])
        # 자리는 추천 화면의 자리와 같다.
        rows = [r["courseId"] for r in self.ok(self.client.get("/api/recommendations"))["courses"] if r["kind"] == "major"]
        self.assertEqual(rows.index("V022912") + 1, ups["V022912"]["after"])

    def test_fallen_courses_keep_the_order_they_had(self):
        self.reflect("V022921", disliked=["exam", "presentation"])
        with patch.dict(SHARES, {"V022911": (40, 30, 0, 20), "V022912": (40, 40, 0, 0)}):  # 앞 과목에는 힘들었던 방식이 둘, 뒤 과목에는 하나 있다.
            down = self.effect()["down"]
        places = {r["courseId"]: (r["before"], r["after"]) for r in down}
        self.assertEqual(["V022911", "V022912", "V022913"], list(places)[:3])
        self.assertGreater(places["V022911"][1], places["V022913"][1])

    def test_a_course_pushed_out_of_the_visible_list_is_said_to_leave_it(self):
        self.offer(*(section(f"V0229{n}", f"합성 선택 {n}", ("V022", "major_elective")) for n in range(30, 70)))
        self.reflect("V022921", disliked=["exam"])
        fallen = self.effect()["down"][0]
        shown = [r["courseId"] for r in self.ok(self.client.get("/api/recommendations"))["courses"]]
        self.assertEqual(term_review.LISTED, len(shown))
        self.assertNotIn("V022911", shown)
        self.assertEqual(("V022911", None), (fallen["courseId"], fallen["after"]))
        self.assertLessEqual(fallen["before"], term_review.LISTED)

    def test_many_changes_are_counted_and_a_broken_engine_is_said(self):
        self.reflect("V022921", disliked=["exam", "presentation"])
        whole = self.effect()
        with patch("server.term_review.SHOWN", 1):
            short = self.effect()
        self.assertEqual(([whole["down"][0]], len(whole["down"]) - 1), (short["down"], short["more"]))
        self.assertGreater(short["more"], 0)
        self.shutdown()
        cookie, self.boot_engine = self.client.cookies["trackfit_session"], None

        def broken(**inputs):
            raise TimeoutError
        with patch("tests.server.test_reflections.create_course_engine", return_value=broken):
            self.boot()
        client = self.guest()
        client.cookies.set("trackfit_session", cookie)
        failed = self.effect(client=client)
        self.assertEqual(("failed", [], []), (failed["engineStatus"], failed["up"], failed["down"]))
        self.assertTrue(failed["options"])  # 순서를 고르지 못해도 학점 비교는 그대로다.

    def test_staying_is_compared_with_other_second_tracks(self):
        self.reflect("V022921", "bad", topic="마케팅")
        self.reflect("V020911", "good", term="2025-2")
        effect = self.effect()
        now, *others = effect["options"]
        self.assertEqual(("V024-V022", True, 0.0), (now["combo"], now["isCurrent"], now["remainingChange"]))
        self.assertEqual({"good": [], "bad": ["데이터통신"]}, now["mood"])  # 네트워크는 어느 교육과정에도 없는 이름이라 어느 트랙의 과목인지 모른다.
        self.assertEqual(2, len(others))
        self.assertTrue(all(o["primary"]["code"] == "V024" and not o["isCurrent"] and o["status"] != "blocked" for o in others))
        self.assertTrue(any("마케팅" in line["text"] for line in others[0]["reasons"]), others[0]["reasons"])
        compared = self.ok(self.client.get("/api/tracks/comparison", params={"combo": [o["combo"] for o in effect["options"]]}))["combos"]
        for option, combo in zip(effect["options"], compared):
            self.assertEqual([combo[k] for k in ("combo", "status", "remaining", "remainingChange", "afterPlan")],
                             [option[k] for k in ("combo", "status", "remaining", "remainingChange", "afterPlan")])
            self.assertEqual(combo["tracks"][1]["completed"], option["completed"])
            self.assertEqual([r["title"] for r in combo["tracks"][1]["required"] if r["state"] == "none"], option["required"])
            self.assertLessEqual(len(option["next"]), 3)


class TermResultTests(ReflectionCase):
    def test_an_area_the_failed_course_would_have_filled_was_not_short_before(self):
        # 교양 31학점 가운데 28학점을 들었고 나머지 3학점을 이 학기에 놓쳤다. 학기 전에는 교양이 부족하지 않아 일반선택이 앞에 있었다.
        self.school([grade("2025-2", "GEN9100", "지난 교양", "liberal_required", 28.0),
                     {**grade(TERM, "GEN9103", "글쓰기", "liberal_required"), "status": "failed", "grade": "F"}], earnedCredits=28.0)
        self.ok(self.tell())
        self.offer(section("AAA9100", "자유 선택", (None, "free_elective")))
        self.reflect("GEN9103", topic="인공지능")
        effect = self.effect()
        self.assertEqual([], effect["areas"])  # 미이수한 학기라 남은 학점은 그대로다.
        general = [r["courseId"] for r in self.ok(self.client.get("/api/recommendations"))["courses"] if r["kind"] == "general"]
        self.assertEqual(["GEN9101", "AAA9100"], [general[0], general[-1]])
        self.assertEqual([("GEN9101", 3, 1)], [(r["courseId"], r["before"], r["after"]) for r in effect["up"] if r["kind"] == "general"])

    def test_the_total_is_left_alone_when_the_history_does_not_add_up_to_the_school_total(self):
        self.school(RECORD, earnedCredits=12.0)
        self.assertNotIn("총 졸업학점", [a["label"] for a in self.effect()["areas"]])


class SecondTrackTests(ReflectionCase):
    """공개 교육과정에 있는 과목 이름으로 어느 트랙의 과목인지 찾는다."""

    def setUp(self):
        super().setUp()
        self.school([grade("2025-2", "V020008", "데이터통신", "major_elective"), grade(TERM, "V022921", "영상처리론", "major_elective")])
        self.ok(self.tell(courseTracks={"V020008": 2, "V022921": 2}))

    def options(self):
        return {o["combo"]: o for o in self.effect()["options"]}

    def test_only_related_tracks_are_offered_in_the_order_of_fit(self):
        alone = self.options()
        self.assertEqual(["V024-V022"], list(alone))  # 관심도 소감도 없으면 바꾸는 안을 만들지 않는다.
        self.assertEqual((6.0, ["두 트랙이 함께 준비하는 진로"]), (alone["V024-V022"]["completed"], [line["label"] for line in alone["V024-V022"]["reasons"]]))
        self.reflect("V022921", topic="보안")
        self.assertEqual(["V024-V022", "V024-Y040", "V024-V021"], list(self.options()))  # 융합보안학과가 모바일소프트웨어트랙보다 가깝다.
        self.reflect("V020008", "bad", term="2025-2")
        self.assertNotIn("V024-V021", self.options())  # 맞지 않았다고 한 과목이 있는 트랙은 뒤로 간다.
        self.reflect("V020008", "good", term="2025-2")
        self.assertEqual({"good": ["데이터통신"], "bad": []}, self.options()["V024-V021"]["mood"])
        self.reflect("V022921", None)
        self.assertEqual(["V024-V022", "V024-V021"], list(self.options()))  # 잘 맞은 과목이 있으면 관심을 적지 않아도 찾는다.

    def test_the_next_courses_follow_the_reflections_inside_each_category(self):
        self.reflect("V022921", topic="ios")
        mobile = self.options()["V024-V021"]["next"]
        self.assertEqual(["Ios프로그래밍", "모바일&스마트시스템", "안드로이드프로그래밍"], [c["title"] for c in mobile])
        self.assertEqual([["더 배우고 싶은 'Ios'(과목 이름)"], [], []], [c["notes"] for c in mobile])
        self.assertEqual({"major_required"}, {c["category"] for c in mobile})


class DemoTests(ServerCase):
    def boot(self):
        self.engine = create_course_engine(self.settings.db_path)
        super().boot()

    def test_a_student_without_real_tracks_gets_no_track_comparison(self):
        client = self.session(STUDENT_2)
        self.ok(client.patch("/api/history", json=history_change(courses=[COURSE])))
        saved = self.ok(client.put("/api/reflections", json={"studentId": STUDENT_2, "term": COURSE["term"], "courseCode": COURSE["courseCode"],
                                                            "reflection": {"feeling": "good", "liked": ["presentation"]}}))
        self.assertEqual("good", saved["courses"][0]["reflection"]["feeling"])
        effect = self.ok(client.get("/api/reflections/effect", params={"term": COURSE["term"]}))
        self.assertEqual((None, "ready"), (effect["options"], effect["engineStatus"]))
        # 이미 맨 앞이던 과목은 근거가 더해져도 자리가 그대로라 적지 않는다. 근거는 추천에 나온다.
        general = [r for r in self.ok(client.get("/api/recommendations"))["courses"] if r["kind"] == "general"]
        self.assertEqual([{"effect": "up", "text": "'합성 교양 글쓰기'에서 잘 맞은 발표(수업목표)"}], general[0]["notes"])
        self.assertNotIn(general[0]["courseId"], [r["courseId"] for r in effect["up"]])
