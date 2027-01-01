"""가입한 계정의 졸업 점검·전공필수 누락·비교과 준비량. 과목과 성적은 모두 합성이고 트랙 코드만 공개 편제표의 것이다."""
from copy import deepcopy
from unittest.mock import patch

from server import catalog, db, school_records
from tests.server.support import STUDENT_2, ServerCase


def section(code, title, *allocations):
    return {"courseCode": code, "section": "A", "title": title, "credits": 3, "objective": None,
            "allocations": [{"trackCode": track, "category": category} for track, category in allocations]}


TIMETABLE = {"catalogId": "TEST-TIMETABLE", "term": "2026-2", "version": "1", "sourceStatus": "needs_review", "checkedOn": "2026-12-26", "offerings": [
    section("V024901", "합성 웹 필수 가", ("V024", "major_required")),
    section("V024902", "합성 웹 필수 나", ("V024", "major_required")),
    section("V022901", "합성 데이터 필수", ("V022", "major_required"), ("V024", "major_elective")),
    section("V020901", "합성 공통 선택", ("V022", "major_elective"), ("V024", "major_elective")),
    section("V021901", "합성 다른 트랙 필수", ("V021", "major_required")),
    section("GEN9001", "합성 교양", (None, "liberal_distribution"))]}


def grade(term, code, title, category, credits=3.0):
    return {"term": term, "courseCode": code, "title": title, "credits": credits, "category": category,
            "trackSlot": None, "status": "completed", "grade": "A0"}


COURSES = [grade("2024-1", "CTA9001", "합성 글쓰기", "liberal_required"), grade("2024-2", "V020902", "합성 기초", "major_basic"),
           grade("2025-1", "V024903", "합성 1학기 웹 필수", "major_required"), grade("2025-2", "V024901", "합성 웹 필수 가", "major_required"),
           grade("2025-2", "V020901", "합성 공통 선택", "major_elective"), grade("2026-1", "V022902", "합성 1학기 데이터 선택", "major_elective"),
           grade("2026-2", "GEN9002", "합성 봉사", "free_elective", 1.0)]
KNOWN = {"cohortYear": 2024, "admissionType": "freshman", "exceptionStatus": "standard", "graduationMonth": 202802, "courseTracks": {}}
TRACKS = {"V020902": 1, "V020901": 2, "V022902": 2}


class RealAccountCase(ServerCase):
    def setUp(self):
        super().setUp()
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            catalog.load(conn, catalog.parse(TIMETABLE), self.clock())
        self.client = self.register("student1")

    def register(self, name, **profile):
        client = self.guest()
        self.ok(client.post("/api/auth/register", json={
            "username": name, "password": "fixture-password-123", "cohortYear": 2024, "year": 3, "collegeId": "IT공과대학",
            "trackNames": ["웹공학트랙", "빅데이터트랙"], **profile}), 201)
        return client

    def me(self, client=None):
        return self.ok((client or self.client).get("/api/students/me"))

    def tell(self, client=None, **changes):
        client = client or self.client
        return client.patch("/api/students/me", json={"studentId": self.me(client)["studentId"], **KNOWN, **changes})

    def school(self, courses=COURSES, client=None, **summary):
        """학교에서 불러온 성적과 비교과. 요약 학점은 과목 학점의 합과 같다."""
        client, earned = client or self.client, sum(c["credits"] for c in courses)
        fetched = {"grades": {"courses": deepcopy(courses), "sourceUrl": school_records.INFO, "termSummaries": {},
                              "summary": {"earnedCredits": earned, "attemptedCredits": earned, "gpa": 4.0,
                                          "requiredCredits": 130.0, "requiredPoints": 800.0, **summary}},
                   "points": {"totalPoints": 300.0, "recognizedPoints": 200.0, "sourceUrl": school_records.POINTS,
                              "historyPages": 1, "historyComplete": True, "awards": [], "activities": []}}
        with patch.object(school_records, "fetch", return_value=fetched):
            preview = self.ok(client.post("/api/school-records/preview", json={"username": "fixture", "password": "fixture"}))
            self.ok(client.post("/api/school-records/apply", json={
                "token": preview["token"], "expectedHistoryVersion": 0, "studentId": self.me(client)["studentId"]}))

    def graduation(self, client=None):
        result = self.ok((client or self.client).get("/api/graduation"))
        return result, {a["areaId"]: a for a in result["areas"]}

    def plan(self, *course_ids):
        return self.ok(self.client.post("/api/roadmaps", json={"items": [{"courseId": c, "term": "2027-2"} for c in course_ids]}), 201)["roadmapId"]

    def check(self, roadmap_id):
        return self.ok(self.client.post(f"/api/roadmaps/{roadmap_id}/checks", json={"remainingTerms": 2}))

    def missing(self, **query):
        """이 파일의 합성 시간표에 있는 과목만. 공식 교육과정의 전공필수는 따로 확인한다."""
        rows = self.ok(self.client.get("/api/graduation", params=query))["missingRequirements"]
        return [m["courseCode"] for m in rows if m["courseCode"] in {o["courseCode"] for o in TIMETABLE["offerings"]}]


