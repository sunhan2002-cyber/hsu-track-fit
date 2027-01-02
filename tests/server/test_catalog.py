"""W2-JG-01: 학기별 과목 목록 적재·재적재·충돌·조회."""
from copy import deepcopy
import json
import os
import subprocess
import sys
from unittest.mock import patch

from server import catalog, db, seed
from server.config import ROOT
from tests.server.support import STUDENT_1, STUDENT_2, ServerCase

DEMO = json.loads((ROOT / "data/academic/demo-catalog-2026-2.json").read_text(encoding="utf-8"))


def official(term="2026-2", **changes):
    """공식 목록 모양의 검사용 자료. 실제 학교 과목이 아니다."""
    row = {"courseCode": "TEST-101", "section": "A", "title": "검사용 과목", "credits": 3,
           "allocations": [{"trackCode": "SYN-T1", "category": "major_required"}], "objective": f"{term} 목표"}
    return {"catalogId": f"TEST-{term}", "term": term, "version": "1", "sourceStatus": "verified",
            "sourceUrl": "https://example.com/list", "checkedOn": "2026-12-26", "offerings": [row], **changes}


class CatalogTests(ServerCase):
    def load(self, data):
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            return catalog.load(conn, catalog.parse(data), self.clock())

    def refused(self, data, *codes):
        before = self.dump()
        with self.assertRaises(catalog.CatalogError) as raised:
            self.load(data)
        self.assertEqual(sorted(codes), sorted(p["code"] for p in raised.exception.problems))
        self.assertEqual(before, self.dump())
        return raised.exception.problems

    def course(self, client, course_id):
        return next(c for c in self.ok(client.get("/api/catalog"))["courses"] if c["courseId"] == course_id)

    def sections(self, client, **params):
        return self.ok(client.get("/api/offerings", params=params))

    def test_reloading_the_same_file_changes_nothing(self):
        before = self.dump("catalogs")
        report = self.load(DEMO)
        self.assertEqual((0, 0, 7, 0), tuple(report[k] for k in ("added", "updated", "unchanged", "unlisted")))
        self.assertEqual(1, report["missingObjective"])
        self.assertEqual(before, self.dump("catalogs"))

    def test_sections_and_terms_keep_their_own_objectives(self):
        client = self.session()
        self.load(official("2026-1"))
        self.load(official("2026-2"))
        basic = self.sections(client, term="2026-2", courseId="SYN-BASIC-01")
        self.assertEqual(["01", "02"], [r["section"] for r in basic])
        self.assertNotEqual(basic[0]["objective"], basic[1]["objective"])
        for term in ("2026-1", "2026-2"):
            self.assertEqual([f"{term} 목표"], [r["objective"] for r in self.sections(client, term=term, courseId="TEST-101")])
        self.assertIsNone(self.sections(client, term="2026-2", courseId="SYN-MAJOR-21")[0]["objective"])
        self.fails(client.get("/api/offerings", params={"term": "2026-여름"}), 400, "INVALID_INPUT")
        self.fails(self.guest().get("/api/offerings", params={"term": "2026-2"}), 401, "SESSION_REQUIRED")

    def test_past_list_never_confirms_a_later_term(self):
        client = self.session()
        self.load(official("2026-2"))
        self.assertEqual([], self.sections(client, term="2027-1"))
        self.assertEqual(["2026-2"], [o["term"] for o in self.course(client, "TEST-101")["offerings"]])
        self.load(official("2027-1"))
        offerings = {o["term"]: (o["status"], o["sourceStatus"], o["sourceUrl"]) for o in self.course(client, "TEST-101")["offerings"]}
        self.assertEqual(("confirmed", "verified", "https://example.com/list"), offerings["2027-1"])
        self.load(official("2027-2", sourceStatus="needs_review", sourceUrl=None))
        self.assertEqual("needs_review", self.course(client, "TEST-101")["offerings"][-1]["status"])

    def test_revised_file_updates_and_marks_dropped_sections(self):
        client = self.session(STUDENT_2)
        revised = deepcopy(DEMO)
        revised.update(version="synthetic-2", checkedOn="2026-12-27")
        dropped = revised["offerings"].pop(3)["courseCode"]
        revised["offerings"][0]["objective"] = "고친 목표"
        report = self.load(revised)
        self.assertEqual((0, 1, 5, 1), tuple(report[k] for k in ("added", "updated", "unchanged", "unlisted")))
        self.assertEqual("고친 목표", self.sections(client, term="2026-2", courseId="SYN-BASIC-01")[0]["objective"])
        self.assertEqual((None, "needs_review"), (self.course(client, dropped)["category"], self.course(client, dropped)["offerings"][0]["status"]))
        self.refused(DEMO, "OLDER_THAN_LOADED")
        seed.seed(self.settings.db_path)  # 서버를 예전 버전으로 되돌린 경우. 시작이 막히면 안 된다.
        self.load(revised)
        revised["offerings"].append(DEMO["offerings"][3])
        self.clock.advance(minutes=1)
        report = self.load(revised)
        self.assertEqual((0, 1), (report["added"], report["updated"]))
        self.assertEqual("confirmed", self.course(client, dropped)["offerings"][0]["status"])

    def test_bad_files_load_nothing_and_report_every_problem(self):
        row = official()["offerings"][0]
        problems = self.refused(official(offerings=[{**row, "courseCode": "TEST 101"}, row, {**row, "section": "B", "credits": "셋"}]),
                                "string_pattern_mismatch", "float_parsing")
        self.assertEqual(["offerings.1.courseCode", "offerings.3.credits"], [p["at"] for p in problems])
        self.refused(official(offerings=[row, row]), "DUPLICATE_SECTION")
        self.refused(official(offerings=[row, {**row, "section": "B", "credits": 2}]), "COURSE_CODE_CONFLICT")
        self.refused(official(offerings=[{**row, "professor": "비공개이름"}]), "extra_forbidden")
        self.refused(official(sourceUrl=None), "value_error")
        self.refused(official(offerings=[]), "too_short")
        self.refused(official(offerings=[{**row, "courseCode": "SYN-COURSE-01"}]), "SYNTHETIC_CODE_CONFLICT")
        self.load(official())
        self.refused(official(catalogId="ANOTHER"), "SECTION_IN_OTHER_CATALOG")
        self.refused(official(term="2027-1", catalogId="TEST-2026-2"), "CATALOG_TERM_CHANGED")

    def test_course_name_and_credits_follow_the_latest_term(self):
        client = self.session()
        row = official()["offerings"][0]
        self.load(official("2026-2"))
        report = self.load(official("2026-1", offerings=[{**row, "title": "옛 이름", "credits": 2}]))
        self.assertEqual([], report["changedCourses"])
        self.assertEqual(("검사용 과목", 3), (self.course(client, "TEST-101")["title"], self.course(client, "TEST-101")["credits"]))
        report = self.load(official("2027-1", offerings=[{**row, "title": "새 이름"}]))
        self.assertEqual((["TEST-101"], "새 이름"), (report["changedCourses"], self.course(client, "TEST-101")["title"]))
        self.assertEqual("옛 이름", self.sections(client, term="2026-1", courseId="TEST-101")[0]["title"])

    def test_category_is_shown_only_when_it_is_certain_for_the_student(self):
        def shown(student):
            client = self.session(student)
            return {c["courseId"]: (c["category"], c["trackSlot"]) for c in self.ok(client.get("/api/catalog"))["courses"]}
        two_tracks, undecided = shown(STUDENT_2), shown(STUDENT_1)
        self.assertEqual(("major_basic", 1), two_tracks["SYN-BASIC-01"])
        self.assertEqual(("major_elective", 1), two_tracks["SYN-MAJOR-11"])  # 다른 트랙(T3)의 전공필수는 섞지 않는다
        self.assertEqual(("major_elective", None), two_tracks["SYN-MAJOR-31"])  # 두 트랙 모두 전공선택: 구분은 정해지고 어느 트랙 학점인지만 미정
        self.assertEqual((None, None), two_tracks["SYN-COURSE-01"])  # 목록에 없는 1주차 과목
        self.assertEqual((None, None), undecided["SYN-BASIC-01"])
        self.assertEqual(("liberal_elective", None), undecided["SYN-LIBERAL-11"])

    def test_every_track_allocation_reaches_the_catalog(self):
        """제1·제2트랙 모두 전공선택인 과목과 다른 트랙 과목도 이수구분을 잃지 않는다."""
        row = official()["offerings"][0]
        both = [{"trackCode": "SYN-T1", "category": "major_required"}, {"trackCode": "SYN-T2", "category": "major_elective"}]
        self.load(official(offerings=[{**row, "allocations": both}]))
        catalog = self.ok(self.session(STUDENT_2).get("/api/catalog"))
        courses = {c["courseId"]: c for c in catalog["courses"]}
        self.assertEqual({"SYN-T1": "major_required", "SYN-T2": "major_elective"}, courses["TEST-101"]["tracks"])
        self.assertEqual((None, None, [1, 2]), tuple(courses["TEST-101"][k] for k in ("category", "trackSlot", "trackSlots")))
        self.assertEqual([1, 2], courses["SYN-MAJOR-31"]["trackSlots"])
        self.assertEqual([1, 2], [t["slot"] for t in catalog["tracks"]][:2])  # 내 트랙이 먼저 온다
        undecided = {c["courseId"]: c for c in self.ok(self.session(STUDENT_1).get("/api/catalog"))["courses"]}
        self.assertEqual((None, []), (undecided["TEST-101"]["category"], undecided["TEST-101"]["trackSlots"]))
        self.assertEqual(2, len(undecided["TEST-101"]["tracks"]))

    def test_missing_official_categories_come_from_the_timetable_facts(self):
        """목록 파일에 없던 선택필수교양·일반선택은 같은 학기의 공식 시간표 구분으로 채운다."""
        row = official()["offerings"][0]
        self.load(official("2026-2", offerings=[{**row, "courseCode": "GEN0658", "allocations": []}, {**row, "allocations": []}]))
        client = self.session()
        self.assertEqual(("liberal_distribution", None), tuple(self.course(client, "GEN0658")[k] for k in ("category", "trackSlot")))
        self.assertIsNone(self.course(client, "TEST-101")["category"])  # 모르는 과목은 추측하지 않는다

    def test_command_line_loads_and_refuses(self):
        def run(data):
            path = self.settings.data_dir / "list.json"
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            return subprocess.run([sys.executable, "-m", "server.catalog", str(path)], cwd=ROOT, capture_output=True, encoding="utf-8",
                                  env={**os.environ, "TRACKFIT_DATA_DIR": str(self.settings.data_dir), "PYTHONUTF8": "1"})
        good = run(official())
        self.assertEqual((0, 1), (good.returncode, json.loads(good.stdout)["added"]), good.stderr)
        bad = run(official(offerings=official()["offerings"] * 2))
        self.assertEqual(1, bad.returncode)
        self.assertIn("DUPLICATE_SECTION: TEST-101-A", bad.stderr)


