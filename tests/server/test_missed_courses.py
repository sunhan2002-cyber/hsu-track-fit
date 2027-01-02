"""수강신청을 하지 못한 과목: 계획의 학점에서 빼기, 대안, 설명, 상담 자료. 과목은 학교가 공개한 교육과정의 것이거나 합성이다."""
import json
import sqlite3
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from server import catalog, db, graduation, plan_results
from tests.server.fakes import fake_assistant
from tests.server.support import STUDENT_1, ServerCase
from tests.server.test_plan_checks import BASICS, PLAN, STUDENT, PlanCheckCase, items
from tests.server.test_history import change
from tests.server.test_progress import ProgressCase
from tests.server.test_real_account_checks import TIMETABLE, section
from trackfit_courses.server_adapter import create_course_engine

ELECTIVE = "V020007"  # 객체지향언어2, 두 트랙의 전공선택, 2학년 2학기


class MissedCase(PlanCheckCase):
    def setUp(self):
        self.sent, self.broken = [], False

        def call(name, payload):
            self.sent.append(payload)
            return {**fake_assistant(name, payload), **({"text": "{}"} if self.broken else {})}
        self.assistant_call = call
        super().setUp()

    def mark(self, code, state="failed"):
        key = next(i["itemId"] for i in self.roadmap["items"] if i["courseId"] == code)
        return self.ok(self.client.put("/api/progress", json={"studentId": STUDENT, "key": key, "state": state}))

    def rows(self, roadmap=None):
        """저장된 과목을 편집본으로 보낼 때의 모양."""
        return [{key: item[key] for key in ("itemId", "courseId", "term")} for item in (roadmap or self.roadmap)["items"]]

    def save(self, rows, version, reason=None):
        self.roadmap = self.ok(self.client.patch(self.url, json={"expectedVersion": version, "items": rows, "reason": reason}))
        return self.roadmap

    def state(self, code):
        key = next(i["itemId"] for i in self.ok(self.client.get(self.url))["items"] if i["courseId"] == code)
        return next(row["state"] for term in self.ok(self.client.get("/api/progress"))["terms"] for row in term["rows"] if row["key"] == key)

    def required(self, number=2):
        return next(a for a in self.ok(self.client.get("/api/graduation"))["areas"] if a["areaId"] == f"majorRequired{number}")["projected"]


class CreditTests(MissedCase):
    """듣지 못한 과목은 저장된 계획에 그대로 남지만 학점에는 세지 않는다."""

    def read(self):
        """계획의 학점을 쓰는 화면들이 받는 값. 로드맵 현황, 계획 비교, 상담 자료, 트랙 비교, 졸업 점검의 순서다."""
        board, other = self.ok(self.client.get("/api/progress")), self.ok(self.client.get("/api/roadmaps"))[1]["roadmapId"]
        compared = self.ok(self.client.get("/api/roadmaps/comparison", params={"id": [self.roadmap["roadmapId"], other]}))["plans"]
        sheet = self.ok(self.client.get("/api/consultation"))
        combo = self.ok(self.client.get("/api/tracks/comparison", params={"combo": "V021-V022"}))["combos"][0]
        return {"progress": sum(year["planned"] for year in board["years"]), "comparison": [p["plannedCredits"] for p in compared], "sheet": sheet["plan"]["plannedCredits"],
                "term": next(t["credits"] for t in sheet["plan"]["terms"] if t["term"] == "2027-2"), "checks": self.check()["credits"]["plannedCredits"], "required": self.required(), "tracks": combo}

    def test_a_missed_course_leaves_every_count_of_planned_credits(self):
        self.ok(self.client.post("/api/roadmaps", json={"copyFrom": self.roadmap["roadmapId"]}), 201)
        before, saved = self.read(), self.ok(self.client.get("/api/roadmaps"))
        self.assertEqual((45, [45, 45], 45, 18, 15), tuple(before[k] for k in ("progress", "comparison", "sheet", "term", "required")))
        self.mark(BASICS)
        self.assertEqual("failed", self.state(BASICS))
        after = self.read()
        # 같은 학기에 같은 과목을 담은 다른 안도 함께 줄어든다.
        self.assertEqual((42, [42, 42], 42, 15, 12), tuple(after[k] for k in ("progress", "comparison", "sheet", "term", "required")))
        self.assertEqual(before["checks"] - 3, after["checks"])
        self.assertNotEqual(before["tracks"], after["tracks"])
        self.assertEqual(saved, self.ok(self.client.get("/api/roadmaps")))  # 저장된 계획과 저장본 번호는 그대로다.
        missed = next(i["itemId"] for i in self.roadmap["items"] if i["courseId"] == BASICS)
        self.assertEqual([missed], self.ok(self.client.get("/api/graduation"))["basis"]["missedItemIds"])
        self.mark(BASICS, "planned")
        self.assertEqual(before, self.read())
        self.assertEqual([], self.ok(self.client.get("/api/graduation"))["basis"]["missedItemIds"])

    def test_applied_and_finished_marks_do_not_change_the_plan(self):
        before = self.required()
        for state in ("applied", "done"):
            self.mark(BASICS, state)
            self.assertEqual((before, []), (self.required(), self.check()["issues"]))

    def test_only_courses_can_fail_or_be_cancelled(self):
        plan = self.ok(self.client.patch(self.url, json={"expectedVersion": 1, "items": items(*PLAN), "activities": [{"kind": "program", "title": "합성 특강", "term": "2027-2"}]}))
        for state in ("failed", "cancelled"):
            self.fails(self.client.put("/api/progress", json={"studentId": STUDENT, "key": plan["activities"][0]["activityId"], "state": state}), 400, "COURSES_ONLY")
        self.assertEqual([], self.sql("SELECT * FROM plan_marks"))