class AcademicProfileTests(RealAccountCase):
    def test_the_student_changes_only_the_values_that_choose_the_rules(self):
        before, other = self.me(), self.register("student2")
        saved = self.ok(self.tell(cohortYear=2021, courseTracks={"V020901": 2}))
        self.assertEqual({**before, **KNOWN, "cohortYear": 2021, "courseTracks": {"V020901": 2}}, saved)
        self.assertEqual(saved, self.me())
        self.assertNotIn("courseTracks", self.me(other))
        self.assertIsNone(self.ok(self.tell(admissionType=None))["admissionType"])  # 모름으로 되돌릴 수 있다.

    def test_shared_demo_students_and_wrong_values_are_refused(self):
        demo = self.session(STUDENT_2)
        before = self.dump()
        self.fails(self.tell(demo), 403, "ACCOUNT_ONLY")
        self.fails(self.tell(studentId=STUDENT_2), 409, "STUDENT_CHANGED")
        for wrong in ({"graduationMonth": 202803}, {"admissionType": "other"}, {"courseTracks": {"V020901": 3}}, {"primaryTrackCode": "V021"}):
            with self.subTest(wrong=wrong):
                self.fails(self.tell(**wrong), 400, "INVALID_INPUT")
        self.assertEqual(before, self.dump())


class GraduationTests(RealAccountCase):
    def test_answers_turn_unknown_areas_into_remaining_credits(self):
        self.school()
        result, areas = self.graduation()
        # 학교 화면에 적힌 총학점과 포인트는 학적을 묻기 전에도 안다.
        self.assertEqual((130, 19, 111), tuple(areas["total"][k] for k in ("minimum", "confirmed", "remaining")))
        self.assertEqual((800, 200, 600), tuple(areas["points"][k] for k in ("minimum", "confirmed", "remaining")))
        self.assertEqual({None}, {areas[a]["minimum"] for a in ("liberal", "major1", "major2")})
        self.assertEqual({"V020902": (None, None), "V020901": (None, None), "V022902": (None, 2)},
                         {c["courseCode"]: (c["slot"], c["suggestedSlot"]) for c in result["trackChoices"]})

        self.ok(self.tell())  # 학적만 알려 주면 트랙을 모르는 과목이 걸린 영역은 아직 남은 학점을 말하지 않는다.
        _, areas = self.graduation()
        self.assertEqual((31, 3, 28), tuple(areas["liberal"][k] for k in ("minimum", "confirmed", "remaining")))
        self.assertIn("일반선택", areas["liberal"]["reason"])
        self.assertEqual((39, 6, None, "needs_review"), tuple(areas["major1"][k] for k in ("minimum", "confirmed", "remaining", "status")))
        self.assertIn("9학점 더", areas["major1"]["reason"])
        self.assertEqual((6, 9), tuple(areas["majorRequired1"][k] for k in ("confirmed", "remaining")))  # 전공필수는 과목코드로 트랙이 정해진다.

        self.ok(self.tell(courseTracks=TRACKS))
        result, areas = self.graduation()
        self.assertEqual({"V020902": 1, "V020901": 2, "V022902": 2}, {c["courseCode"]: c["slot"] for c in result["trackChoices"]})
        self.assertEqual((9, 30, 6, 33), (areas["major1"]["confirmed"], areas["major1"]["remaining"], areas["major2"]["confirmed"], areas["major2"]["remaining"]))
        self.assertEqual(("met", 3), (areas["basic1"]["status"], areas["basic1"]["confirmed"]))
        self.assertEqual("needs_review", result["status"])  # 남은 학점을 알아도 졸업 가능이라고 하지 않는다.
        self.ok(self.tell(courseTracks={**TRACKS, "V020901": 0}))
        self.assertEqual(3, self.graduation()[1]["major2"]["confirmed"])  # '내 트랙 과목이 아님'은 어느 쪽에도 세지 않는다.

    def test_rules_follow_the_cohort_and_stay_open_for_transfer_students(self):
        self.school()
        for cohort, liberal, required in ((2021, 28, 15), (2017, 22, 15), (2016, None, None), (2027, None, None)):
            with self.subTest(cohort=cohort):
                self.ok(self.tell(cohortYear=cohort, courseTracks=TRACKS))
                _, areas = self.graduation()
                self.assertEqual((liberal, required), (areas["liberal"]["minimum"], areas["majorRequired1"]["minimum"]))
                self.assertEqual(130, areas["total"]["minimum"])  # 학교 화면이 이 학생에게 적어 준 값이다.
        self.ok(self.tell(admissionType="transfer"))
        self.assertEqual(("needs_review", None), tuple(self.graduation()[1]["major1"][k] for k in ("status", "minimum")))

    def test_a_first_year_without_tracks_still_sees_the_school_totals(self):
        client = self.register("student3", year=1, trackNames=[])
        self.school(COURSES[:1], client=client)
        result, areas = self.graduation(client)
        self.assertEqual((130, 3, 200), (areas["total"]["minimum"], areas["total"]["confirmed"], areas["points"]["confirmed"]))
        self.assertEqual(([], []), (result["missingRequirements"], result["trackChoices"]))


