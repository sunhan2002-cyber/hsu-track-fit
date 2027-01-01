"""계획한 비교과로 받을 예정 포인트. 학교가 인정한 포인트와 섞이지 않고 예상에만 더해지는지 본다. 공고와 기록은 모두 합성이다."""
import json
from unittest.mock import patch

from server import db
from tests.server.support import STUDENT_2
from tests.server.test_history import change as history_change
from tests.server.test_real_account_checks import RealAccountCase

CONTEST = {"kind": "program", "title": "합성 공모전", "term": "2027-1", "points": 50}
CLUB = {"kind": "program", "title": "합성 독서 모임", "term": "2027-2"}
TRIP = {"kind": "external", "title": "합성 봉사", "term": "2027-1"}


def planned(*activities, **extra):
    return {"items": [], "activities": list(activities), **extra}


class PlannedPointsTests(RealAccountCase):
    def setUp(self):
        super().setUp()
        self.school()  # 기준 800포인트 가운데 200포인트를 인정받았다.

    def make(self, *activities, client=None, status=201):
        return self.ok((client or self.client).post("/api/roadmaps", json=planned(*activities)), status)

    def area(self):
        area = self.graduation()[1]["points"]
        return tuple(area[key] for key in ("confirmed", "projected", "remaining", "projectedRemaining", "status")), area["reason"]

    def progress(self, plan, **draft):
        progress = self.ok(self.client.post(f"/api/roadmaps/{plan['roadmapId']}/checks", json={"remainingTerms": 2, **draft}))["progress"]
        return tuple(progress[key] for key in ("approvedPoints", "plannedPoints", "remainingPoints", "projectedRemainingPoints", "averagePerTerm", "status"))

    def test_planned_points_are_only_added_to_the_outlook(self):
        plan = self.make(CONTEST, CLUB, TRIP)
        self.assertEqual([50, None, None], [a["points"] for a in plan["activities"]])
        numbers, reason = self.area()
        self.assertEqual((200.0, 250.0, 600.0, 550.0, "missing"), numbers)
        self.assertIn("예정 포인트는 예상에만 더했습니다", reason)
        self.assertEqual((200.0, 50.0, 600.0, 550.0, 300, "in_progress"), self.progress(plan))
        # 저장하지 않은 편집본도 점검한다. 예정만으로 기준을 넘어도 목표를 채웠다고 하지 않는다.
        self.assertEqual((200.0, 700.0, 600.0, 0.0, 300, "in_progress"), self.progress(plan, **planned({**CONTEST, "points": 700})))
        self.assertEqual((200.0, 50.0, 600.0, 550.0, 300, "in_progress"), self.progress(plan, items=[]))  # 활동을 보내지 않으면 저장된 활동이다.
        self.assertEqual((200.0, 0.0, 600.0, 600.0, 300, "in_progress"), self.progress(plan, **planned()))

    def test_a_plan_without_points_says_nothing_about_them(self):
        self.make(CLUB, TRIP)
        numbers, reason = self.area()
        self.assertEqual((200.0, 200.0, 600.0, 600.0, "missing"), numbers)
        self.assertNotIn("예정 포인트", reason)

    def test_a_program_already_joined_or_a_past_term_is_not_counted_again(self):
        self.make(CONTEST, {**CLUB, "points": 30})
        self.assertEqual(280.0, self.area()[0][1])
        mine = self.ok(self.client.get("/api/history"))
        courses = [{k: c[k] for k in ("recordId", "term", "courseCode", "title", "credits", "category", "trackSlot", "status")} for c in mine["courses"]]
        self.ok(self.client.patch("/api/history", json=history_change(mine["version"], courses, [
            {"type": "program", "title": "합성  공모전"}, {"type": "club", "title": "합성 독서 모임"}])))  # 동아리 기록은 비교과 참여가 아니다.
        self.assertEqual(230.0, self.area()[0][1])
        with patch("server.graduation.FIRST_PLAN_TERM", "2028-1"):
            self.assertEqual(200.0, self.area()[0][1])

    def test_points_follow_the_plan_into_copies_versions_comparisons_and_the_sheet(self):
        plan = self.make(CONTEST, TRIP)
        copied = self.ok(self.client.post("/api/roadmaps", json={"copyFrom": plan["roadmapId"]}), 201)
        self.assertEqual([50, None], [a["points"] for a in copied["activities"]])
        kept = [{k: a[k] for k in ("activityId", "kind", "title", "term", "points")} for a in copied["activities"]]
        changed = self.ok(self.client.patch(f"/api/roadmaps/{copied['roadmapId']}", json={"expectedVersion": 1, **planned({**kept[0], "points": 20}, kept[1])}))
        self.assertEqual([20, None], [a["points"] for a in changed["activities"]])
        self.assertEqual([20, 50], [v["activities"][0]["points"] for v in self.ok(self.client.get(f"/api/roadmaps/{copied['roadmapId']}/versions"))])
        plans = self.ok(self.client.get("/api/roadmaps/comparison", params={"id": [plan["roadmapId"], copied["roadmapId"]]}))["plans"]
        points = [next(a for a in p["areas"] if a["areaId"] == "points") for p in plans]
        self.assertEqual([("points", 800.0, 250.0), ("points", 800.0, 220.0)], [(a["metric"], a["minimum"], a["projected"]) for a in points])
        sheet = self.ok(self.client.get("/api/consultation", params={"roadmapId": plan["roadmapId"]}))
        self.assertEqual([50, None], [a["points"] for a in sheet["plan"]["terms"][0]["activities"]])

    def test_versions_saved_before_points_still_open(self):
        plan = self.make(TRIP)
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            old = {"items": [], "activities": [{k: v for k, v in plan["activities"][0].items() if k != "points"}]}
            conn.execute("UPDATE roadmap_versions SET record_json = ?", (json.dumps(old, ensure_ascii=False),))
        self.assertIsNone(self.ok(self.client.get(f"/api/roadmaps/{plan['roadmapId']}/versions"))[0]["activities"][0]["points"])

    def test_wrong_points_are_refused(self):
        before = self.dump()
        for wrong in ({**TRIP, "points": 10}, {**CONTEST, "points": 0}, {**CONTEST, "points": 1001}, {**CONTEST, "points": 1.5}, {**CONTEST, "points": "많이"}):
            with self.subTest(wrong=wrong):
                self.fails(self.client.post("/api/roadmaps", json=planned(wrong)), 400, "INVALID_INPUT")
        self.assertEqual(before, self.dump())

    def test_a_demo_student_sees_the_same_rule(self):
        demo = self.session(STUDENT_2)
        plan = self.make(CONTEST, client=demo)
        area = next(a for a in self.ok(demo.get("/api/graduation", params={"roadmapId": plan["roadmapId"]}))["areas"] if a["areaId"] == "points")
        self.assertEqual(50.0, area["projected"] - area["confirmed"])
        progress = self.ok(demo.post(f"/api/roadmaps/{plan['roadmapId']}/checks", json={}))["progress"]
        self.assertEqual((0.0, 50.0, 400.0, 350.0), tuple(progress[k] for k in ("approvedPoints", "plannedPoints", "remainingPoints", "projectedRemainingPoints")))
