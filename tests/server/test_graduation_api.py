"""W2-JG-03: 비교과 계획 저장, 졸업 점검, 추천 조회, version 보호. 과목 추천 엔진만 명시적 가짜다."""
import json

from server import catalog, db, sessions
from server.config import ROOT
from tests.server.support import COURSE_1, STUDENT_1, STUDENT_2, ServerCase
from tests.server.test_history import CLUB, COURSE, MAJOR, change

BASIC = {"courseId": "SYN-BASIC-01", "term": "2027-1"}
PROGRAM = {"kind": "program", "title": "발표 실습 워크숍", "term": "2027-1"}
SUNHAN = json.loads((ROOT / "fixtures/week-02/sunhan-graduation.json").read_text(encoding="utf-8"))
SPRING = [{**COURSE}, {**MAJOR}]
AUTUMN = [{"term": "2026-2", "courseCode": "SYN-HIST-201", "title": "합성 전공 기초", "credits": 3,
           "category": "major_basic", "trackSlot": 1, "status": "registered"},
          {"term": "2026-2", "courseCode": "SYN-HIST-202", "title": "합성 전공 실습, 2분반", "credits": 2,
           "category": None, "trackSlot": None, "status": "registered"}]


class PlanCase(ServerCase):
    def add_student(self, student_id, ledger=None, **fields):
        record = {"studentId": student_id, "cohortYear": 2024, "collegeId": None, "trackIds": [], "goal": None, "isSynthetic": True, **fields}
        with db.opened(self.settings.db_path) as conn:
            conn.execute("INSERT INTO students VALUES (?, ?, ?)", (student_id, int(record["isSynthetic"]), json.dumps(record)))
            if ledger:
                conn.execute("INSERT INTO academic_ledgers VALUES (?, ?)", (student_id, json.dumps(ledger)))
        # Trusted test fixture session for non-synthetic school-rule profiles.
        # Public demo endpoints intentionally refuse personal account/profile IDs.
        client = self.guest()
        with db.opened(self.settings.db_path) as conn:
            token, _ = sessions.create(conn, student_id, self.clock())
        client.cookies.set(sessions.COOKIE,token)
        return client

    def plan(self, client):
        return self.ok(client.get("/api/roadmaps"))[0]

    def save(self, client, plan, items, **extra):
        return client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": plan["version"], "items": items, **extra})

    def graduation(self, client, **params):
        result = self.ok(client.get("/api/graduation", params=params))
        return result, {a["areaId"]: a for a in result["areas"]}

    def import_all(self, client, version=0):
        return self.ok(client.patch("/api/history", json=change(version, [*SPRING, *AUTUMN], [CLUB])))


class ActivityTests(PlanCase):
    def setUp(self):
        super().setUp()
        self.client = self.session()
        self.items = [{k: v for k, v in i.items() if k != "recognitionStatus"} for i in self.plan(self.client)["items"]]

    def test_courses_and_activities_share_one_version(self):
        self.assertEqual([], self.plan(self.client)["activities"])
        saved = self.ok(self.save(self.client, self.plan(self.client), self.items, activities=[PROGRAM, {**PROGRAM, "kind": "external"}]))
        self.assertEqual((2, ["program", "external"]), (saved["version"], [a["kind"] for a in saved["activities"]]))
        kept = self.ok(self.save(self.client, saved, self.items))  # 빠지면 그대로 둔다
        self.assertEqual((3, saved["activities"]), (kept["version"], kept["activities"]))
        edited = self.ok(self.save(self.client, kept, self.items, activities=[{**kept["activities"][1], "term": "2027-2"}]))
        self.assertEqual([{**kept["activities"][1], "term": "2027-2"}], edited["activities"])
        self.assertEqual([], self.ok(self.save(self.client, edited, self.items, activities=[]))["activities"])

    def test_a_bad_activity_also_rejects_the_courses(self):
        plan = self.ok(self.save(self.client, self.plan(self.client), self.items, activities=[PROGRAM]))
        other = self.session()
        theirs = self.ok(self.save(other, self.plan(other), [], activities=[PROGRAM]))["activities"][0]
        mine, before = plan["activities"][0], self.dump()
        for rows, code in (([theirs], "UNKNOWN_ACTIVITY"), ([mine, mine], "UNKNOWN_ACTIVITY"), ([{**PROGRAM, "kind": "club"}], "INVALID_INPUT"),
                           ([{**PROGRAM, "term": "2027"}], "INVALID_INPUT"), ([{**PROGRAM, "title": " "}], "INVALID_INPUT"),
                           ([{**PROGRAM, "term": "2026-2"}], "PLAN_TERM_PAST")):
            with self.subTest(rows=rows):
                self.fails(self.save(self.client, plan, [], activities=rows), 400, code)
        self.assertEqual(before, self.dump())

    def test_new_plans_start_at_2027_1_but_old_ones_do_not_block_edits(self):
        plan = self.plan(self.client)
        past = {"courseId": COURSE_1, "term": "2026-2"}
        error = self.fails(self.save(self.client, plan, [past]), 400, "PLAN_TERM_PAST")
        self.assertEqual({"firstPlanTerm": "2027-1"}, error["details"])
        self.fails(self.client.post("/api/roadmaps", json={"items": [past]}), 400, "PLAN_TERM_PAST")
        with db.opened(self.settings.db_path) as conn:  # 규칙이 없던 때 저장된 계획
            conn.execute("UPDATE roadmap_items SET term = '2026-2' WHERE item_id = ?", (self.items[0]["itemId"],))
        old = {**self.items[0], "term": "2026-2"}
        saved = self.ok(self.save(self.client, plan, [old, BASIC]))
        self.fails(self.save(self.client, saved, [{**old, "term": "2026-1"}]), 400, "PLAN_TERM_PAST")
        self.ok(self.save(self.client, saved, [{**past, "status": "registered"}]))


