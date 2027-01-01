"""트랙 조합 추천·비교·내 트랙으로 쓰기. 과목, 성적, 계정은 모두 합성이고 트랙 코드와 선택 조건만 공개 자료의 것이다."""
from copy import deepcopy
import json
import time
from unittest.mock import patch

from server import graduation, school_records
from tests.server.fakes import fake_assistant
from tests.server.support import STUDENT_2
from tests.server.test_history import change as history_change
from tests.server.test_real_account_checks import KNOWN, RealAccountCase, grade

WEB, DATA, MOBILE, BUSINESS = "V024", "V022", "V021", "R01G"
MINE = f"{WEB}-{DATA}"
AREAS = {"basic": "basic", "required": "majorRequired", "elective": "majorElective"}


def recorded(slot, *args):
    """학교 성적표에 제1·제2트랙이 적힌 과목."""
    return {**grade(*args), "trackSlot": slot}


COURSES = [recorded(1, "2024-2", "V020902", "합성 기초", "major_basic"), recorded(1, "2025-1", "V024901", "합성 웹 필수 가", "major_required"),
           recorded(2, "2025-1", "V022901", "합성 데이터 필수", "major_required"), recorded(2, "2025-2", "V020901", "합성 공통 선택", "major_elective"),
           grade("2024-1", "CTA9001", "합성 글쓰기", "liberal_required")]


class TrackCase(RealAccountCase):
    def compare(self, *combos, client=None, status=200):
        return self.ok((client or self.client).get("/api/tracks/comparison", params={"combo": combos}), status)

    def sides(self, *combos, client=None):
        """{조합: {트랙: {구분: (이수, 계획)}}}"""
        return {c["combo"]: {side["code"]: {a["area"]: (a["completed"], a["planned"]) for a in side["areas"]} for side in c["tracks"]}
                for c in self.compare(*combos, client=client)["combos"]}

    def change(self, primary, secondary, client=None, **extra):
        client = client or self.client
        return client.put("/api/students/me/tracks", json={"studentId": self.me(client)["studentId"], "primaryTrackCode": primary, "secondaryTrackCode": secondary, **extra})

    def reload_school(self, courses):
        """다시 불러온 학교 자료를 지금 이력 위에 적용한다."""
        version = self.ok(self.client.get("/api/history"))["version"]
        fetched = {"grades": {"courses": deepcopy(courses), "sourceUrl": school_records.INFO, "termSummaries": {}, "summary": {
            "earnedCredits": sum(c["credits"] for c in courses), "attemptedCredits": 15.0, "gpa": 4.0, "requiredCredits": 130.0, "requiredPoints": 800.0}}}
        # 학교 조회는 30초에 한 번만 되므로 시계를 앞으로 돌린다.
        with patch.object(school_records, "fetch", return_value=fetched), patch("time.monotonic", return_value=time.monotonic() + 31):
            preview = self.ok(self.client.post("/api/school-records/preview", json={"username": "fixture", "password": "fixture", "includePoints": False}))
        self.ok(self.client.post("/api/school-records/apply", json={
            "token": preview["token"], "expectedHistoryVersion": version, "studentId": self.me()["studentId"]}))


class DirectoryTests(TrackCase):
    def test_accounts_and_demo_students_read_the_same_list(self):
        mine = self.ok(self.client.get("/api/tracks"))
        self.assertEqual(([WEB, DATA], "IT공과대학", True), ([t["code"] for t in mine["held"]], mine["homeUnit"], mine["canChange"]))
        self.assertTrue(all(note["message"] and note["sourceUrl"].startswith("https://www.hansung.ac.kr/") for note in mine["notes"]))
        demo = self.ok(self.session(STUDENT_2).get("/api/tracks"))
        self.assertEqual(([], None, False), (demo["held"], demo["college"], demo["canChange"]))  # 가상 트랙은 학교에 없는 트랙이다
        self.assertEqual(mine["tracks"], demo["tracks"])

    def test_a_session_is_required(self):
        for method, path in (("get", "/api/tracks"), ("get", f"/api/tracks/comparison?combo={MINE}"), ("post", "/api/tracks/recommendations"), ("put", "/api/students/me/tracks")):
            with self.subTest(path=path):
                self.fails(getattr(self.guest(), method)(path), 401, "SESSION_REQUIRED")