class RequiredCourseTests(RealAccountCase):
    def test_missing_required_courses_reach_every_screen_and_leave_when_planned(self):
        self.assertEqual([], self.missing())  # 이력을 불러오기 전에는 이미 들은 과목을 빠졌다고 하지 않는다.
        self.school()
        self.assertEqual(["V024902", "V022901"], self.missing())
        need = next(m for m in self.graduation()[0]["missingRequirements"] if m["courseCode"] == "V024902")
        self.assertEqual(("needs_review", "majorRequired1"), (need["sourceStatus"], need["areaId"]))
        self.assertIn("웹공학트랙 전공필수로 2026-2 시간표에 올라 있는데", need["reason"])

        roadmap = self.plan()
        issues = [i for i in self.check(roadmap)["checks"]["issues"] if i["code"] == "REQUIRED_COURSE_MISSING"]
        self.assertEqual(["needs_review"] * 2, [i["status"] for i in issues])
        self.assertIn("공식 교육과정이나 최근 시간표에 올라 있는 과목이 이수 내역과 계획에 없습니다", issues[0]["message"])
        self.ok(self.tell(courseTracks=TRACKS))  # 학적을 알려 주면 남은 학점으로 말한다.
        issues = [i for i in self.check(roadmap)["checks"]["issues"] if i["code"] == "REQUIRED_COURSE_MISSING"]
        self.assertEqual(["action_required"] * 2, [i["status"] for i in issues])
        self.assertIn("전공필수 15학점 가운데 9학점이 이수 내역과 계획에 없습니다.", issues[0]["message"])
        today = self.ok(self.client.get("/api/today", params={"roadmapId": roadmap}))["today"]
        self.assertIn("웹공학트랙 전공필수", " ".join(a["reason"] for a in [today["topAction"], *today["nextActions"]] if a))

        planned = self.plan("V024902")
        self.assertEqual(["V022901"], self.missing(roadmapId=planned))

    def test_a_course_already_taken_under_another_code_is_not_missing(self):
        self.school([*COURSES, grade("2023-2", "V999901", "합성 웹필수나", "major_required")])
        self.assertEqual(["V022901"], self.missing())

    def test_enough_required_credits_end_the_reminder(self):
        more = [grade("2023-2", f"V02491{i}", f"합성 지난 웹 필수 {i}", "major_required") for i in range(3)]
        self.school([*COURSES, *more])
        self.ok(self.tell(courseTracks=TRACKS))
        self.assertEqual("met", self.graduation()[1]["majorRequired1"]["status"])
        self.assertEqual(["V022901"], self.missing())

    def test_required_courses_lead_the_recommendations(self):
        self.school()
        courses = self.ok(self.client.get("/api/recommendations"))["courses"]
        self.assertEqual({"V024902", "V022901"}, {c["courseId"] for c in courses[:2]})
        self.assertTrue(all("전공필수로" in c["reason"] and c["kind"] == "major" for c in courses[:2]), courses[:2])


class PointTests(RealAccountCase):
    def test_progress_uses_the_target_and_points_printed_by_the_school(self):
        self.school()
        progress = self.check(self.plan())["progress"]
        self.assertEqual((800, 200, 600, 300, "verified"), tuple(progress[k] for k in (
            "targetPoints", "approvedPoints", "remainingPoints", "averagePerTerm", "sourceStatus")))

    def test_synthetic_rules_and_events_never_reach_a_registered_student(self):
        roadmap = self.plan()
        shown = self.ok(self.client.get("/api/catalog"))
        self.assertEqual(([], []), (shown["rules"], shown["calendar"]))
        progress = self.check(roadmap)["progress"]
        self.assertEqual((None, None), (progress["targetPoints"], progress["remainingPoints"]))  # 학교 자료를 불러오기 전에는 모른다.
        self.assertNotIn("synthetic", str(self.ok(self.client.get("/api/today", params={"roadmapId": roadmap}))["today"]))
