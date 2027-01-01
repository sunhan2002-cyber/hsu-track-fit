"""포트폴리오: 이수 결과와 활동, 역량의 근거, 학생이 쓴 글. 성적과 과목은 합성이다."""
from copy import deepcopy
from unittest.mock import patch

from server import school_records
from tests.server.support import STUDENT_2, ServerCase
from tests.server.test_history import CLUB, COURSE, MAJOR, change
from tests.server.test_real_account_checks import COURSES, RealAccountCase, grade

POINTS = school_records.POINTS + "/ko/program/all/view/"


def program(number, title, points, date):
    return {"title": title, "url": f"{POINTS}{number}", "points": points, "date": date}


AWARDS = [program(1, "합성 특강", 50.0, "2026-05-20"), program(2, "합성 멘토링", 30.0, "2025-11-02"), program(3, "합성 봉사", 20.0, "2026-09-01"), program(4, "합성 상담", 10.0, None)]


class PortfolioCase(ServerCase):
    def sheet(self, client=None, **query):
        return self.ok((client or self.client).get("/api/portfolio", params=query))

    def put(self, entries=(), intro="", version=0, client=None, **extra):
        client = client or self.client
        return client.put("/api/portfolio", json={"studentId": self.ok(client.get("/api/students/me"))["studentId"], "expectedVersion": version, "intro": intro,
                                                  "entries": [{"key": key, "text": text} for key, text in entries], **extra})