class ComparisonTests(TrackCase):
    def setUp(self):
        super().setUp()
        self.school(COURSES)
        self.ok(self.tell())

    def test_my_pair_shows_the_same_credits_as_the_graduation_check(self):
        self.plan("V024902", "V021901")
        _, areas = self.graduation()
        for slot, (code, amounts) in enumerate(self.sides(MINE)[MINE].items(), 1):
            for area, name in AREAS.items():
                with self.subTest(track=code, area=area):
                    official = areas[f"{name}{slot}"]
                    self.assertEqual((official["confirmed"], official["projected"]), (amounts[area][0], sum(amounts[area])))

    def test_another_pair_shows_what_moves(self):
        mine, near, far = self.compare(MINE, f"{WEB}-{BUSINESS}", f"{MOBILE}-{BUSINESS}")["combos"]
        self.assertEqual([(True, 0), (False, 0), (False, 12)], [(c["isCurrent"], c["remainingChange"]) for c in (mine, near, far)])
        self.assertEqual(("same_college", "fusion"), (mine["kind"], near["kind"]))
        # 빅데이터트랙으로 들은 두 과목은 웹공학트랙의 전공선택이기도 해서 그대로 전공으로 센다.
        self.assertEqual(([], (6.0, 0.0)), (near["lost"], self.sides(near["combo"])[near["combo"]][WEB]["elective"]))
        self.assertEqual(["합성 기초", "합성 웹 필수 가", "합성 데이터 필수", "합성 공통 선택"], [c["title"] for c in far["lost"]])

    def test_credits_of_a_pair_do_not_depend_on_the_tracks_i_hold(self):
        pairs = (MINE, f"{WEB}-{BUSINESS}", f"{MOBILE}-{DATA}")
        before = self.sides(*pairs)
        for pair in ((WEB, BUSINESS), (MOBILE, DATA), (DATA, WEB)):
            self.ok(self.change(*pair))
            with self.subTest(held=pair):
                self.assertEqual(before, self.sides(*pairs))

    def test_required_courses_and_overlap_show_what_is_taken(self):
        web = self.compare(MINE)["combos"][0]["tracks"][0]
        states = {c["title"]: c["state"] for c in web["required"]}
        self.assertEqual(("completed", "none"), (states["합성 웹 필수 가"], states["합성 웹 필수 나"]))
        shared = {c["title"]: c["state"] for c in self.compare(MINE)["combos"][0]["overlap"]}
        self.assertEqual("completed", shared["합성 공통 선택"])
        self.assertTrue(web["certificationUrl"].startswith("https://www.hansung.ac.kr/"))

    def test_grade_condition_reads_the_imported_transcript(self):
        self.ok(self.change(WEB, BUSINESS))  # 모바일이나 빅데이터를 쓰는 동안에는 이미 지난 조건이라 묻지 않는다.
        self.reload_school([*COURSES, grade("2024-1", "CTE0001", "합성 프로그래밍", "major_basic")])
        checks = self.compare(f"{WEB}-{MOBILE}")["combos"][0]["checks"]
        self.assertEqual(["met"], [c["level"] for c in checks if c["id"] == "CSE_PROGRAMMING_GRADE"])

    def test_bad_requests_are_explained(self):
        for combos, code in (([f"{WEB}-Z999"], "UNKNOWN_TRACK"), (["V024"], "UNKNOWN_TRACK"), ([f"{WEB}-{WEB}"], "SAME_TRACK")):
            with self.subTest(combos=combos):
                self.fails(self.client.get("/api/tracks/comparison", params={"combo": combos}), 400, code)
        self.fails(self.client.get("/api/tracks/comparison"), 400, "INVALID_INPUT")
        self.fails(self.client.get("/api/tracks/comparison", params={"combo": [MINE] * 4}), 400, "INVALID_INPUT")
        self.assertEqual(1, len(self.compare(MINE, MINE.lower())["combos"]))

    def test_demo_students_can_compare_without_saving_anything(self):
        client = self.session(STUDENT_2)
        before = self.dump()
        result = self.compare(MINE, client=client)
        self.assertEqual((False, None, []), (result["combos"][0]["isCurrent"], result["combos"][0]["remainingChange"], result["combos"][0]["lost"]))
        self.assertEqual(before, self.dump())


