"""로드맵 현황: 대표 계획을 이력과 학생의 표시에 견준다. 과목과 활동은 모두 합성이다."""
from copy import deepcopy
from unittest.mock import patch

from server import school_records
from tests.server.support import STUDENT_1, STUDENT_2
from tests.server.test_history import CLUB, MAJOR, change
from tests.server.test_portfolio import AWARDS
from tests.server.test_real_account_checks import COURSES, RealAccountCase

PATH = "/api/progress"
ACTIVITIES = [{"kind": "program", "title": "합성 특강", "term": "2027-1", "points": 50}, {"kind": "program", "title": "합성 발표 모임", "term": "2027-1", "points": 20},
              {"kind": "external", "title": "합성 시험", "term": "2027-1"}, {"kind": "system", "title": "합성 제도", "term": "2027-2"}, {"kind": "after", "title": "합성 대학원", "term": "G2"},
              {"kind": "after", "title": "합성 자격증", "term": "G1"}]


class ProgressCase(RealAccountCase):
    """가입한 계정. 3학년이고 2026년 2학기까지 마쳤다."""

    def make(self, courses=(("V022901", "2027-1"), ("V024902", "2027-2")), activities=ACTIVITIES, **more):
        return self.ok(self.client.post("/api/roadmaps", json={"items": [{"courseId": code, "term": term} for code, term in courses], "activities": activities, **more}), 201)

    def board(self, client=None):
        return self.ok((client or self.client).get(PATH))

    def rows(self, board=None):
        return {row["title"]: row for term in (board or self.board())["terms"] for row in term["rows"]}

    def mark(self, title, state="done", client=None, **changes):
        client = client or self.client
        key = self.rows(self.board(client))[title]["key"]
        return client.put(PATH, json={"studentId": self.me(client)["studentId"], "key": key, "state": state, **changes})

    def states(self, board=None):
        return {title: row["state"] for title, row in self.rows(board).items()}


