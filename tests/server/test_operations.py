"""운영 현황(OT의 '시스템 관리자 대시보드'). 계정, 과목, 진로는 모두 합성이고 트랙 이름만 공개 편제표의 것이다."""
import csv
from datetime import date
import io
import json
import unittest
from unittest.mock import patch

from server import db, operations, operations_sample, usage
from server.sessions import Scope
from tests.server.support import STUDENT_1, ServerCase
from tests.server.test_real_account_checks import RealAccountCase

HOME, PLANS, USAGE = "/api/operations", "/api/operations/roadmaps.csv", "/api/operations/usage.csv"
NEW = {"year": 1, "cohortYear": 2026, "trackNames": []}


def table(text):
    return list(csv.reader(io.StringIO(text.removeprefix("\ufeff"))))


class OperationsCase(RealAccountCase):
    """가입한 계정 하나(student1)와 운영자 하나(center). 운영자도 학생처럼 가입한 계정이다."""
    operators = frozenset({"center"})

    def setUp(self):
        super().setUp()
        self.center = self.register("Center", **NEW)

    def later(self, **kwargs):
        """시간이 지난 뒤. 로그인은 30일 뒤에 끝나므로 다시 로그인한다."""
        self.clock.advance(**kwargs)
        for client, name in ((self.client, "student1"), (self.center, "center")):
            self.ok(client.post("/api/auth/login", json={"username": name, "password": "fixture-password-123"}))

    def make(self, client, *courses, term="2027-1", **extra):
        return self.ok(client.post("/api/roadmaps", json={"items": [{"courseId": code, "term": term} for code in courses], **extra}), 201)

    def edit(self, client, plan, *courses, term="2027-1"):
        return self.ok(client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": plan["version"], "items": [{"courseId": code, "term": term} for code in courses]}))

    def counted(self, client=None):
        return self.ok((client or self.center).get(HOME))

    def rows(self, path, client=None):
        reply = (client or self.center).get(path)
        self.assertEqual(200, reply.status_code, reply.text)
        return table(reply.text)


class WhoTests(OperationsCase):
    def test_only_named_accounts_see_real_numbers(self):
        for client, expected in ((self.client, None), (self.center, "real"), (self.session(), "sample")):
            self.assertEqual(expected, self.ok(client.get("/api/demo/sessions/current"))["operator"])
        for path in (HOME, PLANS, USAGE):
            self.fails(self.client.get(path), 403, "OPERATOR_ONLY")
            self.fails(self.guest().get(path), 401, "SESSION_REQUIRED")
        self.assertEqual((False, 2), (self.counted()["sample"], self.counted()["people"]))
        self.assertEqual("real", self.ok(self.guest().post("/api/auth/login", json={"username": "CENTER", "password": "fixture-password-123"}))["operator"])

    def test_the_demo_shows_made_up_students_and_never_reads_the_stored_ones(self):
        demo = self.session()
        with patch("server.operations._stored", side_effect=AssertionError("가입한 계정의 기록을 읽었습니다")):
            shown, plans, used = self.counted(demo), self.rows(PLANS, demo), self.rows(USAGE, demo)
        self.assertEqual((True, 1400, "2027-03-12"), (shown["sample"], shown["people"], shown["asOf"]))
        self.assertEqual(1400, sum(row["people"] for row in shown["years"]))
        self.assertEqual(shown["planned"], sum(row["fresh"] + row["stale"] for row in shown["years"]))
        self.assertEqual(shown["planned"], sum(week["made"] for week in shown["weeks"]))
        self.assertEqual(shown["used"], sum(row["people"] for row in shown["often"]))
        for key in ("combos", "goals", "gaps", "pages", "terms", "days"):
            self.assertGreater(len(shown[key]), 1, key)
        self.assertEqual(sum(term["courses"] for term in shown["terms"]), len([row for row in plans[1:] if row[6] in {term["term"] for term in shown["terms"]}]))
        self.assertGreater(len(used), 100)

    def test_the_sample_is_the_same_every_time(self):
        self.assertTrue(operations_sample.rows() == operations_sample.rows())  # 다를 때 수만 줄의 차이를 적느라 멈추지 않게 한다.


class CountTests(OperationsCase):
    def test_plans_saves_and_results(self):
        others = [self.register(f"student{n}", year=3 if n < 5 else 2) for n in range(2, 7)]
        everyone = [self.client, *others]
        plans = [self.make(client, "V024901", "V020901") for client in everyone]
        self.clock.advance(days=5, hours=20)  # 한국 시간으로는 월요일 새벽이고 세계 표준시로는 아직 일요일이다.
        for client, plan in zip(everyone[:2], plans):
            self.edit(client, plan, "V024901", "V022901")
        self.edit(everyone[0], self.ok(everyone[0].get("/api/roadmaps"))[0], "V024901", "V022901", "GEN9001")
        self.make(self.client, "V021901", name="다른 안")  # 더 나중에 저장했어도 대표가 아닌 안의 과목은 세지 않는다.
        item = self.ok(everyone[1].get("/api/progress"))["terms"][0]["rows"]
        for row, state in zip(item, ("failed", "applied")):
            self.ok(everyone[1].put("/api/progress", json={"studentId": self.me(everyone[1])["studentId"], "key": row["key"], "state": state}))

        shown = self.counted()
        self.assertEqual((7, 6, 6), (shown["people"], shown["planned"], shown["lately"]))
        self.assertEqual([{"year": 1, "people": 1, "fresh": 0, "stale": 0}, {"year": 2, "people": 2, "fresh": 2, "stale": 0}, {"year": 3, "people": 4, "fresh": 4, "stale": 0}], shown["years"])
        self.assertEqual(12, len(shown["weeks"]))
        self.assertEqual([("2026-12-14", 6, 0), ("2026-12-21", 0, 2)], [(w["start"], w["made"], w["edited"]) for w in shown["weeks"][-2:]])
        self.assertEqual([{"term": "2027-1", "people": 6, "courses": 13, "taken": 1, "missed": 1, "top": [{"name": "합성 웹 필수 가", "people": 6}]}], shown["terms"])
        self.assertEqual([{"name": "빅데이터트랙 + 웹공학트랙", "people": 6}], shown["combos"])

        self.later(days=31)
        with db.opened(self.settings.db_path) as conn:  # 저장본 이력은 최근 30개만 남는다. 첫 저장본이 지워져도 처음 만든 것으로 다시 세지 않는다.
            conn.execute("DELETE FROM roadmap_versions WHERE version = 1")
        later = self.counted()
        self.assertEqual((0, 2), tuple(sum(week[key] for week in later["weeks"]) for key in ("made", "edited")))
        self.assertEqual((6, 0), (later["planned"], later["lately"]))
        self.assertEqual({"year": 3, "people": 4, "fresh": 0, "stale": 4}, later["years"][2])

    def test_small_groups_are_left_out(self):
        clients = [self.client, *(self.register(f"student{n}") for n in range(2, 6))]
        for client in clients[:4]:
            self.make(client, "V024901")
        self.assertEqual([], self.counted()["terms"])
        for client in clients[1:]:
            self.ok(client.patch("/api/history", json={"studentId": self.me(client)["studentId"], "expectedVersion": 0, "goal": " 합성 기획자 ", "interests": [], "courses": [], "activities": []}))
        self.assertEqual([], self.counted()["goals"])
        self.make(clients[4], "V024901")
        self.ok(self.client.patch("/api/history", json={"studentId": self.me()["studentId"], "expectedVersion": 0, "goal": "합성 기획자", "interests": [], "courses": [], "activities": []}))
        shown = self.counted()
        self.assertEqual([("2027-1", 5)], [(t["term"], t["people"]) for t in shown["terms"]])
        self.assertEqual([{"name": "합성 기획자", "people": 5}], shown["goals"])

    def test_students_without_graduation_rules_are_counted_by_reason(self):
        self.register("student2", cohortYear=2027, year=1, trackNames=[])
        self.register("student3", cohortYear=2015)
        self.register("student4", trackNames=["합성 없는 트랙", "웹공학트랙"])
        self.ok(self.tell(self.register("student5"), admissionType="transfer"))
        self.register("student6", cohortYear=2016)
        self.assertEqual({"2027학번 이후": 1, "2015학번 이전": 1, "학교 목록에서 찾지 못한 트랙": 1, "편입생": 1}, {row["name"]: row["people"] for row in self.counted()["gaps"]})


class TableTests(OperationsCase):
    def test_rows_cannot_be_traced_to_a_student(self):
        group = [self.client, *(self.register(f"student{n}") for n in range(2, 6))]
        custom = self.ok(self.client.post("/api/custom-courses", json={"studentId": self.me()["studentId"], "title": "합성 나만 아는 과목", "credits": 2}), 201)["courseId"]
        for client in group:
            self.make(client, "V024901", "V020901", *([custom] if client is self.client else []))
        alone = self.register("lonely", year=4, cohortYear=2023)
        self.make(alone, "V021901", "V022901")
        for client, goal in ((group[0], "합성 혼자 적은 꿈"), (alone, "합성 먼 꿈")):
            self.ok(client.patch("/api/history", json={"studentId": self.me(client)["studentId"], "expectedVersion": 0, "goal": goal, "interests": [], "courses": [], "activities": []}))

        reply = self.center.get(PLANS)
        self.assertEqual(("text/csv; charset=utf-8", 'attachment; filename="trackfit-roadmaps.csv"', "no-store"),
                         tuple(reply.headers[key] for key in ("content-type", "content-disposition", "cache-control")))
        self.assertTrue(reply.text.startswith("\ufeff학생,입학 연도,학년,제1트랙,제2트랙,희망 진로,학기,과목코드,과목,학점,현황\r\n"))
        rows = table(reply.text)[1:]
        self.assertEqual(13, len(rows))
        known = [row for row in rows if row[0]]
        self.assertEqual((11, 5), (len(known), len({row[0] for row in known})))
        self.assertEqual({("2024", "3", "웹공학트랙", "빅데이터트랙", "")}, {tuple(row[1:6]) for row in known})
        self.assertEqual([["", "", "", "", "", "", "2027-1", "V021901", "합성 다른 트랙 필수", "3", "계획"], ["", "", "", "", "", "", "2027-1", "V022901", "합성 데이터 필수", "3", "계획"]], rows[-2:])
        self.assertEqual([["2027-1", "", "직접 적은 과목", "", "계획"]], [row[6:] for row in known if not row[7]])
        ids = [value for row in self.sql("SELECT username, owner_id, student_id FROM accounts") for value in row.values()]
        whole = reply.text + json.dumps(self.counted(), ensure_ascii=False) + self.center.get(USAGE).text
        for secret in (*ids, custom, "합성 나만 아는 과목", "합성 혼자 적은 꿈", "합성 먼 꿈"):
            self.assertNotIn(secret, whole)

    def test_numbers_change_with_every_download(self):
        for n in range(2, 6):
            self.make(self.register(f"student{n}"), *("V024901", "V020901", "V022901", "GEN9001")[:n - 1])
        self.make(self.client, "V021901")
        with patch("server.operations.sample", side_effect=lambda among, count: list(among)[:count]), patch("server.operations.FEW", 1):
            first = self.rows(PLANS)
        with patch("server.operations.sample", side_effect=lambda among, count: list(among)[:count][::-1]), patch("server.operations.FEW", 1):
            second = self.rows(PLANS)
        self.assertEqual(sorted(row[6:] for row in first), sorted(row[6:] for row in second))
        self.assertNotEqual({row[0] for row in first if row[7] == "V021901"}, {row[0] for row in second if row[7] == "V021901"})

    def test_text_is_not_read_as_a_formula(self):
        text = operations.table_csv(["가"], [["=1+1"], ["+82"], ["-3"], ["@a"], ["\ta"], ["합성, 쉼표"], [-3], [None]])
        self.assertEqual([["가"], ["'=1+1"], ["'+82"], ["'-3"], ["'@a"], ["'\ta"], ["합성, 쉼표"], ["-3"], [""]], table(text))


class UsageTests(OperationsCase):
    def visit(self, page, client=None):
        return self.ok((client or self.client).get("/api/roadmaps", headers={"x-page": page}))

    def kept(self, name="usage_days"):
        return [tuple(row.values()) for row in self.sql(f"SELECT * FROM {name} ORDER BY day, page")]

    def save(self):
        self.ok(self.center.get(HOME))

    def test_each_account_counts_once_a_day_for_each_page(self):
        other, demo = self.register("student2"), self.session(STUDENT_1)
        for page in ("today", "roadmap", "roadmap", "lab/input", "합성".encode(), ""):
            self.visit(page)
        self.visit("roadmap", other)
        self.visit("roadmap", demo)
        self.ok(self.client.get("/api/roadmaps"))
        self.assertEqual([], self.kept())  # 학생의 요청이 저장을 기다리지 않는다.
        self.save()
        self.save()
        self.assertEqual([("2026-12-15", "", 2), ("2026-12-15", "roadmap", 2), ("2026-12-15", "today", 1)], self.kept())
        self.clock.advance(hours=15)  # 한국 시간으로는 다음 날 0시다.
        self.visit("roadmap")
        shown = self.counted()
        self.assertEqual([("2026-12-15", "", 2), ("2026-12-15", "roadmap", 2), ("2026-12-15", "today", 1), ("2026-12-16", "", 1), ("2026-12-16", "roadmap", 1)], self.kept())
        self.assertEqual(([{"name": "로드맵", "people": 2}, {"name": "이번 주 할 일", "people": 1}], 2), (shown["pages"], shown["used"]))
        self.assertEqual([("2026-12-14", 0), ("2026-12-15", 2), ("2026-12-16", 1)], [(d["day"], d["people"]) for d in shown["days"][-3:]])
        self.assertEqual([1, 1, 0, 0], [row["people"] for row in shown["often"]])
        self.visit("documents")
        self.assertEqual([["2026-12-15", "전체", "2"], ["2026-12-15", "로드맵", "2"], ["2026-12-15", "이번 주 할 일", "1"], ["2026-12-16", "전체", "1"], ["2026-12-16", "학습 자료", "1"], ["2026-12-16", "로드맵", "1"]], self.rows(USAGE)[1:])

    def test_who_used_it_is_forgotten_after_a_month(self):
        self.visit("roadmap")
        self.save()
        self.later(days=29)
        self.visit("today")
        self.save()
        self.assertEqual(4, len(self.kept("usage_recent")))
        self.clock.advance(days=1)
        self.visit("today")
        shown = self.counted()
        self.assertEqual({"2027-01-13", "2027-01-14"}, {row[0] for row in self.kept("usage_recent")})
        self.assertEqual(("2026-12-15", "", 1), self.kept()[0])
        self.assertEqual((30, "2026-12-16", "2027-01-14"), (len(shown["days"]), shown["days"][0]["day"], shown["days"][-1]["day"]))
        self.assertEqual([0, 1], [row["people"] for row in shown["often"][:2]])

    def test_counting_never_fails_a_request(self):
        with db.opened(self.settings.db_path) as busy, db.transaction(busy):
            self.visit("roadmap")
        counter = usage.Usage(self.settings.db_path, self.clock)
        for _ in range(3):  # 같은 화면을 여러 번 열어도 적을 것이 쌓이지 않는다.
            counter.note(Scope(**self.sql("SELECT owner_id, student_id FROM accounts WHERE username = 'student1'")[0], scope_id=""), "today")
        with patch("server.usage.db.transaction", side_effect=db.sqlite3.OperationalError("database is locked")):
            with self.assertRaises(db.sqlite3.OperationalError):
                counter.save()
        self.assertEqual(1, len(counter.waiting))  # 저장하지 못한 것은 다음에 다시 적는다.
        counter.save()
        self.assertEqual((0, [("2026-12-15", "", 1), ("2026-12-15", "today", 1)]), (len(counter.waiting), self.kept()))

    def test_what_is_waiting_is_saved_when_the_server_stops(self):
        self.visit("roadmap")
        self.shutdown()
        self.assertEqual([("2026-12-15", "", 1), ("2026-12-15", "roadmap", 1)], self.kept())


class TallyTests(unittest.TestCase):
    def overview(self, courses, saves=(), tracks=()):
        people = {n: {"cohort": 2026, "year": 1, "tracks": list(tracks), "goal": None, "transfer": False, "unmatched": False} for n in range(6)}
        return operations.overview(operations.Records(date(2027, 3, 12), people, courses, list(saves), [], []), False)

    def test_one_student_counts_once_for_a_course_name(self):
        courses = [(n, "2027-1", code, "합성 세미나", 3.0, "planned") for n in range(5) for code in ("A1", "A2")]
        term = self.overview([*courses, *((n, "2027-1", None, "직접 적은 과목", None, "planned") for n in range(6))])["terms"][0]
        self.assertEqual((6, 16, [{"name": "합성 세미나", "people": 5}]), (term["people"], term["courses"], term["top"]))

    def test_students_without_two_tracks_are_not_a_combination(self):
        self.assertEqual([[], [], ["합성 가트랙 + 합성 나트랙"]], [[row["name"] for row in self.overview([], tracks=tracks)["combos"]] for tracks in ((), ("합성 가트랙",), ("합성 나트랙", "합성 가트랙"))])

    def test_an_empty_plan_is_not_a_plan(self):
        shown = self.overview([(0, "2027-1", "A1", "합성 세미나", 3.0, "planned")], [(0, date(2027, 3, 11), True), (1, date(2027, 3, 11), True)])
        self.assertEqual((1, 1, {"year": 1, "people": 6, "fresh": 1, "stale": 0}), (shown["planned"], shown["lately"], shown["years"][0]))


class NoOperatorTests(ServerCase):
    def test_without_a_setting_nobody_is_an_operator(self):
        client = self.guest()
        body = self.ok(client.post("/api/auth/register", json={"username": "center", "password": "fixture-password-123", "cohortYear": 2026, "year": 1, "collegeId": "IT공과대학", "trackNames": []}), 201)
        self.assertIsNone(body["operator"])
        self.fails(client.get(HOME), 403, "OPERATOR_ONLY")
        with patch.dict("os.environ", {"TRACKFIT_OPERATORS": " Center , other"}):
            from server.config import Settings
            self.assertEqual(frozenset({"center", "other"}), Settings(data_dir=self.settings.data_dir).operators)