class ChangeTests(TrackCase):
    def setUp(self):
        super().setUp()
        self.school(COURSES)
        self.ok(self.tell())

    def majors(self):
        _, areas = self.graduation()
        return {name + str(slot): areas[name + str(slot)]["confirmed"] for name in AREAS.values() for slot in (1, 2)}

    def test_the_new_pair_is_used_everywhere_and_can_be_undone(self):
        before, history = self.majors(), self.ok(self.client.get("/api/history"))
        saved = self.ok(self.change(MOBILE, WEB))
        self.assertEqual(([MOBILE, WEB], ["모바일소프트웨어트랙", "웹공학트랙"], "regular_dual"), (saved["trackIds"], saved["trackNames"], saved["programPath"]))
        self.assertEqual(saved, self.me())
        self.assertEqual(KNOWN["graduationMonth"], saved["graduationMonth"])  # 고른 학적 값은 그대로다
        self.assertEqual([(t["code"], t["slot"]) for t in self.ok(self.client.get("/api/catalog"))["tracks"] if t["slot"]], [(MOBILE, 1), (WEB, 2)])
        self.assertEqual(history, self.ok(self.client.get("/api/history")))  # 이력은 바꾸지 않는다
        self.assertEqual({"basic1": 0.0, "majorRequired1": 0.0, "majorElective1": 0.0, "basic2": 3.0, "majorRequired2": 3.0, "majorElective2": 6.0}, self.majors())
        self.ok(self.change(WEB, DATA))
        self.assertEqual(before, self.majors())
        self.assertIsNone(self.me()["slotTracks"])

    def test_records_reloaded_from_school_follow_the_new_tracks(self):
        self.ok(self.change(WEB, MOBILE))
        self.assertEqual({"1": WEB, "2": DATA}, self.me()["slotTracks"])
        # 학교가 트랙을 바꾼 뒤 다시 계산한 성적: 이제 제2트랙은 모바일소프트웨어트랙이다.
        self.reload_school([*COURSES[:2], recorded(2, "2026-2", "V021901", "합성 다른 트랙 필수", "major_required"), {**COURSES[2], "category": "free_elective", "trackSlot": None},
                            COURSES[4]])
        majors = self.majors()
        self.assertEqual((3.0, 3.0), (majors["majorRequired1"], majors["majorRequired2"]))

    def test_tracks_i_chose_for_courses_move_with_their_tracks(self):
        self.ok(self.tell(courseTracks={"V020777": 2, "V020778": 1}))
        self.assertEqual({"V020777": 1}, self.ok(self.change(DATA, MOBILE))["courseTracks"])  # 빅데이터트랙이 제1트랙이 됐다
        self.assertEqual({"V020777": 2, "V020778": 1}, self.ok(self.change(WEB, DATA))["courseTracks"])
        self.ok(self.tell(courseTracks={"V020777": 0}))
        self.assertEqual({"V020777": 0}, self.ok(self.change(DATA, WEB))["courseTracks"])  # 두 트랙이 그대로면 '내 트랙 과목이 아님'도 남는다
        self.assertNotIn("V020777", self.ok(self.change(DATA, MOBILE))["courseTracks"])

    def test_courses_i_typed_follow_their_track(self):
        body = {"title": "합성 직접 과목", "credits": 3, "professor": None, "section": None, "category": "major_elective", "trackSlot": 2}
        made = self.ok(self.client.post("/api/custom-courses", json={"studentId": self.me()["studentId"], **body}), 201)
        slot = lambda: next(c for c in self.ok(self.client.get("/api/catalog"))["courses"] if c["courseId"] == made["courseId"])["custom"]["trackSlot"]
        self.ok(self.change(DATA, MOBILE))
        self.assertEqual(1, slot())
        self.ok(self.change(WEB, MOBILE))
        self.assertIsNone(slot())
        self.ok(self.change(WEB, DATA))
        self.assertEqual(2, slot())

    def test_only_the_owner_of_an_account_can_change_to_an_allowed_pair(self):
        demo = self.session(STUDENT_2)
        before = self.dump()
        self.fails(demo.put("/api/students/me/tracks", json={"studentId": STUDENT_2, "primaryTrackCode": WEB, "secondaryTrackCode": DATA}), 403, "ACCOUNT_ONLY")
        self.fails(self.change(WEB, "Z999"), 400, "UNKNOWN_TRACK")
        self.assertIn("제2트랙으로만", self.fails(self.change("Y070", WEB), 400, "TRACK_PAIR_BLOCKED")["message"])
        self.fails(self.client.put("/api/students/me/tracks", json={"studentId": STUDENT_2, "primaryTrackCode": WEB, "secondaryTrackCode": DATA}), 409, "STUDENT_CHANGED")
        self.assertEqual(before, self.dump())

    def test_a_student_without_tracks_can_set_the_first_pair(self):
        client = self.register("first-year", year=1, trackNames=[])
        self.assertEqual([], self.ok(client.get("/api/tracks"))["held"])
        saved = self.ok(self.change(WEB, BUSINESS, client))
        self.assertEqual(([WEB, BUSINESS], None), (saved["trackIds"], saved["slotTracks"]))
        self.ok(self.tell(client))
        self.assertEqual(39, self.graduation(client)[1]["major1"]["minimum"])

    def test_slots_of_a_student_without_track_codes_are_kept(self):
        course = {"courseCode": "X1", "title": "합성 과목", "credits": 3, "status": "completed", "recognitionStatus": "approved", "category": "major_elective", "trackSlot": 1}
        self.assertEqual(course, graduation.Tracks({"courseTracks": {}}, {}, [course]).taken(course))


