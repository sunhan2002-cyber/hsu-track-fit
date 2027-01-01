"""로드맵 공개, 찾기, 가져오기. 공개한 사람과 이수한 과목은 응답 어디에도 나오지 않는다."""
import json

from server import db, shared_roadmaps
from tests.server.support import STUDENT_1
from tests.server.test_plan_checks import PlanCheckCase
from tests.server.test_real_account_checks import RealAccountCase

LIST = "/api/shared-roadmaps"
TEXT = {"title": "합성 데이터 로드맵", "job": "합성 데이터 분석가", "intro": "합성 소개", "activities": True, "after": True}
ACTIVITIES = [{"kind": "program", "title": "합성 발표 모임", "term": "2027-2", "points": 20}, {"kind": "system", "title": "합성 학사제도", "term": "2028-1"},
              {"kind": "after", "title": "합성 대학원 진학", "term": "G2"}]
MINE = ["V022901", "V024901"]  # 합성 시간표의 빅데이터트랙 전공필수와 웹공학트랙 전공필수


class SharedCase(RealAccountCase):
    """가입한 계정 셋. 3학년이고 2026년 2학기까지 마쳤다."""

    def setUp(self):
        super().setUp()
        self.other, self.third = self.register("student2"), self.register("student3")

    def make(self, client=None, activities=ACTIVITIES, status="planned", courses=MINE, term="2027-2"):
        return self.ok((client or self.client).post("/api/roadmaps", json={
            "items": [{"courseId": code, "term": term, "status": status} for code in courses], "activities": activities}), 201)

    def share(self, plan, client=None, status=200, code=None, **changes):
        client = client or self.client
        reply = client.put(f"/api/roadmaps/{plan['roadmapId']}/share", json={"studentId": self.me(client)["studentId"], "expectedVersion": plan["version"], **TEXT, **changes})
        return self.fails(reply, status, code) if code else self.ok(reply, status)

    def listed(self, client=None, **query):
        return self.ok((client or self.other).get(LIST, params=query))

    def titles(self, client=None, **query):
        return [card["title"] for card in self.listed(client, **query)["shared"]]

    def bring(self, share_id, client=None, status=201, code=None):
        client = client or self.other
        reply = client.post(f"{LIST}/{share_id}/imports", json={"studentId": self.me(client)["studentId"]})
        return self.fails(reply, status, code) if code else self.ok(reply, status)

    def report(self, share_id, client):
        self.ok(client.post(f"{LIST}/{share_id}/reports", json={"studentId": self.me(client)["studentId"]}), 204)


