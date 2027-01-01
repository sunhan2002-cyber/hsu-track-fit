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

    def test_objectives_of_completed_courses_explain_a_related_course(self):
        from server import db, catalog
        from tests.server.test_catalog import official
        from tests.server.test_history import change
        row = official()["offerings"][0]
        rows = [{**row, "objective": "발표와 토론을 연습한다."}, {**row, "courseCode": "TEST-102", "title": "다음 과목", "objective": "자료를 만들어 발표한다."}]
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            catalog.load(conn, catalog.parse(official(offerings=rows)), self.clock())
        client = self.session("SYN-STU-02")
        reason = lambda: next(c["reason"] for c in self.ok(client.get("/api/recommendations"))["courses"] if c["courseId"] == "TEST-102")
        self.assertNotIn("이수 과목의 수업목표", reason())
        self.ok(client.patch("/api/history", json=change(courses=[{
            "term": "2026-2", "courseCode": "TEST-101", "title": row["title"], "credits": 3, "category": "major_required",
            "trackSlot": 1, "status": "completed"}])))
        self.assertIn("이수 과목의 수업목표·참여 활동과 관련된 주제 탐색: 발표", reason())

    def test_school_reference_uses_school_tracks_without_synthetic_courses(self):
        import json
        from server import db, catalog, seed
        from tests.server.test_catalog import official
        profile = {"studentId": "SYN-SCHOOL-TEST", "cohortYear": 2026, "collegeId": None,
                   "trackIds": ["V021", "V022"], "goal": None, "isSynthetic": True,
                   "programPath": "regular_dual", "admissionType": "freshman", "exceptionStatus": "standard",
                   "primaryTrackCode": "V021", "secondaryTrackCode": "V022", "catalogMode": "school_reference"}
        data = official()
        data["offerings"][0]["allocations"][0]["trackCode"] = "V021"
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            seed.make_upsert(conn)("students", "studentId", profile)
            catalog.load(conn, catalog.parse(data), self.clock())
        client = self.session(profile["studentId"])
        result = self.ok(client.get("/api/recommendations"))
        self.assertEqual(["TEST-101"], [c["courseId"] for c in result["courses"]])
        self.assertTrue(all(c["source"]["kind"] != "synthetic" for c in result["courses"]))
        listed = self.ok(client.get("/api/catalog"))
        self.assertEqual(["TEST-101"], [c["courseId"] for c in listed["courses"] if c["offerings"]])
        self.assertEqual({"verified"}, {c["sourceStatus"] for c in listed["courses"]})  # 나머지는 공식 교육과정에만 있는 과목이다.
        self.assertEqual({"V021": 1, "V022": 2}, {track["code"]: track["slot"] for track in listed["tracks"] if track["slot"]})
        self.assertNotIn("SYN-", str(listed["tracks"]))  # 보이지 않는 합성 과목의 트랙은 고를 수 없다
        graduation = self.ok(client.get("/api/graduation"))
        self.assertNotIn("demo", graduation["rulesVersion"])
        self.assertIsNone(next(a for a in graduation["areas"] if a["areaId"] == "total")["remaining"])