class RecommendationTests(TrackCase):
    def setUp(self):
        self.calls = []

        def counted(name, payload):
            self.calls.append((name, payload))
            return fake_assistant(name, payload)
        self.assistant_call = counted
        super().setUp()

    def find(self, text="", client=None, status=200, **body):
        client = client or self.client
        return self.ok(client.post("/api/tracks/recommendations", json={"studentId": self.me(client)["studentId"], "text": text, "useAi": False, **body}), status)

    def test_rules_answer_from_the_words_i_wrote(self):
        before = self.dump()
        result = self.find("정보보안 쪽으로 가고 싶습니다", primaryTrackCode=WEB)
        self.assertEqual(("rules", None, []), (result["mode"], result["usage"], self.calls))
        self.assertEqual("Y040", result["picks"][0]["secondary"]["code"])
        self.assertTrue(all(pick["primary"]["code"] == WEB for pick in result["picks"]))
        self.assertTrue(any("보안" in reason["text"] for reason in result["picks"][0]["reasons"]))
        self.assertIn("CREATIVE_QUOTA", [c["id"] for c in result["picks"][0]["checks"]])
        self.assertEqual(before, self.dump())

    def test_blocked_pairs_and_my_pair_are_never_suggested(self):
        for text in ("창업을 하고 싶어요", "웹 서비스와 빅데이터", "글로벌 비즈니스"):
            result = self.find(text)
            with self.subTest(text=text):
                self.assertTrue(result["picks"])
                self.assertNotIn(MINE, [pick["combo"] for pick in result["picks"]])
                self.assertFalse([pick for pick in result["picks"] if pick["status"] == "blocked" or pick["primary"]["code"] == "Y070" or pick["secondary"]["code"].startswith("O0")])
        self.assertEqual(MINE, self.find("웹 서비스와 빅데이터")["current"]["combo"])  # 지금 조합에도 맞으면 따로 알린다

    def test_first_track_is_searched_inside_my_college_before_i_choose(self):
        client = self.register("first-year", year=1, trackNames=[])
        picks = self.find("데이터 분석", client)["picks"]
        colleges = {t["code"]: t["college"] for t in self.ok(client.get("/api/tracks"))["tracks"]}
        self.assertEqual({"IT공과대학"}, {colleges[pick["primary"]["code"]] for pick in picks})

    def test_without_words_it_uses_saved_interests_then_taken_courses(self):
        empty = self.find()
        self.assertEqual(([], None), (empty["picks"], empty["current"]))
        self.assertIn("적으면", empty["summary"])
        self.school(COURSES)
        taken = self.find()
        self.assertEqual([{"label": "웹공학트랙 이미 들은 과목", "text": "12학점을 전공으로 셀 수 있습니다."}], taken["picks"][0]["reasons"])
        self.assertIn("이미 들은 과목", taken["summary"])
        self.assertEqual([], self.find(primaryTrackCode=WEB)["picks"])  # 지금 조합 말고는 들은 과목을 쓰는 제2트랙이 없다
        self.ok(self.client.patch("/api/history", json=history_change(1, goal="회계사", courses=[])))
        self.assertIn("R01B", [pick["secondary"]["code"] for pick in self.find(primaryTrackCode=WEB)["picks"]])

    def test_unknown_words_are_said_instead_of_guessing(self):
        result = self.find("외계어낱말")
        self.assertEqual([], result["picks"])
        self.assertIn("찾지 못했습니다", result["summary"])

    def test_ai_sees_only_the_question_and_public_facts_once(self):
        self.school(COURSES)
        result = self.find("데이터 분석으로 기획", primaryTrackCode=WEB, useAi=True)
        self.assertEqual("ai", result["mode"])
        self.assertEqual(2, len(result["picks"]))  # 가짜 답의 없는 조합(C999)은 버린다
        self.assertTrue(result["picks"][0]["aiReason"].startswith("검증용 이유"))
        (name, payload), = self.calls
        self.assertEqual(("track_advice", {"request", "rows"}), (name, set(payload)))
        sent = json.dumps(payload, ensure_ascii=False)
        for private in (self.me()["studentId"], "합성", "A0", "2024", "학점", "credits"):
            self.assertNotIn(private, sent)
        again = self.find("데이터 분석으로 기획", primaryTrackCode=WEB, useAi=True)
        self.assertEqual(("cached", result["picks"], 1), (again["mode"], again["picks"], len(self.calls)))

    def test_ai_failure_falls_back_to_rules_and_says_so(self):
        self.server.__exit__(None, None, None)
        self.assistant_call = lambda name, payload: {**fake_assistant(name, payload), "text": '{"summary":"x","picks":[{"id":"T99","reason":"없는 조합"}]}'}
        self.boot()
        client = self.register("student3")
        result = self.find("데이터 분석으로 기획", client, primaryTrackCode=WEB, useAi=True)
        self.assertEqual("rules", result["mode"])
        self.assertIn("대신 AI 없이 고른 결과입니다", result["notice"])
        self.assertTrue(result["picks"])

    def test_bad_requests_are_explained(self):
        url, me = "/api/tracks/recommendations", self.me()["studentId"]
        self.fails(self.client.post(url, json={"studentId": me, "primaryTrackCode": WEB, "secondaryTrackCode": DATA}), 400, "NOTHING_TO_FIND")
        self.fails(self.client.post(url, json={"studentId": me, "primaryTrackCode": "Z999"}), 400, "UNKNOWN_TRACK")
        self.fails(self.client.post(url, json={"studentId": me, "text": "가" * 301}), 400, "INVALID_INPUT")
        self.fails(self.client.post(url, json={"studentId": STUDENT_2, "text": "웹"}), 409, "STUDENT_CHANGED")