class BoardTests(ProgressCase):
    def test_without_a_plan_only_what_i_finished_is_shown(self):
        before = self.dump()
        board = self.board()
        self.assertEqual((None, 0, 0, [], [], False), tuple(board[k] for k in ("plan", "done", "total", "terms", "after", "pointsChecked")))
        self.assertEqual([1, 2, 3, 4], [year["year"] for year in board["years"]])
        self.assertEqual(before, self.dump())

    def test_the_main_plan_is_shown_by_term(self):
        plan = self.make()
        board = self.board()
        self.assertEqual({"roadmapId": plan["roadmapId"], "name": "1안", "version": 1}, board["plan"])
        self.assertEqual(("2026-2", 0, 6), tuple(board[k] for k in ("currentTerm", "done", "total")))
        self.assertEqual([("2027-1", ["합성 데이터 필수", "합성 특강", "합성 발표 모임", "합성 시험"]), ("2027-2", ["합성 웹 필수 나", "합성 제도"])], [(t["term"], [r["title"] for r in t["rows"]]) for t in board["terms"]])
        self.assertEqual({"key": plan["items"][0]["itemId"], "kind": "course", "title": "합성 데이터 필수", "credits": 3, "category": "major_required", "points": None, "state": "planned", "recorded": False},
                         self.rows(board)["합성 데이터 필수"])
        self.assertEqual(("program", None, None, 50), tuple(self.rows(board)["합성 특강"][k] for k in ("kind", "credits", "category", "points")))
        self.assertEqual([{"term": "G1", "title": "합성 자격증"}, {"term": "G2", "title": "합성 대학원"}], board["after"])
        # 지금 3학년이므로 2027년은 4학년이다.
        self.assertEqual({"year": 4, "earned": 0, "studying": 0, "planned": 6, "received": 0, "expected": 70, "joined": 0, "system": [{"title": "합성 제도", "state": "planned"}], "external": [{"title": "합성 시험", "state": "planned"}]},
                         board["years"][3])

    def test_my_mark_moves_the_progress_but_not_the_credits(self):
        self.make()
        graduation = self.ok(self.client.get("/api/graduation"))
        board = self.ok(self.mark("합성 데이터 필수", "applied"))
        self.assertEqual(("applied", 0), (self.states(board)["합성 데이터 필수"], board["done"]))
        board = self.ok(self.mark("합성 시험"))
        self.assertEqual(("done", 1, 6, [{"title": "합성 시험", "state": "done"}]), (self.states(board)["합성 시험"], board["done"], board["total"], board["years"][3]["external"]))
        self.assertEqual((6, 0, 70), tuple(self.ok(self.mark("합성 데이터 필수"))["years"][3][k] for k in ("planned", "earned", "expected")))
        self.assertEqual(graduation, self.ok(self.client.get("/api/graduation")))
        self.assertEqual(1, self.ok(self.client.get("/api/roadmaps"))[0]["version"])  # 표시는 계획의 저장본을 늘리지 않는다.
        self.assertEqual("planned", self.states(self.ok(self.mark("합성 시험", "planned")))["합성 시험"])

    def test_a_mark_stays_with_the_same_thing_in_the_same_term(self):
        plan = self.make()
        self.ok(self.mark("합성 특강", "applied"))
        self.ok(self.mark("합성 데이터 필수"))
        # 다른 안을 대표로 정해도 같은 학기의 같은 것이면 남고, 띄어쓰기를 고쳐도 남는다.
        other = self.make([("V022901", "2027-1")], [{"kind": "program", "title": "합성특강", "term": "2027-1"}, {"kind": "external", "title": "합성 특강", "term": "2027-1"}], name="다른 안")
        self.ok(self.client.patch(f"/api/roadmaps/{other['roadmapId']}/settings", json={"isMain": True}))
        board = self.board()
        self.assertEqual(("다른 안", {"합성 데이터 필수": "done", "합성특강": "applied", "합성 특강": "planned"}), (board["plan"]["name"], self.states(board)))
        # 학기를 옮기면 새로 하는 일이다.
        self.ok(self.client.patch(f"/api/roadmaps/{plan['roadmapId']}/settings", json={"isMain": True}))
        items = [{"itemId": i["itemId"], "courseId": i["courseId"], "term": "2027-2"} for i in plan["items"]]
        self.ok(self.client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": 1, "items": items}))
        self.assertEqual(("planned", "applied"), (self.states()["합성 데이터 필수"], self.states()["합성 특강"]))

    def test_only_what_is_in_my_main_plan_can_be_marked(self):
        plan = self.make()
        other = self.register("student2")
        after, course = (next(a["activityId"] for a in plan["activities"] if a["kind"] == "after"), plan["items"][0]["itemId"])
        before = self.dump()
        mine, theirs = self.me()["studentId"], self.me(other)["studentId"]
        self.fails(self.client.put(PATH, json={"studentId": mine, "key": after, "state": "done"}), 404, "PLAN_ITEM_NOT_FOUND")
        self.fails(other.put(PATH, json={"studentId": theirs, "key": course, "state": "done"}), 404, "PLAN_ITEM_NOT_FOUND")
        self.fails(other.put(PATH, json={"studentId": mine, "key": course, "state": "done"}), 409, "STUDENT_CHANGED")
        for wrong in ({"state": "failed"}, {"state": "recorded"}, {"extra": 1}):
            with self.subTest(wrong=wrong):
                self.fails(self.client.put(PATH, json={"studentId": mine, "key": course, "state": "done", **wrong}), 400, "INVALID_INPUT")
        self.assertEqual(before, self.dump())
        self.assertEqual(401, self.guest().get(PATH).status_code)

    def test_a_demo_mark_stays_in_one_session_and_one_student(self):
        def states(client, student):
            self.ok(client.put("/api/demo/sessions/current", json={"studentId": student}))
            plan = self.ok(client.post("/api/roadmaps", json={"items": [], "activities": [{"kind": "external", "title": "합성 시험", "term": "2027-1"}]}), 201)
            self.ok(client.patch(f"/api/roadmaps/{plan['roadmapId']}/settings", json={"isMain": True}))
            return self.states(self.board(client))["합성 시험"]
        mine, other = self.session(STUDENT_1), self.session(STUDENT_1)
        states(mine, STUDENT_1)
        self.ok(self.mark("합성 시험", client=mine))
        self.assertEqual(("done", "planned", "planned"), (states(mine, STUDENT_1), states(mine, STUDENT_2), states(other, STUDENT_1)))


class RecordTests(ProgressCase):
    """학교 자료와 적은 이력이 있는 계정."""
    def school(self, courses=COURSES, awards=AWARDS):
        activities = school_records.point_activities([(a["url"].removeprefix(school_records.POINTS), {"title": a["title"], "date": a["date"]}) for a in awards])
        earned = sum(c["credits"] for c in courses)
        fetched = {"grades": {"courses": deepcopy(courses), "sourceUrl": school_records.INFO, "termSummaries": {},
                              "summary": {"earnedCredits": earned, "attemptedCredits": earned, "gpa": 3.77, "requiredCredits": 130.0, "requiredPoints": 800.0}},
                   "points": {"totalPoints": 300.0, "recognizedPoints": 200.0, "sourceUrl": school_records.POINTS, "historyPages": 1, "historyComplete": True, "awards": deepcopy(awards), "activities": activities}}
        with patch.object(school_records, "fetch", return_value=fetched):
            preview = self.ok(self.client.post("/api/school-records/preview", json={"username": "fixture", "password": "fixture"}))
            self.ok(self.client.post("/api/school-records/apply", json={"token": preview["token"], "expectedHistoryVersion": 0, "studentId": self.me()["studentId"]}))

    def test_what_the_school_recorded_is_counted_by_year(self):
        self.school()
        years = self.board()["years"]
        self.assertTrue(self.board()["pointsChecked"])
        self.assertEqual([(1, 6, 0, 0), (2, 9, 30, 1), (3, 4, 70, 2), (4, 0, 0, 0)], [(y["year"], y["earned"], y["received"], y["joined"]) for y in years])  # 받은 날을 모르는 비교과는 어느 학년에도 넣지 않는다.

    def test_no_points_yet_is_not_the_same_as_not_checked(self):
        self.school(awards=[])
        self.assertTrue(self.board()["pointsChecked"])

    def test_a_program_i_joined_later_finishes_the_plan(self):
        self.school(awards=[*AWARDS, {**AWARDS[0], "url": AWARDS[0]["url"] + "9", "title": "합성 발표 모임", "date": "2027-03-10"}])
        self.make()
        board = self.board()
        rows = self.rows(board)
        # 2026년 5월에 한 합성 특강은 2027년 계획의 결과가 아니다.
        self.assertEqual((("planned", False), ("done", True)), tuple((rows[t]["state"], rows[t]["recorded"]) for t in ("합성 특강", "합성 발표 모임")))
        self.assertEqual((1, 50, 50), (board["done"], board["years"][3]["expected"], board["years"][3]["received"]))  # 포인트를 받은 비교과는 예정에서 뺀다.
        before = self.dump()
        self.fails(self.mark("합성 발표 모임", "planned"), 409, "RESULT_RECORDED")
        self.assertEqual(before, self.dump())

    def test_the_result_of_a_past_term_comes_from_my_history(self):
        plan = [("V022901", "registered"), ("V024902", "registered"), ("GEN9001", "completed"), ("V024901", "registered")]
        self.ok(self.client.post("/api/roadmaps", json={"items": [{"courseId": code, "term": "2026-2", "status": status} for code, status in plan]}), 201)
        self.assertEqual({"합성 데이터 필수": "applied", "합성 웹 필수 나": "applied", "합성 교양": "done", "합성 웹 필수 가": "applied"}, self.states())
        taken = [{**MAJOR, "term": "2026-2", "courseCode": "v022901", "title": "합성 예전 이름", "status": "failed"}, {**MAJOR, "term": "2026-W", "courseCode": "V024999", "title": "합성 웹 필수 나"},
                 {**MAJOR, "term": "2026-2", "courseCode": "V024901", "title": "합성 웹 필수 가", "status": "cancelled"}]
        exam = {**CLUB, "type": "certificate", "title": "합성 시험", "term": "2026-1"}
        self.ok(self.client.patch("/api/history", json=change(0, taken, [exam])))
        board = self.board()
        self.assertEqual({"합성 데이터 필수": ("failed", True), "합성 웹 필수 나": ("done", True), "합성 교양": ("done", False), "합성 웹 필수 가": ("cancelled", True)},
                         {title: (row["state"], row["recorded"]) for title, row in self.rows(board).items()})
        self.assertEqual((2, 4, 3, 3), (board["done"], board["total"], board["years"][2]["earned"], board["years"][2]["planned"]))  # 결과가 나온 계획은 계획한 학점에서 빠진다.
        self.assertEqual([{"title": "합성 시험", "state": "done"}], board["years"][2]["external"])
        self.assertEqual("planned", self.states(self.ok(self.mark("합성 교양", "planned")))["합성 교양"])