class GraduationTests(PlanCase):
    def test_sunhan_example_nine_of_fifteen(self):
        """선한 합성 예제 그대로: 이수 9 + 수강 중 3 + 계획 3 → 확정 잔여 6, 예상 잔여 0."""
        rows = [{"trackSlot": None, "term": "2026-2" if c["status"] == "registered" else "2026-1",
                 **{k: v for k, v in c.items() if k != "recognitionStatus"}} for c in SUNHAN["courses"]]
        client = self.add_student("SYN-STU-SH", {"courses": rows, "evidence": SUNHAN["evidence"], "complete": SUNHAN["ledger_complete"]}, **SUNHAN["profile"])
        before, areas = self.graduation(client)
        self.assertEqual(("needs_review", None, None), (before["status"], areas["major1"]["remaining"], before["basis"]["roadmapId"]))
        self.ok(client.patch("/api/history", json=change(courses=[{**r, "title": r["courseCode"]} for r in rows])))
        plan = self.ok(client.post("/api/roadmaps", json={"items": []}), 201)
        result, areas = self.graduation(client)
        self.assertEqual((9, 12, 6, 3), tuple(areas["major1"][k] for k in ("confirmed", "projected", "remaining", "projectedRemaining")))
        self.assertEqual([("SYN-BASIC-REGULAR", "SYN-BASIC-01", "synthetic")],
                         [(m["ruleId"], m["courseCode"], m["sourceStatus"]) for m in result["missingRequirements"]])
        self.assertTrue(result["missingRequirements"][0]["reason"])
        self.ok(self.save(client, plan, [BASIC]))
        result, areas = self.graduation(client)
        self.assertEqual((9, 15, 6, 0), tuple(areas["major1"][k] for k in ("confirmed", "projected", "remaining", "projectedRemaining")))
        self.assertEqual((1, 0, []), (areas["basic1"]["remaining"], areas["basic1"]["projectedRemaining"], result["missingRequirements"]))
        self.assertEqual((1, 2), (result["basis"]["historyVersion"], result["basis"]["roadmapVersion"]))

    def test_importing_turns_unknown_into_numbers_only_with_the_full_ledger(self):
        client = self.session(STUDENT_2)
        _, areas = self.graduation(client)
        self.assertEqual({None}, {areas[a]["remaining"] for a in ("total", "major1", "liberal", "basic1")})
        self.ok(client.patch("/api/history", json=change(courses=SPRING)))  # 원장의 일부만 가져옴
        _, areas = self.graduation(client)
        self.assertEqual((6, None, "needs_review"), tuple(areas["total"][k] for k in ("confirmed", "remaining", "status")))
        self.import_all(client, 1)
        result, areas = self.graduation(client)
        self.assertEqual((6, 18, "missing"), tuple(areas["total"][k] for k in ("confirmed", "remaining", "status")))
        self.assertEqual((3, 12), (areas["major1"]["confirmed"], areas["major1"]["remaining"]))
        self.assertEqual(["SYN-BASIC-01"], [m["courseCode"] for m in result["missingRequirements"]])
        wrong = [{**SPRING[0], "credits": 6}, *SPRING[1:], *AUTUMN]  # 학생이 학점을 부풀려 적음
        self.ok(client.patch("/api/history", json=change(2, wrong)))
        result, areas = self.graduation(client)
        self.assertEqual((3, None), (areas["total"]["confirmed"], areas["total"]["remaining"]))
        self.assertEqual(["SYN-HIST-101"], result["pendingRecognitionCourseCodes"])

    def test_unclear_plan_items_count_only_toward_the_total(self):
        client = self.session(STUDENT_2)
        self.import_all(client)
        plan = self.ok(self.save(client, self.plan(client), []))
        before = self.graduation(client)[1]
        plan = self.ok(self.save(client, plan, [{**BASIC, "courseId": c} for c in ("SYN-MAJOR-31", COURSE_1)]))
        after = self.graduation(client)[1]  # 두 트랙 공통, 이수구분 자료 없음
        self.assertEqual({"total": 6}, {name: after[name]["projected"] - area["projected"] for name, area in before.items()
                                        if area["projected"] != after[name]["projected"]})
        self.ok(self.save(client, plan, [{**BASIC, "courseId": "SYN-LIBERAL-11"}]))
        self.assertEqual(3, self.graduation(client)[1]["liberal"]["projected"])

    def test_exception_students_are_never_met(self):
        for client in (self.session("SYN-STU-03"), self.add_student("SYN-STU-NONE", cohortYear=None)):
            self.ok(client.patch("/api/history", json=change(courses=[COURSE, MAJOR])))
            result, areas = self.graduation(client)
            self.assertEqual("needs_review", result["status"])
            self.assertEqual([], result["missingRequirements"])
            self.assertEqual(["SYN-COURSE-02", "SYN-HIST-101"], result["pendingRecognitionCourseCodes"])
            for area in areas.values():
                self.assertEqual(("needs_review", None), (area["status"], area["remaining"]))
                self.assertTrue(area["reason"] and not area["confirmed"], area)

    def test_real_student_gets_official_rules_with_sources_but_no_verdict(self):
        client = self.add_student("TEST-REAL", isSynthetic=False, programPath="regular_dual", admissionType="freshman",
                                  exceptionStatus="standard", primaryTrackCode="V021", secondaryTrackCode="Y040")
        self.ok(client.patch("/api/history", json=change(courses=[COURSE])))
        result, areas = self.graduation(client)
        self.assertIn("hsu-2026-regular-dual", result["rulesVersion"])
        self.assertEqual((130, 0, None), tuple(areas["total"][k] for k in ("minimum", "confirmed", "remaining")))
        self.assertTrue(all(url.startswith("https://") for a in areas.values() for url in a["sources"]))
        view = self.ok(client.get("/api/recommendations"))
        self.assertEqual("connected", view["kind"])
        self.assertEqual({"official"}, {r["source"]["kind"] for r in view["graduation"] if r["source"]})

    def test_demo_rules_are_never_applied_to_a_real_student(self):
        client = self.add_student("TEST-WRONG", isSynthetic=False, programPath="demo_dual", primaryTrackCode="SYN-T1", exceptionStatus="standard")
        result, areas = self.graduation(client)
        self.assertEqual(("unresolved-w2", ["academic_scope"]), (result["rulesVersion"], list(areas)))

    def test_only_the_current_student_of_this_session(self):
        client, stranger = self.session(STUDENT_2), self.session(STUDENT_2)
        self.import_all(client)
        mine = self.plan(client)["roadmapId"]
        self.fails(stranger.get("/api/graduation", params={"roadmapId": mine}), 404, "ROADMAP_NOT_FOUND")
        self.assertEqual(0, self.graduation(stranger)[1]["total"]["confirmed"])
        self.ok(client.put("/api/demo/sessions/current", json={"studentId": STUDENT_1}))
        self.fails(client.get("/api/graduation", params={"roadmapId": mine}), 404, "ROADMAP_NOT_FOUND")
        basis = self.graduation(client)[0]["basis"]
        self.assertEqual((STUDENT_1, 0), (basis["studentId"], basis["historyVersion"]))
        for path in ("/api/graduation", "/api/recommendations"):
            self.fails(self.guest().get(path), 401, "SESSION_REQUIRED")


