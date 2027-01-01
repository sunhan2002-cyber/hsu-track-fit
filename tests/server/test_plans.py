"""계획 여러 안: 이름, 복사, 대표 지정, 지우기, 나란히 비교. 학생은 공개 시연용 가상 학생이고 과목은 학교가 공개한 교육과정의 것이다."""
from server import db, roadmaps
from tests.server.support import STUDENT_1, ServerCase
from tests.server.test_plan_checks import BASICS, PLAN, PlanCheckCase, items, without

ACTIVITY = {"kind": "program", "title": "합성 프로그램", "term": "2027-1"}


def places(plan):
    return [(i["courseId"], i["term"]) for i in plan["items"]]


class PlanCase(PlanCheckCase):
    def add(self, client=None, **body):
        return self.ok((client or self.client).post("/api/roadmaps", json=body), 201)

    def plans(self, client=None):
        return self.ok((client or self.client).get("/api/roadmaps"))

    def change(self, plan, **change):
        return self.client.patch(f"/api/roadmaps/{plan['roadmapId']}/settings", json=change)

    def edit(self, plan, rows, **more):
        return self.ok(self.client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": plan["version"], "items": rows, **more}))


class AlternativeTests(PlanCase):
    def test_a_copy_has_everything_but_shares_nothing(self):
        source = self.edit(self.roadmap, self.roadmap["items"] and [{k: v for k, v in i.items() if k != "recognitionStatus"} for i in self.roadmap["items"]], activities=[ACTIVITY])
        self.ok(self.change(source, maxCredits=17))
        copy = self.add(copyFrom=source["roadmapId"])
        self.assertEqual(("2안", False, 1, 17.0, None), tuple(copy[k] for k in ("name", "isMain", "version", "maxCredits", "sourceRoadmapId")))
        self.assertEqual(places(source), places(copy))
        self.assertEqual([("합성 프로그램", "2027-1")], [(a["title"], a["term"]) for a in copy["activities"]])
        for field, key in (("items", "itemId"), ("activities", "activityId")):
            self.assertFalse({i[key] for i in source[field]} & {i[key] for i in copy[field]})
        first, = self.ok(self.client.get(f"/api/roadmaps/{copy['roadmapId']}/versions"))
        self.assertEqual("1안에서 복사함", first["reason"])

        self.edit(copy, [], activities=[])
        self.ok(self.change(copy, maxCredits=None))
        self.assertEqual({**source, "maxCredits": 17.0}, self.ok(self.client.get(f"/api/roadmaps/{source['roadmapId']}")))
        self.ok(self.client.delete(f"/api/roadmaps/{source['roadmapId']}?expectedVersion={source['version']}"), 204)  # 원본을 지워도 복사본은 남는다.
        self.assertEqual([copy["roadmapId"]], [p["roadmapId"] for p in self.plans()])

    def test_edits_can_be_saved_as_another_plan(self):
        """수정안을 적용한 편집본을 새 안으로 저장하면 원래 계획은 그대로다."""
        kept, gone = self.roadmap["items"][0], self.roadmap["items"][1]
        with db.opened(self.settings.db_path) as conn:  # 학교 원장과 같다고 서버가 인정한 항목
            conn.execute("UPDATE roadmap_items SET recognition_status = 'approved' WHERE item_id IN (?, ?)", (kept["itemId"], gone["itemId"]))
        rows = [{k: kept[k] for k in ("itemId", "courseId", "term", "kind", "status")}, {"itemId": gone["itemId"], "courseId": gone["courseId"], "term": "2028-2"}, *items("V024003@2027-2")]
        made = self.add(copyFrom=self.roadmap["roadmapId"], items=rows, activities=[ACTIVITY], name=" 가볍게 듣기 ", reason="한 학기를 비우려고")
        self.assertEqual("가볍게 듣기", made["name"])
        self.assertEqual([(kept["courseId"], kept["term"]), (gone["courseId"], "2028-2"), ("V024003", "2027-2")], places(made))
        self.assertEqual(["approved", "needs_review", "needs_review"], [i["recognitionStatus"] for i in made["items"]])
        self.assertEqual("한 학기를 비우려고", self.ok(self.client.get(f"/api/roadmaps/{made['roadmapId']}/versions"))[0]["reason"])
        self.assertEqual(places(self.roadmap), places(self.ok(self.client.get(self.url))))
        self.fails(self.client.post("/api/roadmaps", json={"items": rows}), 400, "UNKNOWN_ITEM")  # 어느 계획의 항목인지 말하지 않았다.
        self.fails(self.client.post("/api/roadmaps", json={"items": items("V024003@2026-2")}), 400, "PLAN_TERM_PAST")
        self.assertEqual(2, len(self.plans()))

    def test_past_plans_are_copied_as_they_are(self):
        with db.opened(self.settings.db_path) as conn:
            conn.execute("UPDATE roadmap_items SET term = '2026-2' WHERE item_id = ?", (self.roadmap["items"][0]["itemId"],))
        self.assertEqual("2026-2", self.add(copyFrom=self.roadmap["roadmapId"])["items"][0]["term"])

    def test_names_stay_apart(self):
        second, third = self.add(), self.add()
        self.assertEqual(["1안", "2안", "3안"], [self.roadmap["name"], second["name"], third["name"]])
        self.assertEqual("빅데이터 중심", self.ok(self.change(second, name=" 빅데이터 중심 "))["name"])
        self.assertEqual("4안", self.add()["name"])  # 세 안이 있으니 네 번째 이름을 쓴다
        for name in ("1안", "빅데이터 중심"):
            self.fails(self.change(third, name=name), 409, "PLAN_NAME_TAKEN")
            self.fails(self.client.post("/api/roadmaps", json={"name": name}), 409, "PLAN_NAME_TAKEN")
        self.assertEqual("3안", self.ok(self.change(third, name="3안"))["name"])  # 자기 이름을 다시 적는 것은 괜찮다.
        for bad in ({"name": " "}, {"name": "가" * 31}, {"isMain": False}, {"version": 3}):
            with self.subTest(bad=bad):
                self.fails(self.change(third, **bad), 400, "INVALID_INPUT")

    def test_there_is_a_limit(self):
        for _ in range(roadmaps.MAX_PLANS - 1):
            last = self.add()
        error = self.fails(self.client.post("/api/roadmaps", json={}), 409, "PLAN_LIMIT")
        self.assertEqual({"maximum": 10}, error["details"])
        self.ok(self.client.delete(f"/api/roadmaps/{last['roadmapId']}?expectedVersion=1"), 204)
        self.add()

    def test_someone_elses_plan_is_out_of_reach(self):
        other, mine = self.session(STUDENT_1), self.roadmap["roadmapId"]
        self.fails(other.post("/api/roadmaps", json={"copyFrom": mine}), 404, "ROADMAP_NOT_FOUND")
        self.fails(other.patch(f"{self.url}/settings", json={"isMain": True}), 404, "ROADMAP_NOT_FOUND")
        self.fails(other.get(f"/api/roadmaps/comparison?id={mine}"), 404, "ROADMAP_NOT_FOUND")
        self.fails(self.client.post("/api/roadmaps", json={"studentId": STUDENT_1}), 409, "STUDENT_CHANGED")


class MainPlanTests(PlanCase):
    def used(self):
        """대표 계획을 쓰는 곳마다 어느 계획을 보는지."""
        return {self.ok(self.client.get("/api/graduation"))["basis"]["roadmapId"], self.ok(self.client.get("/api/today"))["roadmapId"],
                self.ok(self.client.get("/api/recommendations"))["basis"]["roadmapId"], self.plans()[0]["roadmapId"]}

    def test_the_main_plan_stays_until_the_student_moves_it(self):
        main, second = self.roadmap["roadmapId"], self.add(copyFrom=self.roadmap["roadmapId"])
        self.clock.advance(hours=1)
        self.edit(second, items(*PLAN[:3]))  # 다른 안을 나중에 고쳐도 대표는 그대로다.
        self.assertEqual({main}, self.used())
        self.assertEqual([True, False], [p["isMain"] for p in self.plans()])

        before = self.ok(self.client.get("/api/graduation"))
        self.assertTrue(self.ok(self.change(second, isMain=True))["isMain"])
        self.assertEqual({second["roadmapId"]}, self.used())
        self.assertEqual([True, False], [p["isMain"] for p in self.plans()])
        self.assertNotEqual(before["areas"], self.ok(self.client.get("/api/graduation"))["areas"])
        self.assertEqual(before["areas"], self.ok(self.client.get(f"/api/graduation?roadmapId={main}"))["areas"])

    def test_deleting_the_main_plan_hands_it_to_the_latest_one(self):
        older, newer = self.add(), self.add()
        self.clock.advance(hours=1)
        newer = self.edit(newer, items(*PLAN[:1]))
        self.fails(self.client.delete(f"{self.url}?expectedVersion=9"), 409, "VERSION_CONFLICT")
        self.ok(self.client.delete(f"{self.url}?expectedVersion=1"), 204)
        self.assertEqual([(newer["roadmapId"], True), (older["roadmapId"], False)], [(p["roadmapId"], p["isMain"]) for p in self.plans()])
        self.clock.advance(hours=1)
        self.edit(older, items(*PLAN[:2]))
        self.assertEqual({newer["roadmapId"]}, self.used())

    def test_a_plan_from_before_this_feature_is_the_main_one(self):
        client = self.session(STUDENT_1)  # 가상 학생을 처음 고르면 이름도 대표 표시도 없는 계획이 생긴다.
        plan, = self.plans(client)
        self.assertEqual([], self.sql("SELECT 1 FROM roadmap_settings WHERE roadmap_id = ?", plan["roadmapId"]))
        self.assertEqual(("1안", True), (plan["name"], plan["isMain"]))
        self.clock.advance(hours=1)
        self.add(client)
        self.assertEqual([("1안", True), ("2안", False)], [(p["name"], p["isMain"]) for p in self.plans(client)])


class ComparisonTests(PlanCase):
    def compare(self, *plans):
        return self.ok(self.client.get("/api/roadmaps/comparison", params={"id": [p["roadmapId"] for p in plans]}))["plans"]

    def test_plans_are_checked_the_same_way_as_on_their_own_page(self):
        light = self.add(items=without(BASICS, "V021003"), name="가볍게")
        empty, before = self.add(), self.dump()
        rows = self.compare(self.roadmap, light, empty)
        self.assertEqual(before, self.dump())
        self.assertEqual([self.roadmap, light, empty], [row["roadmap"] for row in rows])
        for row in rows:
            with self.subTest(plan=row["roadmap"]["name"]):
                url = f"/api/roadmaps/{row['roadmap']['roadmapId']}"
                checks = self.ok(self.client.post(f"{url}/checks", json={}))["checks"]
                self.assertEqual([(i["message"], i["status"]) for i in checks["issues"]], [(i["message"], i["status"]) for i in row["issues"]])
                self.assertEqual(checks["credits"]["plannedCreditsByTerm"], row["plannedCreditsByTerm"])
                areas = {a["areaId"]: a for a in self.ok(self.client.get(f"/api/graduation?roadmapId={row['roadmap']['roadmapId']}"))["areas"]}
                self.assertTrue(row["areas"])
                for area in row["areas"]:
                    self.assertEqual({k: areas[area["areaId"]][k] for k in area}, area)
        self.assertEqual([0, 1, 2], [len(row["issues"]) for row in rows])
        self.assertEqual([45.0, 39.0, 0], [row["plannedCredits"] for row in rows])
        self.assertEqual([light], [row["roadmap"] for row in self.compare(light, light)])

    def test_each_plan_uses_its_own_limit(self):
        tight = self.add(copyFrom=self.roadmap["roadmapId"])
        self.ok(self.change(tight, maxCredits=15))
        self.assertEqual([0, 1], [len(row["issues"]) for row in self.compare(self.roadmap, tight)])

    def test_three_plans_at_most(self):
        self.fails(self.client.get("/api/roadmaps/comparison", params={"id": ["a", "b", "c", "d"]}), 400, "INVALID_INPUT")
        self.fails(self.client.get("/api/roadmaps/comparison"), 400, "INVALID_INPUT")


del PlanCheckCase, ServerCase