class WrittenByHandTests(PortfolioCase):
    """직접 적은 이력만 있는 학생."""
    def setUp(self):
        super().setUp()
        self.client = self.session(STUDENT_2)

    def save(self, version=0, courses=(COURSE, MAJOR), activities=(CLUB,)):
        return self.ok(self.client.patch("/api/history", json=change(version, courses, activities, goal="데이터 분석가", interests=["시각화"])))

    def test_an_empty_history_makes_an_empty_sheet_without_saving(self):
        before = self.dump()
        sheet = self.sheet(grades=True)
        self.assertEqual(before, self.dump())
        self.assertEqual((0, "", [], 0, [], [], [], None, []), tuple(sheet[k] for k in ("version", "intro", "entries", "earnedCredits", "terms", "courses", "activities", "points", "skills")))
        self.assertEqual([], sheet["student"]["tracks"])  # 합성 트랙에는 학교의 안내가 없다.

    def test_only_finished_courses_are_listed(self):
        rows = [COURSE, MAJOR, {**MAJOR, "term": "2025-2"}, {**MAJOR, "term": "2025-2", "courseCode": "SYN-7", "title": "합성 이론"}, {**COURSE, "courseCode": "SYN-9", "title": "합성 포기", "status": "failed"}, {**COURSE, "courseCode": "SYN-8", "title": "합성 진행", "status": "registered"}]
        activities = [CLUB, {**CLUB, "type": "contest", "title": "합성 공모전", "term": "2026-1", "level": "demonstrated", "summary": "기획을 맡음"}, {**CLUB, "type": "certificate", "title": "합성 자격증", "term": "2026-S", "skill": None, "level": None}]
        self.save(0, rows, activities)
        sheet = self.sheet(grades=True)
        self.assertEqual(("데이터 분석가", ["시각화"], False, None, None), tuple(sheet[k] for k in ("goal", "interests", "fromSchool", "gpa", "checkedAt")))
        self.assertEqual(9, sheet["earnedCredits"])  # 두 번 들은 과목은 한 번만 더한다.
        self.assertEqual([("2025-2", 1, 3, 0, None), ("2026-1", 1, 3, 3, None)], [tuple(t[k] for k in ("term", "year", "major", "general", "gpa")) for t in sheet["terms"]])
        self.assertEqual([("course:2025-2:SYN-7", "major", False), ("course:2026-1:SYN-COURSE-02", "major", True), ("course:2026-1:SYN-HIST-101", "general", True)],
                         [(c["key"], c["group"], c["fromSchool"]) for c in sheet["courses"]])  # 서버 원장과 같은 과목만 학교 기록이다.
        self.assertEqual({None}, {c["grade"] for c in sheet["courses"]})
        self.assertEqual([("합성 자격증", None), ("합성 공모전", "기획을 맡음"), ("합성 발표 동아리", None)], [(a["title"], a["summary"]) for a in sheet["activities"]])  # 언제인지 모르는 활동이 맨 뒤다.
        self.assertEqual([{"skill": "presentation", "courses": [], "activities": ["합성 공모전"]}], sheet["skills"])  # '추가 연습 필요'로 적은 활동은 근거가 아니다.

    def test_what_the_student_writes_is_kept_in_the_chosen_order(self):
        club = self.save()["activities"][0]["recordId"]
        written = [(f"activity:{club}", " 발표를 이끌었다. "), ("course:2026-1:SYN-COURSE-02", "")]
        saved = self.ok(self.put(written, " 안녕하세요 "))
        self.assertEqual({"studentId": STUDENT_2, "version": 1, "intro": "안녕하세요", "entries": [
            {"key": f"activity:{club}", "title": "합성 발표 동아리", "term": None, "text": "발표를 이끌었다."},
            {"key": "course:2026-1:SYN-COURSE-02", "title": "소프트웨어 검증 실습", "term": "2026-1", "text": ""}]}, saved)
        self.assertEqual(saved, {key: self.sheet()[key] for key in saved})
        self.assertEqual(saved["entries"][::-1], self.ok(self.put(written[::-1], version=1))["entries"])
        erased = self.ok(self.put(version=2))
        self.assertEqual((3, "", []), tuple(erased[k] for k in ("version", "intro", "entries")))

    def test_writing_outlives_the_record_until_the_student_removes_it(self):
        self.save()
        key = "course:2026-1:SYN-COURSE-02"
        self.ok(self.put([(key, "설계를 맡았다.")]))
        self.save(1, [COURSE, {**MAJOR, "status": "failed"}])  # 이수가 아니게 된 과목
        sheet = self.sheet()
        self.assertEqual(([{"key": key, "title": "소프트웨어 검증 실습", "term": "2026-1", "text": "설계를 맡았다."}], False), (sheet["entries"], key in {c["key"] for c in sheet["courses"]}))
        self.assertEqual("고침", self.ok(self.put([(key, "고침")], version=1))["entries"][0]["text"])
        self.ok(self.put(version=2))
        self.fails(self.put([(key, "")], version=3), 400, "UNKNOWN_RECORD")

    def test_wrong_writing_saves_nothing(self):
        self.save()
        self.ok(self.put(intro="처음"))
        key, before = "course:2026-1:SYN-COURSE-02", self.dump()
        self.assertEqual(1, self.fails(self.put(intro="늦은 수정"), 409, "VERSION_CONFLICT")["details"]["currentVersion"])
        self.fails(self.put([("course:2026-1:NONE", "")], version=1), 400, "UNKNOWN_RECORD")
        for wrong in ({"intro": "가" * 301}, {"entries": [(key, "가" * 501)]}, {"entries": [(key, ""), (key, "")]}, {"entries": [(f"k{n}", "") for n in range(11)]}, {"name": "이름"}):
            with self.subTest(wrong=list(wrong)):
                self.fails(self.put(version=1, **wrong), 400, "INVALID_INPUT")
        self.assertEqual(before, self.dump())

    def test_each_student_writes_their_own(self):
        self.ok(self.put(intro="내 글"))
        other = self.session(STUDENT_2)  # 같은 가상 학생을 고른 다른 방문자
        self.assertEqual((0, ""), tuple(self.sheet(other)[k] for k in ("version", "intro")))
        self.fails(self.put(intro="남의 글", client=other, studentId="SYN-STU-01"), 409, "STUDENT_CHANGED")
        self.assertEqual(401, self.guest().get("/api/portfolio").status_code)


