from tests.server.support import ServerCase
from trackfit_courses.server_adapter import create_course_engine


class CourseApiTests(ServerCase):
    def boot(self):
        self.engine = create_course_engine(self.settings.db_path)
        super().boot()

    def test_real_recommendation_api_and_no_write(self):
        client = self.session("SYN-STU-02")
        before = self.dump()
        result = self.ok(client.get("/api/recommendations"))
        self.assertEqual("ready", result["engineStatus"])
        self.assertTrue(result["courses"])
        self.assertEqual(before, self.dump())
        general = [c for c in result["courses"] if c["kind"] == "general"]
        major = [c for c in result["courses"] if c["kind"] == "major"]
        self.assertTrue(general)
        self.assertTrue(major)
        presentation = next(c for c in general if c["courseId"] == "SYN-LIBERAL-11")
        self.assertIn("presentation", presentation["tags"])
        self.assertEqual("past", presentation["offering"])
        evidence = self.ok(client.get("/api/offerings", params={
            "term": presentation["term"], "courseId": presentation["courseId"]}))
        self.assertIn("발표", str(evidence))
        plan = self.ok(client.get("/api/roadmaps"))[0]
        saved = self.ok(client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={
            "expectedVersion": plan["version"], "expectedHistoryVersion": result["basis"]["historyVersion"],
            "items": [{"courseId": presentation["courseId"], "term": "2027-1"}]}))
        self.assertEqual([presentation["courseId"]], [i["courseId"] for i in saved["items"]])
        restored = self.ok(client.get(f"/api/roadmaps/{plan['roadmapId']}"))
        self.assertEqual(saved, restored)

    def test_goal_unknown_demo_has_tracks_and_real_engine_choices(self):
        client = self.session("SYN-STU-04")
        student = self.ok(client.get("/api/students/me"))
        self.assertIsNone(student["goal"])
        result = self.ok(client.get("/api/recommendations"))
        self.assertEqual("ready", result["engineStatus"])
        self.assertEqual({"major", "general"}, {c["kind"] for c in result["courses"]})