class UpgradeTests(ServerCase):
    def test_week1_database_keeps_everything(self):
        """2주차 이전 migration까지만 적용한 DB에 자료를 넣고 올린다. 있던 행은 하나도 바뀌지 않아야 한다."""
        old = self.settings.data_dir / "old-migrations"
        old.mkdir()
        for name in ("0001_init.sql", "0002_session_scope.sql"):
            (old / name).write_bytes((db.MIGRATIONS / name).read_bytes())
        path = self.settings.data_dir / "week1.sqlite3"
        with patch.object(db, "MIGRATIONS", old):
            db.migrate(path)
        with db.opened(self.settings.db_path) as conn:
            self.session()
            conn.execute("ATTACH ? AS old", (str(path),))
            conn.execute("PRAGMA foreign_keys = OFF")
            for table in ("students", "courses", "rules", "calendar", "owner_profiles", "sessions", "roadmaps", "roadmap_items"):
                conn.execute(f"INSERT INTO old.{table} SELECT * FROM main.{table}")

        def rows():
            with db.opened(path) as conn:
                names = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'") if r[0] != "schema_migrations"]
                return {n: [tuple(r) for r in conn.execute(f"SELECT * FROM {n}")] for n in names}
        before = rows()
        self.assertTrue(before["sessions"] and before["roadmap_items"])
        db.migrate(path)
        after = rows()
        self.assertEqual(before, {n: after[n] for n in before})
        self.assertEqual({"catalogs", "offerings", "academic_ledgers", "histories", "roadmap_activities", "accounts", "auth_limits", "career_cache", "eclass_snapshots", "custom_courses", "ai_cache", "program_listing",
                          "roadmap_versions", "roadmap_settings", "consultation_notes", "course_reflections", "portfolios", "shared_roadmaps", "shared_roadmap_uses", "plan_marks",
                          "usage_recent", "usage_days", "center_roadmaps", "center_roadmap_uses"}, set(after) - set(before))
        db.migrate(path)
        self.assertEqual(after, rows())