class RecommendationTests(PlanCase):
    def setUp(self):
        super().setUp()
        self.client = self.session(STUDENT_2)
        self.import_all(self.client)

    def use(self, engine):
        cookie = self.client.cookies["trackfit_session"]
        self.shutdown()
        self.engine = engine
        self.boot()
        self.client = self.guest()
        self.client.cookies.set("trackfit_session", cookie)

    def recommend(self):
        return self.ok(self.client.get("/api/recommendations"))

    def test_required_course_from_rules_and_no_writes(self):
        before = self.dump()
        result = self.recommend()
        self.assertEqual(before, self.dump())
        self.assertEqual("not_connected", result["engineStatus"])
        course, = result["courses"]
        self.assertEqual(("SYN-BASIC-01", "major", "2026-2", "past", "SYN-BASIC-REGULAR", "synthetic"),
                         (course["courseId"], course["kind"], course["term"], course["offering"], course["ruleId"], course["source"]["kind"]))
        self.assertEqual([{"type": "activity", "label": CLUB["title"], "tag": "presentation", "level": "needs-practice"}], result["observed"])
        total = next(r for r in result["graduation"] if r["ruleId"] == "SYN-TOTAL-24")
        self.assertEqual(("부족", 18), (total["status"], total["remainingCredits"]))
        checked, areas = self.graduation(self.client)
        self.assertEqual(checked["basis"], result["basis"])
        same = ("ruleId", "metric", "remaining", "projectedRemaining", "sourceStatus")
        self.assertEqual([[a[k] for k in same] for a in areas.values()], [[r[k] for k in same] for r in result["graduation"]])
        self.assertEqual({("synthetic", None)}, {(r["source"]["kind"], r["source"]["url"]) for r in result["graduation"]})
        self.ok(self.save(self.client, self.plan(self.client), [BASIC]))
        self.assertEqual([], self.recommend()["courses"])

    def test_engine_failure_keeps_rule_results(self):
        rules = self.recommend()
        good = {**rules["courses"][0], "id": "engine:1", "courseId": "SYN-LIBERAL-11", "title": "시연 발표와 토론", "kind": "general", "tags": ["presentation"], "ruleId": None}

        def broken(**_):
            raise TimeoutError("비공개프롬프트")
        engines = {"예외": broken, "형식 오류": lambda **_: [{"id": "x"}], "모르는 과목": lambda **_: [{**good, "courseId": "MADE-UP"}]}
        for name, engine in engines.items():
            with self.subTest(name), self.assertLogs("trackfit.recommendations") as logs:
                self.use(engine)
                self.assertEqual({**rules, "engineStatus": "failed"}, self.recommend())
                self.assertNotIn("비공개프롬프트", "\n".join(logs.output))
        seen = {}
        self.use(lambda **inputs: seen.update(inputs) or [good, *inputs["required"]])
        result = self.recommend()
        self.assertEqual(("ready", ["SYN-LIBERAL-11", "SYN-BASIC-01"]), (result["engineStatus"], [c["courseId"] for c in result["courses"]]))
        self.assertEqual({"student", "history", "graduation", "courses", "required"}, set(seen))

    def test_engine_ranks_but_the_server_states_the_facts(self):
        """엔진이 과목명·학기·개설·출처를 틀리게 내도 응답은 서버 과목 목록과 같아야 한다."""
        seen = {}

        def careless(*, courses, required, **_):
            seen["ids"] = {c["courseId"] for c in courses}
            return [{"id": "x", "courseId": c["courseId"], "title": "지어낸 이름", "kind": "general", "term": "2027-1", "offering": "confirmed",
                     "tags": ["writing"], "reason": "이유", "ruleId": None,
                     "source": {"label": "?", "url": "https://example.com", "checkedOn": "?", "kind": "official"}} for c in courses]
        self.use(careless)
        for course in self.recommend()["courses"]:
            self.assertEqual(("2026-2", "past", "synthetic", None), (course["term"], course["offering"], course["source"]["kind"], course["source"]["url"]))
            self.assertNotEqual("지어낸 이름", course["title"])
            self.assertEqual((["writing"], "이유"), (course["tags"], course["reason"]))
        self.assertIn("SYN-BASIC-01", seen["ids"])
        self.assertNotIn(COURSE_1, seen["ids"])  # 과목 목록에 나온 적이 없는 과목
        taken = {"term": "2026-2", "courseCode": "syn-liberal-11", "title": "시연 발표와 토론", "credits": 3, "category": None, "trackSlot": None}
        for status, offered in (("registered", False), ("completed", False), ("failed", True)):
            version = self.recommend()["basis"]["historyVersion"]
            self.ok(self.client.patch("/api/history", json=change(version, [{**taken, "status": status}])))
            self.recommend()
            self.assertEqual(offered, "SYN-LIBERAL-11" in seen["ids"], status)
        self.ok(self.save(self.client, self.plan(self.client), [BASIC]))
        self.recommend()
        self.assertNotIn("SYN-BASIC-01", seen["ids"])

    def test_unconfirmed_school_list_is_neither_demo_nor_confirmed(self):
        """팀장이 인계한 목록처럼 needs_review인 실제 과목. 합성으로도, 확정으로도 보이면 안 된다."""
        for term in ("2026-2", "2027-1"):
            listed = catalog.parse({"catalogId": f"TEST-{term}", "term": term, "version": "1", "sourceStatus": "needs_review", "checkedOn": "2026-12-20",
                                    "offerings": [{"courseCode": f"TEST-{term}", "section": "A", "title": "검사용 과목", "credits": 3,
                                                   "allocations": [{"trackCode": None, "category": "liberal_elective"}]}]})
            with db.opened(self.settings.db_path) as conn, db.transaction(conn):
                catalog.load(conn, listed, self.clock())
        self.use(lambda *, courses, **_: [{"id": c["courseId"], "courseId": c["courseId"], "title": "", "kind": "general", "term": "", "offering": "confirmed",
                                          "tags": [], "reason": "", "source": {"label": "", "checkedOn": "", "kind": "synthetic"}} for c in courses])
        self.client = self.add_student("TEST-REAL", isSynthetic=False, programPath="regular_dual", primaryTrackCode="V021", secondaryTrackCode="Y040")
        result = self.recommend()
        self.assertEqual({"TEST-2026-2": ("past", "official", "2026-2 과목 목록(확인 필요)"), "TEST-2027-1": ("unverified", "official", "2027-1 과목 목록(확인 필요)")},
                         {c["courseId"]: (c["offering"], c["source"]["kind"], c["source"]["label"]) for c in result["courses"]})

    def test_stale_recommendation_is_not_applied(self):
        basis, plan = self.recommend()["basis"], self.plan(self.client)
        self.ok(self.client.patch("/api/history", json=change(1, SPRING)))
        before = self.dump()
        error = self.fails(self.save(self.client, plan, [BASIC], expectedHistoryVersion=basis["historyVersion"]), 409, "HISTORY_CHANGED")
        self.assertEqual({"currentHistoryVersion": 2}, error["details"])
        self.assertEqual(before, self.dump())
        basis = self.recommend()["basis"]
        saved = self.ok(self.save(self.client, plan, [BASIC], expectedHistoryVersion=basis["historyVersion"], activities=[PROGRAM]))
        self.assertEqual((2, 1, 1), (saved["version"], len(saved["items"]), len(saved["activities"])))
        self.fails(self.save(self.client, plan, [], expectedHistoryVersion=basis["historyVersion"]), 409, "VERSION_CONFLICT")

    def test_switching_student_hides_the_previous_result(self):
        plan, first = self.plan(self.client), self.recommend()
        self.ok(self.client.put("/api/demo/sessions/current", json={"studentId": STUDENT_1}))
        second = self.recommend()
        self.assertEqual((STUDENT_1, [], []), (second["basis"]["studentId"], second["observed"], second["courses"]))
        self.assertNotEqual(first["basis"]["roadmapId"], second["basis"]["roadmapId"])
        self.fails(self.save(self.client, plan, [BASIC]), 404, "ROADMAP_NOT_FOUND")
        before = self.dump()
        self.fails(self.client.post("/api/roadmaps", json={"items": [], "studentId": STUDENT_2}), 409, "STUDENT_CHANGED")
        self.assertEqual(before, self.dump())
        self.ok(self.client.post("/api/roadmaps", json={"items": [], "studentId": STUDENT_1}), 201)