class AlternativeTests(MissedCase):
    """실패를 반영하면 이후 학기의 영향과 대안이 나오고, 학생이 골라 저장하면 이유와 함께 새 저장본이 된다."""

    def test_a_required_course_gets_alternatives_that_solve_the_shortage_too(self):
        self.mark(BASICS)
        issues = self.check()["issues"]
        self.assertEqual(["COURSE_MISSED", "REQUIRED_COURSE_MISSING"], [i["code"] for i in issues])
        missed, short = issues
        self.assertEqual(("action_required", "PLAN-RESULT", "verified"), (missed["status"], missed["ruleId"], missed["sourceStatus"]))
        self.assertEqual("2027년 2학기에 빅데이터기초를 수강신청하지 못했습니다. 빅데이터트랙 전공필수 과목입니다. 이 과목을 빼면 그 학기 계획은 15학점입니다. "
                         "과목 자료로 보면 다음에는 2028년 2학기에 열립니다.", missed["message"])
        self.assertEqual((missed["key"], []), (short["fixedWith"], short["fixes"]))  # 어느 대안으로도 함께 풀린다.
        self.assertEqual(["A", "B", "C"], [fix["id"] for fix in missed["fixes"]])
        later, fill, _ = missed["fixes"]
        self.assertEqual(("2028년 2학기로 미루기", [("move", "2027-2", "2028-2")]), (later["title"], [(c["op"], c["from"], c["to"]) for c in later["changes"]]))
        self.assertEqual([{"term": "2027-2", "before": 15, "after": 15}, {"term": "2028-2", "before": 6, "after": 9}], later["terms"])
        self.assertEqual({"label": "빅데이터트랙 전공필수", "minimum": 15, "before": 12, "after": 15}, later["requirement"])
        self.assertEqual([("move", BASICS, "2028-2"), ("add", "2027-2")], [(fill["changes"][0]["op"], fill["changes"][0]["courseId"], fill["changes"][0]["to"]), (fill["changes"][1]["op"], fill["changes"][1]["to"])])
        self.assertIn("교육과정 2학년 2학기", fill["changes"][1]["note"])
        self.assertEqual({"term": "2027-2", "before": 15, "after": 18}, fill["terms"][0])
        for fix in missed["fixes"]:
            self.assertEqual((True, [short["message"]], []), (fix["solved"], fix["alsoSolved"], fix["newIssues"]))
            self.assertEqual([], self.check(self.apply(self.rows(), fix))["issues"])

    def test_an_elective_can_be_swapped_for_another(self):
        self.mark(ELECTIVE, "cancelled")
        issue = self.issue("COURSE_MISSED")
        self.assertTrue(issue["message"].startswith("2027년 2학기에 객체지향언어2를 취소했습니다. 이 과목을 빼면"))
        self.assertEqual([["move"], ["remove", "add"], ["remove", "add"]], [[c["op"] for c in fix["changes"]] for fix in issue["fixes"]])
        added = [fix["changes"][1] for fix in issue["fixes"][1:]]
        self.assertEqual([3, 3], [c["credits"] for c in added])
        self.assertFalse({c["courseId"] for c in added} & {i["courseId"] for i in self.roadmap["items"]})  # 이미 계획한 과목은 권하지 않는다.
        self.assertTrue(all("전공선택" in c["note"] for c in added))

    def test_applying_an_alternative_keeps_the_old_plan_and_the_reason(self):
        self.mark(BASICS)
        fix, first = self.issue("COURSE_MISSED")["fixes"][1], self.roadmap
        saved = self.save(self.apply(self.rows(), fix), 1, fix["title"])
        self.assertEqual(([], 2, "planned"), (self.check()["issues"], saved["version"], self.state(BASICS)))
        new, old = self.ok(self.client.get(f"{self.url}/versions"))
        self.assertEqual((fix["title"], 1), (new["reason"], old["version"]))
        self.assertEqual(first["items"], old["items"])  # 원래 계획으로 되돌릴 수 있다.
        # 되돌리면 그 학기에 하지 못했다는 표시도 그대로 있다.
        self.save([{"courseId": item["courseId"], "term": item["term"]} for item in old["items"]], 2)
        self.assertEqual("failed", self.state(BASICS))

    def test_a_draft_is_checked_with_what_really_happened(self):
        self.mark(BASICS)
        moved = [{**item, "term": "2028-2"} if item["courseId"] == BASICS else item for item in self.rows()]
        self.assertEqual([], self.check(moved)["issues"])
        again = [*self.rows(), {"itemId": "new", "courseId": BASICS, "term": "2028-2"}]  # 못 들은 것을 두고 다른 학기에 다시 담았다.
        issue, = self.check(again)["issues"]
        self.assertEqual((["듣지 못한 학기에서만 빼기"], ["COURSE_MISSED"]), ([fix["title"] for fix in issue["fixes"]][:1], [issue["code"]]))
        self.assertEqual([], self.check(self.apply(again, issue["fixes"][0]))["issues"])

    def test_a_term_i_missed_twice_is_not_suggested_again(self):
        self.mark(BASICS)
        fix = self.issue("COURSE_MISSED")["fixes"][0]
        self.save(self.apply(self.rows(), fix), 1)
        self.mark(BASICS)
        issue = self.issue("COURSE_MISSED")
        self.assertIn("2028년 2학기에 빅데이터기초를 수강신청하지 못했습니다.", issue["message"])
        self.assertEqual("2029년 2학기로 미루기", issue["fixes"][0]["title"])
        draft = [item for item in self.rows() if item["courseId"] != BASICS]  # 계획에서 아주 빼도 못 들은 두 학기는 다시 권하지 않는다.
        self.assertEqual({"2029-2"}, {c["to"] for fix in self.issue("REQUIRED_COURSE_MISSING", draft)["fixes"] for c in fix["changes"] if c["courseId"] == BASICS})
        suggested = {row["courseCode"]: row["suggestedTerm"] for row in self.ok(self.client.get("/api/graduation"))["missingRequirements"]}
        self.assertEqual("2029-2", suggested[BASICS])

    def test_a_term_i_applied_for_can_still_be_suggested(self):
        self.mark(BASICS, "applied")
        draft = [item for item in self.rows() if item["courseId"] != BASICS]
        self.assertEqual("2027-2", self.issue("REQUIRED_COURSE_MISSING", draft)["fixes"][0]["changes"][-1]["to"])

    def test_a_problem_only_one_alternative_solves_keeps_its_own_fixes(self):
        """객체지향언어1을 미루면 이어지는 객체지향언어2가 제 학기로 옮겨지지만, 다른 과목으로 바꾸면 그대로다."""
        self.save([*(row for row in self.rows() if row["courseId"] != ELECTIVE), {"courseId": "V020001", "term": "2028-1"}, {"courseId": ELECTIVE, "term": "2029-1"}], 1)
        self.mark("V020001")
        missed, moved = self.issue("COURSE_MISSED"), self.issue("OFFERING_MISMATCH")
        self.assertEqual([[moved["message"]], [], []], [fix["alsoSolved"] for fix in missed["fixes"]])
        self.assertEqual((None, True), (moved["fixedWith"], bool(moved["fixes"])))

    def test_a_term_that_is_over_cannot_be_filled(self):
        def titles(year, month):
            self.clock.now = self.clock.now.replace(year=year, month=month)
            self.client = self.session(STUDENT)
            self.roadmap = self.ok(self.client.post("/api/roadmaps", json={"items": items(*PLAN)}), 201)
            self.url = f"/api/roadmaps/{self.roadmap['roadmapId']}"
            self.mark(ELECTIVE)
            return [fix["title"] for fix in self.issue("COURSE_MISSED")["fixes"]]
        self.assertEqual(3, len(titles(2027, 12)))  # 2027년 2학기 중
        self.assertEqual(["2028년 2학기로 미루기", "계획에서 빼기"], titles(2028, 3))

    def test_the_week_plan_and_the_counselling_sheet_ask_about_it(self):
        self.mark(BASICS)
        self.assertIn("빅데이터기초를 수강신청하지 못했습니다", str(self.ok(self.client.get("/api/today"))["today"]))
        sheet = self.ok(self.client.get("/api/consultation"))
        question = next(q for q in sheet["questions"] if q["id"] == "missed")
        self.assertEqual("빅데이터기초는 언제 다시 듣거나 어떤 과목으로 바꾸는 것이 좋을까요?", question["text"])
        self.assertNotIn("빅데이터기초", [c["title"] for term in sheet["plan"]["terms"] for c in term["courses"]])
        # 다른 학기에 다시 담았으면 묻지 않는다.
        self.save([*self.rows(), {"courseId": BASICS, "term": "2028-2"}], 1)
        self.assertNotIn("missed", [q["id"] for q in self.ok(self.client.get("/api/consultation"))["questions"]])

    def test_the_alternatives_are_explained_with_calculated_facts_only(self):
        self.mark(BASICS)
        issue, self.broken = self.issue("COURSE_MISSED"), True
        plain = self.ok(self.client.post(f"{self.url}/fixes/explanation", json={"key": issue["key"]}))
        name = issue["fixes"][1]["changes"][1]["title"]
        self.assertEqual("rules", plain["mode"])
        self.assertEqual("세 안 모두 이 문제를 풉니다. 바꾸는 과목과 학기가 다릅니다.", plain["summary"])
        self.assertEqual("듣지 못한 과목을 2028년 2학기에 다시 듣습니다. 2027년 2학기의 빈자리는 그대로 둡니다. 바뀌는 학기 가운데 2027년 2학기가 15학점으로 가장 많습니다.", plain["options"][0]["text"])
        self.assertIn(f"2027년 2학기의 빈자리에는 {name}", plain["options"][1]["text"])
        self.mark(BASICS, "planned")
        self.mark(ELECTIVE)
        swapped = self.ok(self.client.post(f"{self.url}/fixes/explanation", json={"key": self.issue("COURSE_MISSED")["key"]}))
        self.assertTrue(swapped["options"][1]["text"].startswith("듣지 못한 과목을 2027년 2학기에서 뺍니다. 2027년 2학기의 빈자리에는"))
        self.mark(ELECTIVE, "planned")
        self.mark(BASICS)
        self.broken = False
        self.clock.advance(minutes=2)
        told = self.ok(self.client.post(f"{self.url}/fixes/explanation", json={"key": issue["key"]}))
        self.assertEqual(("ai", ["A", "B", "C"]), (told["mode"], [o["id"] for o in told["options"]]))
        self.assertEqual("계획한 과목을 수강신청하지 못했거나 취소했다.", self.sent[-1]["problem"])
        self.assertNotIn(STUDENT, str(self.sent[-1]))