class SchoolRecordTests(PortfolioCase, RealAccountCase):
    """학교 자료를 불러온 계정."""
    def school(self, courses=COURSES, awards=AWARDS, terms=None, version=0, elsewhere=0):
        activities = school_records.point_activities([(a["url"].removeprefix(school_records.POINTS), {"title": a["title"], "date": a["date"]}) for a in awards])
        earned = sum(c["credits"] for c in courses if c["status"] == "completed") + elsewhere
        fetched = {"grades": {"courses": deepcopy(courses), "sourceUrl": school_records.INFO, "termSummaries": terms or {},
                              "summary": {"earnedCredits": earned, "attemptedCredits": earned, "gpa": 3.77, "requiredCredits": 130.0, "requiredPoints": 800.0}},
                   "points": {"totalPoints": 300.0, "recognizedPoints": 200.0, "sourceUrl": school_records.POINTS, "historyPages": 1, "historyComplete": True, "awards": deepcopy(awards), "activities": activities}}
        with patch.object(school_records, "fetch", return_value=fetched):
            preview = self.ok(self.client.post("/api/school-records/preview", json={"username": "fixture", "password": "fixture"}))
            self.ok(self.client.post("/api/school-records/apply", json={"token": preview["token"], "expectedHistoryVersion": version, "studentId": self.me()["studentId"]}))

    def test_grades_come_only_when_the_student_asks(self):
        self.school([*COURSES, grade("2025-S", "GEN9003", "합성 계절 수업", "liberal_elective")], terms={"2025-2": {"gpa": 3.25}}, elsewhere=2)
        sheet = self.sheet()
        self.assertEqual((True, 24, None), tuple(sheet[k] for k in ("fromSchool", "earnedCredits", "gpa")))
        self.assertEqual({None}, {t["gpa"] for t in sheet["terms"]} | {c["grade"] for c in sheet["courses"]})
        sheet = self.sheet(grades=True)
        self.assertEqual((3.77, {"A0"}), (sheet["gpa"], {c["grade"] for c in sheet["courses"]}))
        self.assertEqual({"2024-1": 4.0, "2024-2": 4.0, "2025-1": 4.0, "2025-S": None, "2025-2": 3.25, "2026-1": 4.0, "2026-2": 4.0}, {t["term"]: t["gpa"] for t in sheet["terms"]})  # 학교가 적은 학기 평점을 먼저 쓴다.
        self.assertEqual((["웹공학트랙", "빅데이터트랙"], True), ([t["name"] for t in sheet["student"]["tracks"]], all(t["skills"] for t in sheet["student"]["tracks"])))

    def test_a_failed_course_lowers_the_average_but_is_not_listed(self):
        self.school([*COURSES, {**grade("2026-2", "V024909", "합성 놓친 과목", "major_elective", 1.0), "status": "failed", "grade": "F"}, {**grade("2026-1", "V024908", "합성 듣는 과목", "major_elective"), "status": "registered", "grade": None}])
        sheet = self.sheet(grades=True)
        averages = {t["term"]: t["gpa"] for t in sheet["terms"]}
        self.assertEqual((2.0, None), (averages["2026-2"], averages["2026-1"]))  # 아직 성적이 덜 나온 학기의 평점은 비운다.
        self.assertFalse({"합성 놓친 과목", "합성 듣는 과목"} & {c["title"] for c in sheet["courses"]})

    def test_school_programs_bring_their_date_and_points(self):
        self.school()
        sheet = self.sheet()
        self.assertEqual([("합성 봉사", "2026-09-01", 20, True, None), ("합성 특강", "2026-05-20", 50, True, None), ("합성 멘토링", "2025-11-02", 30, True, None), ("합성 상담", None, 10, True, None)],
                         [tuple(a[k] for k in ("title", "date", "points", "fromSchool", "summary")) for a in sheet["activities"]])  # 앱이 붙인 안내문은 싣지 않는다.
        self.assertEqual({"recognized": 200, "years": [{"year": "2025", "points": 30, "count": 1}, {"year": "2026", "points": 70, "count": 2}]}, sheet["points"])
        self.assertTrue(sheet["checkedAt"])

        mine = self.ok(self.client.get("/api/history"))
        for activity in mine["activities"]:
            activity["summary"] = "직접 적은 요약" if activity["title"] == "합성 특강" else activity["summary"]
        courses = [{k: v for k, v in c.items() if k != "recognitionStatus"} for c in mine["courses"]]
        courses[0]["credits"] = 2.0
        self.ok(self.client.patch("/api/history", json=change(mine["version"], courses, mine["activities"])))
        sheet = self.sheet(grades=True)
        self.assertEqual((False, None, 18, {None}), (sheet["fromSchool"], sheet["gpa"], sheet["earnedCredits"], {c["grade"] for c in sheet["courses"]}))  # 학교 값과 달라지면 학교 성적이라고 하지 않는다.
        self.assertEqual(1, sum(not c["fromSchool"] for c in sheet["courses"]))
        self.assertEqual({"합성 특강": "직접 적은 요약"}, {a["title"]: a["summary"] for a in sheet["activities"] if a["summary"]})
        self.assertEqual(200, sheet["points"]["recognized"])

    def test_skills_are_backed_by_the_syllabus(self):
        self.school([grade("2026-2", "GEN9002", "합성 봉사", "free_elective", 1.0), *COURSES[:2]])
        self.assertEqual([], self.sheet()["skills"])
        share = {"attendance": 20, "midterm": 30, "final": 30, "assignment": 0, "presentation": 20, "attitude": 0, "varies": False, "term": "2026-2"}
        with patch("server.course_facts.evaluation", side_effect=lambda code: share if code == "CTA9001" else None):
            self.assertEqual([{"skill": "presentation", "courses": [{"title": "합성 글쓰기", "basis": "20%"}], "activities": []}], self.sheet()["skills"])
