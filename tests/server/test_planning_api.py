"""W1R2-JG-02·03·04: migration·seed·세션·로드맵·점검."""
import sqlite3
import threading

from server import course_facts, db, seed
from tests.server.support import COURSE_1, STUDENT_1, STUDENT_2, ServerCase


def editable(items):
    return [{k: v for k, v in i.items() if k != "recognitionStatus"} for i in items]


class DatabaseTests(ServerCase):
    TABLES = ("students", "courses", "rules", "calendar", "roadmaps", "roadmap_items")

    def counts(self):
        return {t: self.sql(f"SELECT count(*) AS n FROM {t}")[0]["n"] for t in self.TABLES}

    def test_seed_twice_keeps_rows_and_user_copies(self):
        first = self.counts()
        # 시연용 과목 10개에 공식 교육과정의 과목을 더하고, 시험용 학생 4명에 기록이 든 시연용 학생 3명을 더한다.
        self.assertEqual({"students": 7, "courses": 10 + len(course_facts.curriculum()), "rules": 4, "calendar": 2, "roadmaps": 2, "roadmap_items": 4}, first)
        client = self.session()
        plan = self.ok(client.get("/api/roadmaps"))[0]
        self.ok(client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": 1, "items": []}))
        seed.seed(self.settings.db_path)
        seed.seed(self.settings.db_path)
        self.assertEqual({**first, "roadmaps": 3}, self.counts())
        self.assertEqual([], self.ok(client.get(f"/api/roadmaps/{plan['roadmapId']}"))["items"])

    def test_foreign_keys_are_enforced(self):
        with db.opened(self.settings.db_path) as conn:
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute("INSERT INTO roadmap_items VALUES ('x', 'SYN-ROADMAP-01', 9, 'NO-COURSE', '2027-1', "
                             "'course', 'planned', 'needs_review')")
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute("DELETE FROM courses WHERE course_id = ?", (COURSE_1,))

    def test_failed_seed_rolls_back(self):
        before = self.counts()
        with db.opened(self.settings.db_path) as conn:
            with self.assertRaises(ValueError), db.transaction(conn):
                conn.execute("DELETE FROM calendar")
                seed.make_upsert(conn)("unknown", "id", {"id": "1"})
        self.assertEqual(before, self.counts())


class SessionTests(ServerCase):
    def test_session_is_required_and_cannot_be_guessed(self):
        guest = self.guest()
        for path in ("/api/demo/sessions/current", "/api/students/me", "/api/roadmaps", "/api/documents", "/api/attempts"):
            self.fails(guest.get(path), 401, "SESSION_REQUIRED")
        self.session()
        # DB에 저장된 값(소유자 ID·토큰 해시)을 알아도 세션으로 쓸 수 없다.
        for value in self.sql("SELECT owner_id, token_hash FROM sessions")[0].values():
            guest.cookies.set("trackfit_session", value)
            self.fails(guest.get("/api/students/me"), 401, "SESSION_REQUIRED")

    def test_cookie_is_http_only_and_token_is_not_stored(self):
        client = self.guest()
        response = client.post("/api/demo/sessions", json={"studentId": STUDENT_1})
        self.assertIn("HttpOnly", response.headers["set-cookie"])
        token = client.cookies["trackfit_session"]
        self.assertNotIn(token, str(self.sql("SELECT * FROM sessions")))
        self.assertNotIn(token, response.text)

    def test_restore_expiry_and_goal_null(self):
        client = self.session()
        self.assertIsNone(self.ok(client.get("/api/demo/sessions/current"))["student"]["goal"])
        self.clock.advance(days=31)
        self.fails(client.get("/api/demo/sessions/current"), 401, "SESSION_REQUIRED")

    def test_session_lasts_exactly_thirty_days_and_use_does_not_extend_it(self):
        client = self.guest()
        response = client.post("/api/demo/sessions", json={"studentId": STUDENT_1})
        self.assertIn("Max-Age=2592000", response.headers["set-cookie"])
        self.clock.advance(days=30, seconds=-1)
        self.assertNotIn("set-cookie", client.get("/api/demo/sessions/current").headers)
        self.clock.advance(seconds=1)
        self.fails(client.get("/api/demo/sessions/current"), 401, "SESSION_REQUIRED")

    def test_scope_marker_follows_the_owner_and_is_not_a_secret(self):
        current = lambda client: self.ok(client.get("/api/demo/sessions/current"))["scopeId"]
        a, b = self.session(), self.session()
        marker = current(a)
        self.assertNotEqual(marker, current(b))  # 같은 학생, 새 소유자
        switched = self.ok(a.put("/api/demo/sessions/current", json={"studentId": STUDENT_2}))
        self.assertEqual((STUDENT_2, marker), (switched["student"]["studentId"], switched["scopeId"]))
        cookie = a.cookies["trackfit_session"]
        self.shutdown()
        self.boot()
        a = self.guest()
        a.cookies.set("trackfit_session", cookie)
        self.assertEqual(marker, current(a))
        row = self.sql("SELECT * FROM sessions WHERE scope_id = ?", marker)[0]
        self.assertNotIn(marker, (row["owner_id"], row["token_hash"], cookie))
        a.cookies.set("trackfit_session", marker)  # 표식을 알아도 로그인되지 않는다.
        self.fails(a.get("/api/demo/sessions/current"), 401, "SESSION_REQUIRED")

    def test_same_profile_different_owner_is_isolated(self):
        a, b = self.session(), self.session()
        mine, theirs = (self.ok(c.get("/api/roadmaps"))[0] for c in (a, b))
        self.assertNotEqual(mine["roadmapId"], theirs["roadmapId"])
        url = f"/api/roadmaps/{mine['roadmapId']}"
        self.fails(b.get(url), 404, "ROADMAP_NOT_FOUND")
        self.fails(b.patch(url, json={"expectedVersion": 1, "items": []}), 404, "ROADMAP_NOT_FOUND")
        self.fails(b.delete(url, params={"expectedVersion": 1}), 404, "ROADMAP_NOT_FOUND")
        self.fails(b.post(url + "/checks", json={}), 404, "ROADMAP_NOT_FOUND")
        self.fails(b.get("/api/today", params={"roadmapId": mine["roadmapId"]}), 404, "ROADMAP_NOT_FOUND")
        self.assertEqual(mine, self.ok(a.get(url)))

    def test_seed_template_is_not_reachable(self):
        self.fails(self.session().get("/api/roadmaps/SYN-ROADMAP-01"), 404, "ROADMAP_NOT_FOUND")

    def test_switch_student_hides_and_restores(self):
        client = self.session()
        plan = self.ok(client.get("/api/roadmaps"))[0]
        url = f"/api/roadmaps/{plan['roadmapId']}"
        self.ok(client.patch(url, json={"expectedVersion": 1, "items": []}))
        self.assertEqual(STUDENT_2, self.ok(client.put("/api/demo/sessions/current", json={"studentId": STUDENT_2}))["student"]["studentId"])
        self.fails(client.get(url), 404, "ROADMAP_NOT_FOUND")
        # 전환 뒤 늦게 도착한 이전 학생의 수정도 막힌다.
        self.fails(client.patch(url, json={"expectedVersion": 2, "items": []}), 404, "ROADMAP_NOT_FOUND")
        self.ok(client.put("/api/demo/sessions/current", json={"studentId": STUDENT_1}))
        self.assertEqual(2, self.ok(client.get(url))["version"])
        self.assertEqual(1, len(self.ok(client.get("/api/roadmaps"))))
        self.fails(client.put("/api/demo/sessions/current", json={"studentId": "NOBODY"}), 400, "UNKNOWN_STUDENT")


class RoadmapTests(ServerCase):
    def setUp(self):
        super().setUp()
        self.client = self.session()
        self.plan = self.ok(self.client.get("/api/roadmaps"))[0]
        self.url = f"/api/roadmaps/{self.plan['roadmapId']}"

    def save(self, version, items):
        return self.client.patch(self.url, json={"expectedVersion": version, "items": items})

    def test_remove_then_restore_required_course(self):
        def check():
            return self.ok(self.client.post(self.url + "/checks", json={"remainingTerms": 3}))
        base, items = check(), editable(self.plan["items"])
        self.assertEqual((6, 0, []), (base["checks"]["credits"]["plannedCredits"], base["checks"]["credits"]["earnedCredits"], base["checks"]["issues"]))
        self.assertEqual((800, 0, 267), tuple(base["progress"][k] for k in ("targetPoints", "approvedPoints", "averagePerTerm")))
        self.ok(self.save(1, items[1:]))
        removed = check()
        self.assertEqual((2, 3), (removed["version"], removed["checks"]["credits"]["plannedCredits"]))
        self.assertEqual(["REQUIRED_COURSE_MISSING"], [i["code"] for i in removed["checks"]["issues"]])
        self.assertEqual("synthetic", removed["checks"]["issues"][0]["sourceStatus"])
        self.ok(self.save(2, [{"courseId": COURSE_1, "term": "2027-1"}, *items[1:]]))
        self.assertEqual((6, []), (check()["checks"]["credits"]["plannedCredits"], check()["checks"]["issues"]))
        self.assertEqual(3, self.ok(self.client.get(self.url))["version"])

    def test_stale_version_is_rejected_without_change(self):
        self.ok(self.save(1, []))
        error = self.fails(self.save(1, editable(self.plan["items"])), 409, "VERSION_CONFLICT")
        self.assertEqual({"currentVersion": 2}, error["details"])
        self.assertEqual([], self.ok(self.client.get(self.url))["items"])

    def test_concurrent_updates_accept_exactly_one(self):
        results = []
        threads = [threading.Thread(target=lambda: results.append(self.save(1, []).status_code)) for _ in range(6)]
        [t.start() for t in threads], [t.join() for t in threads]
        self.assertEqual([200] + [409] * 5, sorted(results))

    def test_invalid_items_are_rejected_and_nothing_is_saved(self):
        good = {"courseId": COURSE_1, "term": "2027-1"}
        first = editable(self.plan["items"])[0]
        for item, code in (({**good, "courseId": "자료구조 학습 실습"}, "UNKNOWN_COURSE"), ({**good, "term": "2027-여름"}, "INVALID_INPUT"),
                           ({**good, "status": "done"}, "INVALID_INPUT"), ({**good, "kind": "club"}, "INVALID_INPUT"),
                           ({**good, "itemId": "SYN-ITEM-1-1"}, "UNKNOWN_ITEM"), ({**good, "recognitionStatus": "approved"}, "INVALID_INPUT")):
            with self.subTest(item=item):
                self.fails(self.save(1, [good, item]), 400, code)
        self.fails(self.save(1, [first, first]), 400, "DUPLICATE_ID")
        self.assertEqual(self.plan, self.ok(self.client.get(self.url)))

    def test_client_cannot_gain_credit_by_editing_an_approved_item(self):
        item = editable(self.plan["items"])[0]
        with db.opened(self.settings.db_path) as conn:
            conn.execute("UPDATE roadmap_items SET status = 'completed', recognition_status = 'approved' WHERE item_id = ?", (item["itemId"],))
        item["status"] = "completed"

        def earned():
            return self.ok(self.client.post(self.url + "/checks", json={}))["checks"]["credits"]["earnedCredits"]
        self.ok(self.save(1, [item]))
        self.assertEqual(3, earned())
        self.ok(self.save(2, [{**item, "courseId": "SYN-COURSE-02"}]))
        self.assertEqual(0, earned())

    def test_create_delete_and_same_title_courses(self):
        made = self.ok(self.client.post("/api/roadmaps", json={"items": [{"courseId": "SYN-COURSE-04", "term": "2027-1"}]}), 201)
        result = self.ok(self.client.post(f"/api/roadmaps/{made['roadmapId']}/checks", json={"maxCredits": 0}))
        self.assertEqual(1, result["checks"]["credits"]["plannedCredits"])
        self.assertIn("USER_LOAD_EXCEEDED", [i["code"] for i in result["checks"]["issues"]])
        url = f"/api/roadmaps/{made['roadmapId']}"
        self.fails(self.client.delete(url, params={"expectedVersion": 7}), 409, "VERSION_CONFLICT")
        self.ok(self.client.delete(url, params={"expectedVersion": 1}), 204)
        self.fails(self.client.get(url), 404, "ROADMAP_NOT_FOUND")

    def test_approved_points_come_from_this_owner_only(self):
        other = self.session()
        with db.opened(self.settings.db_path) as conn:
            owner = conn.execute("SELECT owner_id FROM roadmaps WHERE roadmap_id = ?", (self.plan["roadmapId"],)).fetchone()[0]
            conn.execute("INSERT INTO point_records VALUES ('p1', ?, ?, 200, 'approved'), ('p2', ?, ?, 900, 'planned')",
                         (owner, STUDENT_1, owner, STUDENT_1))
        progress = self.ok(self.client.post(self.url + "/checks", json={"remainingTerms": 0}))["progress"]
        self.assertEqual((200, 600, None, "no_remaining_terms"), tuple(
            progress[k] for k in ("approvedPoints", "remainingPoints", "averagePerTerm", "status")))
        plan = self.ok(other.get("/api/roadmaps"))[0]
        self.assertEqual(0, self.ok(other.post(f"/api/roadmaps/{plan['roadmapId']}/checks", json={}))["progress"]["approvedPoints"])

    def test_today_uses_server_clock(self):
        self.assertEqual("SYN-ACTION-01", self.ok(self.client.get("/api/today"))["today"]["topAction"]["actionId"])
        self.clock.advance(days=5)
        today = self.ok(self.client.get("/api/today"))["today"]
        self.assertIsNone(today["topAction"])
        self.assertIn("SYN-ACTION-01", today["excludedActionIds"])

    def test_courses_and_catalog(self):
        self.assertEqual(10, len(self.ok(self.client.get("/api/courses"))))
        rules = {r["ruleId"] for r in self.ok(self.client.get("/api/catalog"))["rules"]}
        self.assertIn("SYN-RULE-REQUIRED-01", rules)
        self.assertNotIn("SYN-RULE-POINTS-02", rules)