class PublishTests(SharedCase):
    def test_only_the_plan_is_published_and_only_after_i_say_so(self):
        self.school()
        custom = self.ok(self.client.post("/api/custom-courses", json={"studentId": self.me()["studentId"], "title": "합성 직접 과목", "credits": 2}), 201)
        plan = self.make(courses=[*MINE, custom["courseId"]])
        plan = self.ok(self.client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={
            "expectedVersion": 1, "items": [*({k: i[k] for k in ("itemId", "courseId", "term")} for i in plan["items"]),
                                            {"courseId": "V021901", "term": "2026-2", "status": "completed"}, {"courseId": "GEN9001", "term": "2027-1", "status": "registered"}]}))
        draft = self.ok(self.client.get(f"/api/roadmaps/{plan['roadmapId']}/share"))
        self.assertEqual((2, None, 0), (draft["version"], draft["published"], self.listed()["total"]))
        shown = self.share(plan)
        self.assertEqual({**{k: draft["preview"][k] for k in ("terms", "after", "courseCount", "credits", "activityCount", "tracks")}, "mine": True},
                         {k: shown[k] for k in ("terms", "after", "courseCount", "credits", "activityCount", "tracks", "mine")})
        # 3학년 학생의 2027-2는 4학년 2학기다. 이수했거나 신청한 과목은 없고, 직접 적은 과목은 코드를 알리지 않는다.
        self.assertEqual([("4-2", 3, ["합성 발표 모임"]), ("5-1", 0, ["합성 학사제도"])],
                         [(t["level"], len(t["courses"]), [a["title"] for a in t["activities"]]) for t in shown["terms"]])
        self.assertEqual([("V022901", "major_required", "빅데이터트랙"), ("V024901", "major_required", "웹공학트랙"), (None, None, None)],
                         [(c["courseId"], c["category"], c["track"]) for c in shown["terms"][0]["courses"]])
        self.assertEqual((8, 2, ["웹공학트랙", "빅데이터트랙"], [{"term": "G2", "title": "합성 대학원 진학"}]),
                         (shown["credits"], shown["activityCount"], shown["tracks"], shown["after"]))

        owner = self.sql("SELECT owner_id, student_id FROM accounts WHERE username = 'student1'")[0]
        for text in (json.dumps(self.listed(), ensure_ascii=False), json.dumps(self.ok(self.other.get(f"{LIST}/{shown['shareId']}")), ensure_ascii=False)):
            self.assertIn(TEXT["title"], text)
            for secret in (*owner.values(), plan["roadmapId"], custom["courseId"], "student1", "2024", "cohort", "합성 글쓰기", "합성 다른 트랙 필수", "합성 교양"):
                self.assertNotIn(secret, text)
        self.assertFalse(self.listed()["shared"][0]["mine"])

    def test_activities_and_after_plans_can_be_kept_back(self):
        shown = self.share(self.make(), activities=False, after=False)
        self.assertEqual((0, [], [[]]), (shown["activityCount"], shown["after"], [t["activities"] for t in shown["terms"]]))
        self.assertNotIn("합성 대학원 진학", str(self.sql("SELECT record_json FROM shared_roadmaps")))

    def test_what_i_saw_is_what_goes_out(self):
        plan = self.make()
        self.fails(self.client.put(f"/api/roadmaps/{plan['roadmapId']}/share", json={"studentId": "someone-else", "expectedVersion": 1, **TEXT}), 409, "STUDENT_CHANGED")
        self.share({**plan, "version": 2}, status=409, code="VERSION_CONFLICT")
        self.fails(self.other.get(f"/api/roadmaps/{plan['roadmapId']}/share"), 404, "ROADMAP_NOT_FOUND")
        self.share(plan, self.other, status=404, code="ROADMAP_NOT_FOUND")
        self.share(self.make(activities=[], courses=[]), status=409, code="NOTHING_TO_SHARE")
        self.share(self.make(status="completed", activities=[]), status=409, code="NOTHING_TO_SHARE")
        for bad in ({"title": " 가 "}, {"title": "가" * 41}, {"job": "가" * 41}, {"intro": "가" * 201}, {"after": None}):
            with self.subTest(bad):
                self.share(plan, status=400, code="INVALID_INPUT", **bad)
        self.assertEqual([], self.sql("SELECT * FROM shared_roadmaps"))

    def test_later_edits_stay_private_until_i_publish_again(self):
        plan = self.make()
        first = self.share(plan)
        changed = self.ok(self.client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": 1, "items": [], "activities": [{**ACTIVITIES[0], "title": "합성 새 모임"}]}))
        self.assertEqual(2, self.listed()["shared"][0]["courseCount"])
        self.clock.advance(days=1)
        again = self.share(changed, title="합성 새 제목")
        self.assertEqual((first["shareId"], 0, ["합성 새 제목"]), (again["shareId"], again["courseCount"], self.titles()))
        self.assertGreater(again["publishedAt"], first["publishedAt"])

    def test_i_can_take_it_back_and_a_deleted_plan_takes_it_along(self):
        plan, second = self.make(), self.make(courses=MINE[:1])
        shown, gone = self.share(plan), self.share(second, title="합성 둘째")
        brought = self.bring(shown["shareId"])["roadmap"]
        self.fails(self.other.delete(f"/api/roadmaps/{plan['roadmapId']}/share"), 404, "ROADMAP_NOT_FOUND")
        self.ok(self.client.delete(f"/api/roadmaps/{plan['roadmapId']}/share"), 204)
        self.ok(self.client.delete(f"/api/roadmaps/{second['roadmapId']}?expectedVersion=1"), 204)
        self.assertEqual([], self.titles(self.client))
        for share_id in (shown["shareId"], gone["shareId"]):
            self.fails(self.other.get(f"{LIST}/{share_id}"), 404, "SHARED_ROADMAP_NOT_FOUND")
        self.assertEqual([], self.sql("SELECT * FROM shared_roadmap_uses"))
        self.ok(self.other.get(f"/api/roadmaps/{brought['roadmapId']}"))  # 가져간 계획안은 그 학생의 것이다.


class FindTests(SharedCase):
    def test_words_tracks_and_order(self):
        third = self.register("student4", trackNames=["빅데이터트랙", "모바일소프트웨어트랙"])
        first, second = self.share(self.make(courses=MINE[:1]), title="합성 가"), self.share(self.make(self.other, activities=[]), self.other, title="합성 나", job="", intro="")
        self.clock.advance(days=1)
        last = self.share(self.make(third, courses=["V021901"], activities=[]), third, title="합성 다", job="")
        self.assertEqual(["합성 다", "합성 나", "합성 가"], self.titles(self.third, sort="new")[:1] + sorted(self.titles(self.third, sort="new")[1:], reverse=True))
        self.ok(self.third.get(f"{LIST}/{first['shareId']}"))
        self.ok(self.third.get(f"{LIST}/{second['shareId']}"))
        self.ok(self.client.get(f"{LIST}/{second['shareId']}"))
        self.bring(first["shareId"], self.third)
        self.assertEqual(["합성 가", "합성 나", "합성 다"], self.titles(self.third))  # 가져간 수, 본 수, 최근 순서
        self.assertEqual(["합성 나", "합성 가", "합성 다"], self.titles(self.third, sort="views"))
        self.assertEqual([True, False, False], [card["popular"] for card in self.listed(self.third)["shared"]])
        self.assertEqual(["합성 가"], self.titles(self.third, q="합성데이터  분석가"))
        self.assertEqual(["합성 가"], self.titles(self.third, q="발표 모임"))
        self.assertEqual(["합성 나"], self.titles(self.third, q="웹필수"))
        self.assertEqual([], self.titles(self.third, q="합성 없는말"))
        self.assertEqual(["합성 다"], self.titles(self.third, primary="V022"))
        self.assertEqual(["합성 가", "합성 나"], self.titles(self.third, primary="V024", secondary="V022"))
        self.assertEqual(["합성 다"], self.titles(self.third, secondary="V021"))
        self.fails(self.third.get(LIST, params={"sort": "other"}), 400, "INVALID_INPUT")
        self.assertEqual(last["shareId"], self.listed(self.third, primary="V022")["shared"][0]["shareId"])

    def test_accounts_are_counted_once_and_the_author_never(self):
        shown = self.share(self.make())
        demo = self.session(STUDENT_1)
        for client in (self.client, self.other, self.other, self.third, demo):
            self.ok(client.get(f"{LIST}/{shown['shareId']}"))
        self.bring(shown["shareId"])
        self.bring(shown["shareId"])
        self.bring(shown["shareId"], self.client)
        seen = self.ok(demo.get(f"{LIST}/{shown['shareId']}"))
        self.assertEqual((2, 1), (seen["views"], seen["imports"]))

    def test_a_demo_students_plan_stays_in_that_demo(self):
        demo = self.session("SYN-STU-03")
        plan = self.ok(demo.post("/api/roadmaps", json={"items": [{"courseId": "SYN-COURSE-01", "term": "2027-1"}]}), 201)
        shown = self.ok(demo.put(f"/api/roadmaps/{plan['roadmapId']}/share", json={"studentId": "SYN-STU-03", "expectedVersion": 1, **TEXT}))
        self.assertEqual([TEXT["title"]], [card["title"] for card in self.ok(demo.get(LIST))["shared"]])
        self.assertEqual([], self.titles())
        self.fails(self.other.get(f"{LIST}/{shown['shareId']}"), 404, "SHARED_ROADMAP_NOT_FOUND")
        self.fails(self.session("SYN-STU-03").get(f"{LIST}/{shown['shareId']}"), 404, "SHARED_ROADMAP_NOT_FOUND")
        with db.opened(self.settings.db_path) as conn:  # 학년을 모르면 학년과 학기를 지어내지 않는다.
            conn.execute("UPDATE students SET record_json = json_remove(record_json, '$.year') WHERE student_id = 'SYN-STU-03'")
        self.fails(demo.get(f"/api/roadmaps/{plan['roadmapId']}/share"), 409, "SCHOOL_YEAR_NEEDED")
        self.fails(demo.post(f"{LIST}/V021/imports", json={"studentId": "SYN-STU-03"}), 409, "SCHOOL_YEAR_NEEDED")

    def test_reports_hide_it_first_from_me_then_from_everyone(self):
        plan = self.make()
        shown, fourth = self.share(plan), self.register("student4")
        self.report(shown["shareId"], self.client)  # 내 것은 신고해도 아무 일이 없다.
        self.report(shown["shareId"], self.other)
        self.assertEqual(([], [TEXT["title"]]), (self.titles(self.other), self.titles(self.third)))
        self.fails(self.other.get(f"{LIST}/{shown['shareId']}"), 404, "SHARED_ROADMAP_NOT_FOUND")
        self.fails(self.session(STUDENT_1).post(f"{LIST}/{shown['shareId']}/reports", json={"studentId": STUDENT_1}), 403, "ACCOUNT_ONLY")
        self.report(shown["shareId"], self.third)
        self.assertEqual([TEXT["title"]], self.titles(fourth))
        self.report(shown["shareId"], fourth)
        self.assertEqual([], self.titles(self.register("student5")))
        self.assertEqual([True], [card["hidden"] for card in self.listed(self.client)["shared"]])
        again = self.share(plan, title="합성 고친 제목")
        self.assertEqual((False, ["합성 고친 제목"]), (again["hidden"], self.titles(self.other)))


class BringTests(SharedCase):
    def test_it_becomes_a_new_plan_of_mine_in_my_own_terms(self):
        """4학년이 될 학생의 계획을 1학년이 가져온다. 학년과 학기를 맞추고 이미 들은 과목과 없는 과목은 뺀다."""
        custom = self.ok(self.client.post("/api/custom-courses", json={"studentId": self.me()["studentId"], "title": "합성 직접 과목", "credits": 2}), 201)
        shown = self.share(self.make(courses=["V022901", "V024901", "V024902", custom["courseId"]], term="2027-1"))
        young = self.register("student4", year=1, trackNames=[], cohortYear=2026)
        mine = self.ok(young.post("/api/roadmaps", json={"items": []}), 201)
        history = self.ok(young.get("/api/history"))
        self.ok(young.patch("/api/history", json={"expectedVersion": history["version"], "goal": None, "interests": [], "activities": [], "courses": [
            {"term": "2026-2", "courseCode": "V024901", "title": "합성 웹 필수 가", "credits": 3, "status": "completed"},
            {"term": "2026-2", "courseCode": "V024902", "title": "합성 웹 필수 나", "credits": 3, "status": "failed"}]}))
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            record = json.loads(conn.execute("SELECT record_json FROM shared_roadmaps").fetchone()[0])
            record["terms"][0]["courses"].append({"courseId": "X999999", "title": "합성 없어진 과목", "credits": 3, "category": None, "trackCode": None})
            record["terms"][0]["courses"].append(record["terms"][0]["courses"][0])
            conn.execute("UPDATE shared_roadmaps SET record_json = ?", (json.dumps(record),))
        brought = self.bring(shown["shareId"], young)
        plan = brought["roadmap"]
        # 공개한 학생의 4학년 1학기는 1학년을 마친 학생에게 2029년 1학기다.
        self.assertEqual([("V022901", "2029-1", "planned", "needs_review"), ("V024902", "2029-1", "planned", "needs_review")],
                         [(i["courseId"], i["term"], i["status"], i["recognitionStatus"]) for i in plan["items"]])
        self.assertEqual([("program", "합성 발표 모임", "2029-2", 20), ("system", "합성 학사제도", "2030-1", None), ("after", "합성 대학원 진학", "G2", None)],
                         [(a["kind"], a["title"], a["term"], a["points"]) for a in plan["activities"]])
        self.assertEqual([("합성 웹 필수 가", "이미 들었거나 듣고 있는 과목"), ("합성 직접 과목", "공개한 학생이 직접 적은 과목"), ("합성 없어진 과목", "내 과목 목록에 없는 과목")],
                         [(row["title"], row["reason"]) for row in brought["left"]])
        self.assertEqual(([], TEXT["title"], False), (brought["moved"], plan["name"], plan["isMain"]))
        self.assertEqual(mine, self.ok(young.get(f"/api/roadmaps/{mine['roadmapId']}")))
        self.assertEqual(f"'{TEXT['title']}'에서 가져옴", self.ok(young.get(f"/api/roadmaps/{plan['roadmapId']}/versions"))[0]["reason"])
        self.assertEqual(f"{TEXT['title']} 2", self.bring(shown["shareId"], young)["roadmap"]["name"])

    def test_past_grades_move_and_nothing_left_is_told(self):
        young = self.register("student4", year=2)
        shown = self.share(self.make(young, courses=["V022901"], activities=[], term="2027-1"), young)  # 3학년 1학기
        senior = self.register("student5", year=4)
        brought = self.bring(shown["shareId"], senior)
        self.assertEqual((["합성 데이터 필수"], ["2027-1"]), (brought["moved"], [i["term"] for i in brought["roadmap"]["items"]]))
        self.school([{"term": "2026-1", "courseCode": "V022901", "title": "합성 데이터 필수", "credits": 3.0, "category": "major_required", "trackSlot": None,
                      "status": "completed", "grade": "A0"}], client=senior)
        before = len(self.ok(senior.get("/api/roadmaps")))
        self.bring(shown["shareId"], senior, status=409, code="NOTHING_TO_BRING")
        self.assertEqual(before, len(self.ok(senior.get("/api/roadmaps"))))
        self.fails(senior.post(f"{LIST}/{shown['shareId']}/imports", json={"studentId": "someone-else"}), 409, "STUDENT_CHANGED")
        self.bring("no-such-id", status=404, code="SHARED_ROADMAP_NOT_FOUND")

    def test_a_long_title_still_makes_a_name(self):
        shown = self.share(self.make(), title="합성 " + "가" * 37)
        names = [self.bring(shown["shareId"])["roadmap"]["name"] for _ in range(2)]
        self.assertEqual(["합성 " + "가" * 27, "합성 " + "가" * 24 + " 2"], names)


class SchoolPathwayTests(PlanCheckCase):
    def school(self, client=None, **query):
        return self.ok((client or self.client).get(LIST, params=query))["school"]

    def test_my_pair_comes_first_then_my_tracks_then_the_rest(self):
        cards = self.school()
        self.assertEqual(["V021-V022", "V021", "V022"], [card["shareId"] for card in cards[:3]])
        self.assertEqual(sorted(card["title"] for card in cards[3:]), [card["title"] for card in cards[3:]])
        self.assertEqual({("school", 0, 0, None, False)}, {(c["kind"], c["views"], c["imports"], c["publishedAt"], c["mine"]) for c in cards})
        self.assertEqual("모바일소프트웨어트랙 + 빅데이터트랙 추천 로드맵", cards[0]["title"])
        self.assertIn("데이터베이스 개발자", cards[0]["job"])
        self.assertLessEqual(len(cards[0]["job"].split(", ")), shared_roadmaps.MAX_JOBS)

    def test_tracks_and_words_choose_which_one(self):
        self.assertEqual(["V022-V021"], [c["shareId"] for c in self.school(primary="V022", secondary="V021")])
        self.assertEqual(["V024"], [c["shareId"] for c in self.school(secondary="V024")])
        self.assertEqual([], self.school(primary="V023"))  # 학교 누리집에 과목 표가 없는 트랙
        self.assertEqual([], self.school(primary="V021", secondary="V021"))
        found = [c["shareId"] for c in self.school(q="데이터마이닝")]
        self.assertIn("V021-V022", found)
        self.assertNotIn("V021", found)
        for share_id in ("V023", "V021-V021", "V021-V022-V024", "NOPE"):
            self.fails(self.client.get(f"{LIST}/{share_id}"), 404, "SHARED_ROADMAP_NOT_FOUND")

    def test_the_pair_becomes_a_plan_without_problems(self):
        shown = self.ok(self.client.get(f"{LIST}/V021-V022"))
        self.assertEqual(["1-1", "2-1", "2-2", "3-1", "3-2", "4-1", "4-2"], [t["level"] for t in shown["terms"]])
        brought = self.ok(self.client.post(f"{LIST}/V021-V022/imports", json={"studentId": self.roadmap["studentId"]}), 201)
        plan = brought["roadmap"]
        self.assertEqual((shown["courseCount"], [], ["컴퓨터프로그래밍"]), (len(plan["items"]), brought["left"], brought["moved"]))
        checks = self.ok(self.client.post(f"/api/roadmaps/{plan['roadmapId']}/checks", json={}))["checks"]
        self.assertEqual([], checks["issues"])
        self.assertEqual([], self.sql("SELECT * FROM shared_roadmap_uses"))
