"""e-Class 조회. 공개된 화면 구조로 만든 합성 HTML만 쓴다. 실제 학생의 강좌 화면은 이 저장소에 두지 않는다."""
from datetime import datetime
import time
from unittest.mock import patch

from server import eclass
from server.config import KST
from server.errors import ApiError
from tests.server.eclass_pages import ATTENDANCE, PAGES
from tests.server.support import STUDENT_2, ServerCase

NOW = datetime(2026, 12, 15, 9, 0, tzinfo=KST)  # 화요일. support.Clock의 시작 시각과 같다.
SECRET = "eclass-secret-never-save"


class EclassTests(ServerCase):
    def setUp(self):
        super().setUp()
        self.pages, self.calls = dict(PAGES), []

        def client(base, deadline=None):
            self.assertEqual("https://learn.hansung.ac.kr", base)

            def get(path, data=None):
                self.calls.append((path, data))
                if path not in self.pages:
                    raise OSError("404")
                return self.pages[path]
            return get
        connector = patch("server.eclass.client", client)
        connector.start()
        self.addCleanup(connector.stop)
        self.client = self.session()

    def preview(self, client=None):
        return (client or self.client).post("/api/eclass/preview", json={"username": "synthetic-login", "password": SECRET})

    def apply(self, preview, client=None, student="SYN-STU-01"):
        return (client or self.client).post("/api/eclass/apply", json={"studentId": student, "token": preview["token"]})

    def test_reads_every_kind_and_keeps_unknown_as_unknown(self):
        record = eclass.fetch("synthetic-login", SECRET, NOW)
        self.assertEqual((["합성 자료구조"], 1, 0), ([c["title"] for c in record["courses"]], record["communityCourses"], record["skippedCourses"]))
        course = record["courses"][0]
        self.assertEqual(({"label": "15주차", "start": "2026-12-14", "end": "2026-12-20"}, []), (course["week"], course["missing"]))
        self.assertEqual([(14, False, "2026-12-13T23:59:59+09:00"), (15, False, "2026-12-27T23:59:59+09:00")],
                         [(a["week"], a["attended"], a["endsAt"]) for a in course["attendance"]])
        items = {(i["title"], i["url"].rsplit("=", 1)[1]): i for i in record["items"]}
        # 같은 제목은 나온 순서대로 짝짓고, 출석부에 없으면 미확인(None)이다. 숨긴 영상·다른 주소·중복은 넣지 않는다.
        self.assertEqual({("지난 영상", "1"): False, ("같은 제목", "3"): True, ("같은 제목", "4"): False, ("출석부에 없는 영상", "5"): None,
                          ("과제 가", "5"): False, ("과제 나", "6"): True, ("과제 다", "7"): False,
                          ("퀴즈 가", "9"): False, ("퀴즈 나", "10"): True, ("옛 퀴즈", "11"): None}, {k: i["done"] for k, i in items.items()})
        self.assertEqual(("1:02", "27:00"), (items["같은 제목", "4"]["watchedTime"], items["같은 제목", "4"]["requiredTime"]))
        self.assertEqual((None, "다음 수업 전"), (items["과제 다", "7"]["dueAt"], items["과제 다", "7"]["dueText"]))
        self.assertEqual("https://learn.hansung.ac.kr/mod/assign/view.php?id=5", items["과제 가", "5"]["url"])
        # 읽기만 한다. 로그인 말고는 아무것도 보내지 않고, 영상 화면이나 오래전에 끝난 퀴즈는 열지 않는다.
        self.assertEqual(["/login/index.php"], [path for path, data in self.calls if data is not None])
        self.assertFalse([path for path, _ in self.calls if "/mod/vod/" in path or path.endswith("id=11") or "id=102" in path or "id=103" in path])

    def test_groups_follow_the_clock_not_the_import(self):
        record = eclass.fetch("synthetic-login", SECRET, NOW)
        states = lambda now: {i["url"].split("/mod/")[1]: i["state"] for i in eclass.view(record, now)["items"]}  # noqa: E731
        self.assertEqual({"vod/view.php?id=1": "missed", "vod/view.php?id=3": "done", "vod/view.php?id=4": "week", "vod/view.php?id=5": "later",
                          "assign/view.php?id=5": "week", "assign/view.php?id=6": "done", "assign/view.php?id=7": "undated",
                          "quiz/view.php?id=9": "week", "quiz/view.php?id=10": "done", "quiz/view.php?id=11": "unchecked"}, states(NOW))
        self.assertEqual(("missed", "week"), (states(NOW.replace(day=17))["quiz/view.php?id=9"], states(NOW.replace(day=21))["vod/view.php?id=5"]))
        view = eclass.view(record, NOW)
        self.assertEqual(("2026-12-14T00:00:00+09:00", "2026-12-21T00:00:00+09:00"), (view["weekStart"], view["weekEnd"]))
        self.assertIsNone(eclass.view(record, NOW.replace(day=22))["courses"][0]["week"])

    def test_week_label_across_new_year(self):
        name = "17주차 [12월28일 - 01월03일]"
        for now in (NOW.replace(day=30), datetime(2027, 1, 2, tzinfo=KST)):
            self.assertEqual(("2026-12-28", "2027-01-03"), eclass.section_period(name, now))
        self.assertIsNone(eclass.section_period(name, NOW))
        self.assertIsNone(eclass.section_period("17주차", NOW))

    def test_attendance_marks(self):
        bulk = ATTENDANCE.replace('<td rowspan="2">X</td>', '<td rowspan="2">일괄출석인정</td>').replace("<td>X</td><td rowspan=\"1\">X</td>", "<td>지각</td><td rowspan=\"1\">▲</td>")
        rows = eclass.parse_attendance(bulk)
        self.assertEqual([(None, None), (True, True), (True, True)], [(r["done"], r["weekly"]) for r in rows])
        english = '<table class="user_progress_table"><thead><tr><th></th><th>Resources</th><th>Watched</th><th>Attendance</th><th>Week attendance</th></tr></thead><tbody><tr><td>1</td><td>v</td><td>3:00</td><td>O</td><td>O</td></tr></tbody></table>'
        self.assertEqual([(1, True, None, "3:00")], [(r["week"], r["done"], r["requiredTime"], r["watchedTime"]) for r in eclass.parse_attendance(english)])
        with self.assertRaises(ValueError):
            eclass.parse_attendance("<table class='user_progress_table'></table>")

    def test_partial_failure_is_reported_and_total_failure_saves_nothing(self):
        del self.pages["/mod/quiz/index.php?id=101"]
        self.pages["/report/ubcompletion/user_progress_a.php?id=101"] = "<p>바뀐 화면</p>"
        record = eclass.fetch("synthetic-login", SECRET, NOW)
        self.assertEqual(["attendance", "quiz"], record["courses"][0]["missing"])
        self.assertEqual({None}, {i["done"] for i in record["items"] if i["kind"] == "video"})
        self.pages["/course/view.php?id=101"] = self.pages["/mod/assign/index.php?id=101"] = '<form class="form-login"></form>'
        before = self.dump()
        self.fails(self.preview(), 502, "ECLASS_FORMAT")
        self.assertEqual(before, self.dump())

    def test_course_without_videos_or_attendance_sheet_is_not_a_failure(self):
        self.pages["/course/view.php?id=101"] = '<ul><li id="section-1"><span class="sectionname">1주차</span></li></ul>'
        self.pages["/report/ubcompletion/user_progress_a.php?id=101"] = "<p>강의 영상 없음</p>"
        self.assertEqual([], eclass.fetch("synthetic-login", SECRET, NOW)["courses"][0]["missing"])

    def test_login_failure_and_changed_front_page(self):
        self.pages["/"] = '<form class="form-login"><input name="password"></form>'
        self.assertNotIn(SECRET, str(self.fails(self.preview(), 401, "ECLASS_LOGIN_FAILED")))
        self.fails(self.preview(), 429, "ECLASS_WAIT")
        self.pages["/"] = "<p>점검</p>"
        with self.assertRaises(ApiError) as caught:
            eclass.fetch("synthetic-login", SECRET, NOW)
        self.assertEqual("ECLASS_FORMAT", caught.exception.code)

    def test_preview_confirm_save_reclassify_and_delete(self):
        self.assertEqual("not_imported", self.ok(self.client.get("/api/eclass"))["status"])
        before = self.dump()
        preview = self.ok(self.preview())
        self.assertEqual(before, self.dump())
        saved = self.ok(self.apply(preview))
        self.assertEqual(("ready", preview["items"]), (saved["status"], saved["items"]))
        self.assertEqual(saved, self.ok(self.client.get("/api/eclass")))
        self.assertFalse([word for word in (SECRET, "synthetic-login", "합성 교수", "form-login") if word in str(self.dump())])
        self.fails(self.apply(preview), 409, "ECLASS_PREVIEW_EXPIRED")
        self.clock.advance(days=2)
        quiz = next(i for i in self.ok(self.client.get("/api/eclass"))["items"] if i["title"] == "퀴즈 가")
        self.assertEqual("missed", quiz["state"])
        self.assertEqual(204, self.client.delete("/api/eclass").status_code)
        self.assertEqual("not_imported", self.ok(self.client.get("/api/eclass"))["status"])

    def test_preview_belongs_to_one_student_and_expires(self):
        self.fails(self.preview(self.guest()), 401, "SESSION_REQUIRED")
        preview = self.ok(self.preview())
        other = self.session(STUDENT_2)
        self.fails(self.apply(preview, other, STUDENT_2), 409, "ECLASS_PREVIEW_EXPIRED")
        self.fails(self.apply(preview, student=STUDENT_2), 409, "STUDENT_CHANGED")
        self.assertEqual(204, other.delete("/api/eclass/preview/" + preview["token"]).status_code)
        with patch("server.app.time.monotonic", return_value=time.monotonic() + 700):
            self.fails(self.apply(preview), 409, "ECLASS_PREVIEW_EXPIRED")
        self.ok(self.apply(preview))
        self.assertEqual("not_imported", self.ok(other.get("/api/eclass"))["status"])

    def test_cancel_discards_the_preview(self):
        preview = self.ok(self.preview())
        self.assertEqual(204, self.client.delete("/api/eclass/preview/" + preview["token"]).status_code)
        self.fails(self.apply(preview), 409, "ECLASS_PREVIEW_EXPIRED")
