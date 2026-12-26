"""W2-JG-02: 학생 이력 저장·복원·중복·오류 행·소유자·로그."""
from copy import deepcopy
import threading
from unittest.mock import patch

from tests.server.support import STUDENT_1, STUDENT_2, ServerCase

COURSE = {"term": "2026-1", "courseCode": "SYN-HIST-101", "title": "합성 교양 글쓰기", "credits": 3,
          "category": "liberal_required", "trackSlot": None, "status": "completed"}
MAJOR = {"term": "2026-1", "courseCode": "SYN-COURSE-02", "title": "소프트웨어 검증 실습", "credits": 3,
         "category": "major_elective", "trackSlot": 1, "status": "completed"}
CLUB = {"type": "club", "title": "합성 발표 동아리", "term": None, "url": None, "summary": None,
        "skill": "presentation", "level": "needs-practice"}


def change(version=0, courses=(), activities=(), **extra):
    return {"expectedVersion": version, "goal": None, "interests": [], "courses": list(courses), "activities": list(activities), **extra}


class HistoryTests(ServerCase):
    def setUp(self):
        super().setUp()
        self.client = self.session(STUDENT_2)

    def patch(self, body, client=None):
        return (client or self.client).patch("/api/history", json=body)

    def get(self, client=None):
        return self.ok((client or self.client).get("/api/history"))

    def test_empty_save_edit_and_restart(self):
        self.assertEqual({"studentId": STUDENT_2, "version": 0, "goal": None, "interests": [], "courses": [], "activities": []}, self.get())
        saved = self.ok(self.patch(change(courses=[COURSE], activities=[CLUB], goal="데이터 분석가", interests=["발표"])))
        self.assertEqual((1, "데이터 분석가", ["발표"]), (saved["version"], saved["goal"], saved["interests"]))
        self.assertEqual(COURSE, {k: saved["courses"][0][k] for k in COURSE})
        self.assertEqual(CLUB, {k: saved["activities"][0][k] for k in CLUB})
        kept = {**COURSE, "status": "failed", "recordId": saved["courses"][0]["recordId"]}
        edited = self.ok(self.patch(change(1, [kept, MAJOR])))
        self.assertEqual((2, kept["recordId"], "failed", []), (
            edited["version"], edited["courses"][0]["recordId"], edited["courses"][0]["status"], edited["activities"]))
        cookie = self.client.cookies["trackfit_session"]
        self.shutdown()
        self.boot()
        again = self.guest()
        again.cookies.set("trackfit_session", cookie)
        self.assertEqual(edited, self.get(again))

    def test_one_bad_row_saves_nothing_and_is_named(self):
        self.ok(self.patch(change(courses=[COURSE])))
        before = self.dump()
        cases = {"credits": ("세 학점", 2.3, -1, None), "term": ("2026-여름", "2027-1", ""), "courseCode": ("SYN 1", "", "가" * 41),
                 "title": ("   ", "가" * 201), "category": ("전공",), "trackSlot": (3,), "status": ("done", "planned"),
                 "recognitionStatus": ("approved",)}
        for field, values in cases.items():
            for value in values:
                with self.subTest(field=field, value=value):
                    error = self.fails(self.patch(change(1, [COURSE, {**MAJOR, field: value}])), 400, "INVALID_INPUT")
                    self.assertTrue(error["details"]["fields"][0]["field"].startswith("body.courses.1"), error)
        self.fails(self.patch(change(1, [{**COURSE, "trackSlot": 1}])), 400, "INVALID_INPUT")
        for field, value in (("url", "http://example.com"), ("url", "javascript:alert(1)"), ("skill", None), ("type", "job"), ("summary", "가" * 501)):
            with self.subTest(field=field, value=value):
                self.fails(self.patch(change(1, activities=[{**CLUB, field: value}])), 400, "INVALID_INPUT")
        for missing in ("goal", "interests", "courses", "activities"):  # 빠진 묶음을 빈 값으로 읽어 지우지 않는다
            body = change(1)
            del body[missing]
            self.fails(self.patch(body), 400, "INVALID_INPUT")
        self.assertEqual(before, self.dump())

    def test_duplicates_and_retakes(self):
        error = self.fails(self.patch(change(courses=[COURSE, MAJOR, {**COURSE, "courseCode": "syn-hist-101", "credits": 2}])), 400, "DUPLICATE_RECORD")
        self.assertEqual({"field": "courses", "rows": [0, 2]}, error["details"])
        self.assertEqual(0, self.get()["version"])
        self.ok(self.patch(change(courses=[{**COURSE, "status": "failed"}, {**COURSE, "term": "2026-2"}])))
        self.assertEqual(2, len(self.get()["courses"]))

    def test_resending_and_concurrent_saves_apply_once(self):
        body = change(courses=[COURSE])
        saved = self.ok(self.patch(body))
        self.assertEqual({"currentVersion": 1}, self.fails(self.patch(body), 409, "VERSION_CONFLICT")["details"])
        self.assertEqual(saved, self.get())
        results = []
        threads = [threading.Thread(target=lambda: results.append(self.patch(change(1)).status_code)) for _ in range(6)]
        [t.start() for t in threads], [t.join() for t in threads]
        self.assertEqual([200] + [409] * 5, sorted(results))

    def test_history_belongs_to_one_owner_and_one_student(self):
        mine = self.ok(self.patch(change(courses=[COURSE])))
        stranger = self.session(STUDENT_2)
        self.assertEqual(0, self.get(stranger)["version"])
        stolen = {**COURSE, "recordId": mine["courses"][0]["recordId"]}
        error = self.fails(self.patch(change(courses=[stolen]), stranger), 400, "UNKNOWN_RECORD")
        self.assertEqual({"field": "courses", "rows": [0]}, error["details"])
        self.fails(self.patch(change(1, [stolen, {**stolen, "term": "2026-2"}])), 400, "UNKNOWN_RECORD")
        for call in (self.guest().get("/api/history"), self.patch(change(), self.guest())):
            self.fails(call, 401, "SESSION_REQUIRED")
        self.assertEqual(mine, self.get())

    def test_approving_after_the_student_changed_is_refused(self):
        """미리보기를 연 채 다른 탭에서 학생을 바꾸면, 두 학생 모두 version 0이라 version만으로는 막지 못한다."""
        self.ok(self.client.put("/api/demo/sessions/current", json={"studentId": STUDENT_1}))
        self.fails(self.patch(change(courses=[COURSE], studentId=STUDENT_2)), 409, "STUDENT_CHANGED")
        self.assertEqual([], self.sql("SELECT * FROM histories"))
        self.ok(self.patch(change(courses=[COURSE], studentId=STUDENT_1)))
        self.ok(self.client.put("/api/demo/sessions/current", json={"studentId": STUDENT_2}))
        self.assertEqual(0, self.get()["version"])

    def test_only_rows_that_match_the_school_ledger_are_recognized(self):
        def statuses(client, *courses):
            return [c["recognitionStatus"] for c in self.ok(self.patch(change(self.get(client)["version"], courses), client))["courses"]]
        unknown = {**COURSE, "courseCode": "SYN-HIST-999"}
        self.assertEqual(["approved", "approved", "needs_review"], statuses(self.client, COURSE, MAJOR, unknown))
        for field, value in (("credits", 4), ("status", "registered"), ("category", None), ("term", "2025-2")):
            with self.subTest(field=field):
                self.assertEqual(["needs_review"], statuses(self.client, {**COURSE, field: value}))
        self.assertEqual(["needs_review"], statuses(self.session(STUDENT_1), COURSE))  # 원장이 없는 학생

    def test_rejected_or_failed_history_is_not_logged_or_echoed(self):
        secret = "비공개성적과목"
        body = change(courses=[{**COURSE, "title": secret}])
        with self.assertLogs(level="DEBUG") as logs:
            for bad in ({**body, "expectedVersion": 9}, {**body, "courses": [{**COURSE, "credits": secret}]}, {**body, secret: 1}):
                self.assertNotIn(secret, self.patch(bad).json()["message"])
            self.assertNotIn(secret, self.patch({**body, "courses": [{**COURSE, "credits": secret}]}).text)
            with patch("server.history.db.new_id", side_effect=RuntimeError(secret)):
                error = self.fails(self.patch(deepcopy(body)), 500, "INTERNAL_ERROR")
        self.assertIn(error["requestId"], "\n".join(logs.output))
        self.assertNotIn(secret, "\n".join(logs.output))
        self.assertEqual(0, self.get()["version"])