class AccountTests(ProgressCase):
    """가입한 계정. 추천 화면과 같은 순서로 대신할 과목을 고른다."""

    def boot(self):
        self.engine = create_course_engine(self.settings.db_path)
        super().boot()

    def issue(self, plan):
        issues = self.ok(self.client.post(f"/api/roadmaps/{plan['roadmapId']}/checks", json={}))["checks"]["issues"]
        return next(i for i in issues if i["code"] == "COURSE_MISSED")

    def test_the_place_is_filled_in_the_order_of_my_recommendations(self):
        offerings = [section("V022911", "합성 영상처리", ("V022", "major_elective")), {**section("V022912", "합성 팀 과제", ("V022", "major_elective")), "objective": "발표와 토론을 연습한다."},
                     section("V022913", "합성 데이터 현장실습", ("V022", "major_elective")), section("V022914", "합성 운영체제", ("V022", "major_elective"))]
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            catalog.load(conn, catalog.parse({**TIMETABLE, "catalogId": "TEST-MORE", "offerings": offerings}), self.clock())
        plan = self.make([("V022914", "2027-2")])
        for interests, first in (([], "V020901"), (["발표"], "V022912")):
            with self.subTest(interests=interests):
                self.ok(self.client.patch("/api/history", json=change(self.ok(self.client.get("/api/history"))["version"], interests=interests)))
                ranked = [c["courseId"] for c in self.ok(self.client.get("/api/recommendations"))["courses"] if c["courseId"] in ("V020901", "V022911", "V022912")]
                self.ok(self.mark("합성 운영체제", "failed"))
                # 4학년 2학기라 미룰 학기가 없고, 현장실습은 신청하는 절차가 따로 있어 권하지 않는다.
                self.assertEqual([first, ranked], [ranked[0], [fix["changes"][1]["courseId"] for fix in self.issue(plan)["fixes"]]])

    def record(self, status):
        """계획한 학기의 성적이 이력에 들어온 뒤. 지금 서버는 2027-1 전의 이력만 받으므로 DB에 바로 넣는다."""
        student = self.me()["studentId"]
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            owner, saved = conn.execute("SELECT owner_id, record_json FROM histories WHERE student_id = ?", (student,)).fetchone()
            saved = json.loads(saved)
            saved["courses"] = [*(c for c in saved["courses"] if c["term"] != "2027-1"), {"recordId": "r-new", "term": "2027-1", "courseCode": "V022901", "title": "합성 데이터 필수", "credits": 3, "category": "major_required", "trackSlot": 2, "status": status, "grade": None}]
            conn.execute("UPDATE histories SET record_json = ? WHERE owner_id = ?", (json.dumps(saved), owner))
        return SimpleNamespace(owner_id=owner, student_id=student)

    def test_what_my_history_says_wins_over_my_mark(self):
        plan = self.make()
        self.ok(self.client.patch("/api/history", json=change(0)))
        self.ok(self.mark("합성 데이터 필수", "failed"))
        self.assertEqual(3, self.board()["years"][3]["planned"])

        def asked():
            return {q["id"] for q in self.ok(self.client.get("/api/consultation"))["questions"]} & {"missed", "retake"}
        self.assertEqual({"missed"}, asked())
        self.record("registered")
        row = self.rows()["합성 데이터 필수"]
        self.assertEqual(("applied", True), (row["state"], row["recorded"]))
        self.assertEqual([], self.ok(self.client.get("/api/graduation"))["basis"]["missedItemIds"])
        scope = self.record("failed")
        self.assertTrue(self.issue(plan)["message"].startswith("2027년 1학기에 합성 데이터 필수를 이수하지 못했습니다."))
        self.assertEqual({"retake"}, asked())
        with db.opened(self.settings.db_path) as conn:
            case = graduation.Case(conn, scope)
        # 학기 돌아보기는 그 학기의 성적이 나오기 전과 견주므로, 그때는 아직 듣는 중이다.
        self.assertEqual(["failed", "planned"], [when.actual(plan)["items"][0]["status"] for when in (case, case.before("2027-1"))])

    def test_the_track_of_a_missed_course_is_not_asked(self):
        self.make([("V020901", "2027-1")])

        def asked():
            return "V020901" in {c["courseCode"] for c in self.ok(self.client.get("/api/graduation"))["trackChoices"]}
        self.assertTrue(asked())
        self.ok(self.mark("합성 공통 선택", "failed"))
        self.assertFalse(asked())

    def test_another_student_keeps_their_own_plan(self):
        other = self.register("student2")
        self.ok(other.post("/api/roadmaps", json={"items": [{"courseId": "V022901", "term": "2027-1"}]}), 201)
        self.make([("V022901", "2027-1")])
        self.ok(self.mark("합성 데이터 필수", "failed"))
        self.assertEqual(("failed", "planned"), (self.states()["합성 데이터 필수"], self.states(self.board(other))["합성 데이터 필수"]))

    def test_demo_students_get_alternatives_too(self):
        client = self.session(STUDENT_1)
        plan = self.ok(client.get("/api/roadmaps"))[0]
        more = [{"courseId": code, "term": "2027-1"} for code in ("SYN-MAJOR-11", "SYN-LIBERAL-11")]
        self.ok(client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": plan["version"], "items": [*({key: i[key] for key in ("itemId", "courseId", "term")} for i in plan["items"]), *more]}))
        rows = [row for term in self.board(client)["terms"] for row in term["rows"] if row["kind"] == "course"]
        for row in rows:
            self.ok(client.put("/api/progress", json={"studentId": STUDENT_1, "key": row["key"], "state": "failed"}))
        issues = [i for i in self.ok(client.post(f"/api/roadmaps/{plan['roadmapId']}/checks", json={}))["checks"]["issues"] if i["code"] == "COURSE_MISSED"]
        self.assertEqual(len(rows), len(issues))
        for row, issue in zip(rows, issues):
            self.assertIn(row["title"], issue["message"])
            self.assertTrue(issue["fixes"] and all(fix["solved"] for fix in issue["fixes"]))


class MigrationTests(ServerCase):
    def test_marks_survive_the_new_states(self):
        """0016까지만 적용한 DB의 표시가 그대로 남고, 실패와 취소는 과목에만 적을 수 있다."""
        old = self.settings.data_dir / "old-migrations"
        old.mkdir()
        for file in db.MIGRATIONS.glob("*.sql"):
            if file.name < "0017":
                (old / file.name).write_bytes(file.read_bytes())
        path = self.settings.data_dir / "old.sqlite3"
        with patch.object(db, "MIGRATIONS", old):
            db.migrate(path)
        rows = [("O1", "S1", "2027-1", "course", "C1", "done", "x"), ("O1", "S1", "2027-1", "program", "합성 특강", "applied", "y")]
        with db.opened(path) as conn:
            conn.execute("INSERT INTO students VALUES ('S1', 1, '{}')")
            conn.execute("INSERT INTO owner_profiles VALUES ('O1', 'S1', 'x')")
            conn.executemany("INSERT INTO plan_marks VALUES (?, ?, ?, ?, ?, ?, ?)", rows)
        db.migrate(path)
        with db.opened(path) as conn:
            self.assertEqual(rows, [tuple(r) for r in conn.execute("SELECT * FROM plan_marks ORDER BY kind")])
            conn.execute("INSERT INTO plan_marks VALUES ('O1', 'S1', '2027-2', 'course', 'C1', 'failed', 'z')")
            for kind, state in (("program", "failed"), ("course", "missed")):
                with self.assertRaises(sqlite3.IntegrityError):
                    conn.execute("INSERT INTO plan_marks VALUES ('O1', 'S1', '2027-2', ?, 'X', ?, 'z')", (kind, state))
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute("INSERT INTO plan_marks VALUES ('O2', 'S1', '2027-2', 'course', 'C1', 'done', 'z')")


class ResultTests(TestCase):
    """이력에서 확인한 결과와 학생의 표시를 계획에 겹치는 규칙."""
    PLAN = {"items": [{"itemId": "i1", "courseId": "C1", "term": "2027-1", "status": "planned"}, {"itemId": "i2", "courseId": "C2", "term": "2027-1", "status": "planned"},
                      {"itemId": "i3", "courseId": "C1", "term": "2027-2", "status": "planned"}], "activities": []}
    COURSES = {"C1": {"title": "합성 과목 하나"}, "C2": {"title": "합성 과목 둘"}}

    def applied(self, marks, taken=()):
        return [(i["status"], i.get("recorded")) for i in plan_results.Results(marks, taken).applied(self.PLAN, self.COURSES)["items"]]

    def test_only_what_i_did_not_take_changes(self):
        self.assertIs(self.PLAN, plan_results.Results({("2027-1", "course", "C1"): "done"}, []).applied(self.PLAN, self.COURSES))
        self.assertEqual([("failed", False), ("planned", None), ("planned", None)], self.applied({("2027-1", "course", "C1"): "failed"}))
        self.assertEqual([("planned", None)] * 3, self.applied({("2027-1", "program", "C1"): "failed"}))

    def test_a_result_in_my_history_counts_in_that_term_and_before(self):
        taken = [{"courseCode": "c1", "title": "다른 이름", "term": "2027-1", "status": "failed"}, {"courseCode": "X", "title": "합성과목 둘", "term": "2027-1", "status": "cancelled"}]
        self.assertEqual([("failed", True), ("cancelled", True), ("planned", None)], self.applied({}, taken))
        self.assertEqual(("planned", None), self.applied({("2027-1", "course", "C1"): "failed"}, [{**taken[0], "status": "completed"}])[0])

    def test_nothing_is_applied_without_a_plan(self):
        self.assertIsNone(plan_results.Results({("2027-1", "course", "C1"): "failed"}, []).applied(None, {}))
