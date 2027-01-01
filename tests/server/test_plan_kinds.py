"""학사제도와 졸업 후 5년 계획. 과목, 비교과와 같은 계획에 같은 version으로 저장된다."""
import json
from unittest.mock import patch
from urllib.parse import urlsplit

from server import db
from server.config import ROOT
from tests.server.support import ServerCase
from tests.server.test_plan_checks import PlanCheckCase

LEAVE = {"kind": "system", "title": "일반휴학", "term": "2028-1"}
AFTER = {"kind": "after", "title": "합성 자격증을 따고\n데이터 분석가로 일한다.", "term": "G1"}


class PlanKindTests(PlanCheckCase):
    def save(self, *activities, version=1, status=200, code=None):
        reply = self.client.patch(self.url, json={"expectedVersion": version, "items": [], "activities": list(activities)})
        return self.fails(reply, status, code) if code else self.ok(reply)

    def test_both_are_saved_kept_in_versions_copied_and_put_on_the_sheet(self):
        saved = self.save({**AFTER, "term": "G3", "title": "대학원 진학"}, LEAVE, AFTER)
        kept = [(a["kind"], a["term"], a["title"], a["points"]) for a in saved["activities"]]
        self.assertEqual([("after", "G3", "대학원 진학", None), ("system", "2028-1", "일반휴학", None), ("after", "G1", AFTER["title"], None)], kept)
        again = self.save(*({k: a[k] for k in ("activityId", "kind", "title", "term")} for a in saved["activities"][1:]), version=2)
        self.assertEqual([a["activityId"] for a in saved["activities"][1:]], [a["activityId"] for a in again["activities"]])
        versions = self.ok(self.client.get(f"{self.url}/versions"))
        self.assertEqual([2, 3], [len(v["activities"]) for v in versions[:2]])
        copied = self.ok(self.client.post("/api/roadmaps", json={"copyFrom": saved["roadmapId"]}), 201)
        self.assertEqual(kept[1:], [(a["kind"], a["term"], a["title"], a["points"]) for a in copied["activities"]])
        terms = self.ok(self.client.get("/api/consultation"))["plan"]["terms"]
        self.assertEqual(["2028-1", "G1"], [t["term"] for t in terms])  # 졸업 후는 모든 학기의 뒤에 온다.
        self.assertEqual(("after", AFTER["title"]), tuple(terms[1]["activities"][0][k] for k in ("kind", "title")))

    def test_they_change_no_credits_points_or_problems(self):
        before = self.ok(self.client.get("/api/graduation"))["areas"], self.check()["issues"]
        self.ok(self.client.patch(self.url, json={"expectedVersion": 1, "items": [{k: v for k, v in i.items() if k != "recognitionStatus"} for i in self.roadmap["items"]], "activities": [LEAVE, AFTER]}))
        self.assertEqual(before, (self.ok(self.client.get("/api/graduation"))["areas"], self.check()["issues"]))

    def test_each_kind_takes_only_its_own_when(self):
        for bad in ({**AFTER, "term": "2028-1"}, {**AFTER, "term": "G0"}, {**AFTER, "term": "G6"}, {**LEAVE, "term": "G1"}, {"kind": "program", "title": "합성 프로그램", "term": "G1"},
                    {**AFTER, "points": 10}, {**LEAVE, "points": 10}, {**AFTER, "title": "  "}, {**AFTER, "title": "가" * 301}, {**LEAVE, "kind": "other"}):
            with self.subTest(bad):
                self.save(bad, status=400, code="INVALID_INPUT")
        self.save({**LEAVE, "term": "2026-2"}, status=400, code="PLAN_TERM_PAST")
        self.save({**AFTER, "title": "가" * 300})

    def test_the_catalog_lists_official_systems(self):
        facts = self.ok(self.client.get("/api/catalog"))["schoolSystems"]
        self.assertEqual(json.loads((ROOT / "data/academic/school-systems-2026.json").read_text(encoding="utf-8"))["systems"], facts["systems"])
        self.assertRegex(facts["checkedOn"], r"^\d{4}-\d\d-\d\d$")
        self.assertIn("Micro Degree과정", [s["name"] for s in facts["systems"]])
        self.assertEqual(len(facts["systems"]), len({s["id"] for s in facts["systems"]}))
        for system in facts["systems"]:
            address = urlsplit(system["url"])
            self.assertEqual(("https", True), (address.scheme, address.hostname.endswith("hansung.ac.kr")), system["id"])


class MigrationTests(ServerCase):
    def test_saved_activities_survive_the_new_kinds(self):
        """0013까지만 적용한 DB의 활동이 표를 새로 만든 뒤에도 그대로이고, 계획을 지우면 함께 지워진다."""
        old = self.settings.data_dir / "old-migrations"
        old.mkdir()
        for file in db.MIGRATIONS.glob("*.sql"):
            if file.name < "0014":
                (old / file.name).write_bytes(file.read_bytes())
        path = self.settings.data_dir / "old.sqlite3"
        with patch.object(db, "MIGRATIONS", old):
            db.migrate(path)
        rows = [("A1", "R1", 0, "program", "합성 프로그램", "2027-1", 20), ("A2", "R1", 1, "external", "합성 봉사", "2027-2", None)]
        with db.opened(path) as conn:
            conn.execute("INSERT INTO students VALUES ('S1', 1, '{}')")
            conn.execute("INSERT INTO roadmaps VALUES ('R1', NULL, 'S1', 1, NULL, 'x')")
            conn.executemany("INSERT INTO roadmap_activities VALUES (?, ?, ?, ?, ?, ?, ?)", rows)
        db.migrate(path)
        with db.opened(path) as conn:
            self.assertEqual(rows, [tuple(r) for r in conn.execute("SELECT * FROM roadmap_activities ORDER BY position")])
            self.assertEqual(["roadmap_activities_roadmap"], [r["name"] for r in conn.execute("PRAGMA index_list(roadmap_activities)") if r["origin"] == "c"])
            conn.execute("INSERT INTO roadmap_activities VALUES ('A3', 'R1', 2, 'after', '합성 계획', 'G1', NULL)")
            conn.execute("DELETE FROM roadmaps")
            self.assertEqual(0, conn.execute("SELECT count(*) FROM roadmap_activities").fetchone()[0])
