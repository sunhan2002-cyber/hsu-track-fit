"""시연 첫 화면에서 고르는 가상 학생 세 명(data/academic/demo-students.json)."""
from collections import Counter
from unittest.mock import patch

from server import course_facts, program_catalog, school_records, seed
from server.config import CURRENT_TERM, FIRST_PLAN_TERM
from tests.server.support import STUDENT_1, ServerCase
from trackfit_courses.server_adapter import create_course_engine

ROWS = {row["profile"]["studentId"]: row for row in seed.demo_file()["students"]}
NEW, FIXING, LAST = ROWS
SESSION = "/api/demo/sessions/current"


class DemoCase(ServerCase):
    def me(self, client):
        return self.ok(client.get("/api/students/me"))

    def switch(self, client, student):
        return self.ok(client.put(SESSION, json={"studentId": student}))["student"]

    def main(self, client):
        return next(plan for plan in self.ok(client.get("/api/roadmaps")) if plan["isMain"])


class RecordTests(DemoCase):
    def test_each_student_opens_with_everything_in_the_file(self):
        for chosen, row in ROWS.items():
            with self.subTest(chosen):
                client = self.guest()
                student = self.ok(client.post("/api/demo/sessions", json={"studentId": chosen}), 201)["student"]
                self.assertEqual(({"title": row["title"], "story": row["story"], "id": chosen}, True, CURRENT_TERM),
                                 (student["demo"], student["isSynthetic"], student["term"]))
                history = self.ok(client.get("/api/history"))
                self.assertEqual((row["goal"], row["interests"], len(row["courses"]), len(row["awards"]) + len(row["activities"])),
                                 (history["goal"], history["interests"], len(history["courses"]), len(history["activities"])))
                self.assertEqual({"approved"}, {course["recognitionStatus"] for course in history["courses"]})
                school = self.ok(client.get("/api/school-records"))
                self.assertEqual((sum(line[3] for line in row["courses"]), sum(line[1] for line in row["awards"])),
                                 (school["grades"]["summary"]["earnedCredits"], school["points"]["recognizedPoints"]))
                plans = self.ok(client.get("/api/roadmaps"))
                self.assertEqual([(plan["name"], n == 0, plan["courses"], [a["title"] for a in plan["activities"]]) for n, plan in enumerate(row["plans"])],
                                 [(plan["name"], plan["isMain"], [[i["term"], i["courseId"]] for i in plan["items"]], [a["title"] for a in plan["activities"]]) for plan in plans])
                told = [c for term in {r["term"] for r in row["reflections"]} for c in self.ok(client.get("/api/reflections", params={"term": term}))["courses"] if c["reflection"]]
                self.assertEqual({(r["courseCode"], r["feeling"]) for r in row["reflections"]}, {(c["courseCode"], c["reflection"]["feeling"]) for c in told})
                portfolio = self.ok(client.get("/api/portfolio"))
                self.assertEqual([entry["text"] for entry in (row["portfolio"] or {"entries": []})["entries"]], [entry["text"] for entry in portfolio["entries"]])

    def test_the_courses_come_from_the_school_curriculum_and_fit_in_a_term(self):
        every = course_facts.curriculum()
        for chosen, row in ROWS.items():
            mine, loads = [row["profile"]["primaryTrackCode"], row["profile"]["secondaryTrackCode"]], Counter()
            with self.subTest(chosen):
                for term, code, title, credits, category, slot, grade in row["courses"]:
                    self.assertLessEqual(term, CURRENT_TERM)
                    self.assertIn(grade, school_records.GRADE_POINTS)
                    loads["이력", term] += credits
                    if code.startswith("SYN-GE-"):  # 교양은 학점 기준이 공개되어 있지만 과목코드는 지어낸 것이다.
                        self.assertIsNone(slot)
                        continue
                    self.assertEqual((title, credits), (every[code]["title"], every[code]["credits"]))
                    if slot:
                        self.assertEqual(category, every[code]["tracks"][mine[slot - 1]])
                for plan in row["plans"]:
                    for term, code in plan["courses"]:
                        self.assertGreaterEqual(term, FIRST_PLAN_TERM)
                        loads[plan["name"], term] += every[code]["credits"]
                self.assertLessEqual(max(loads.values()), 18)

    def test_the_second_year_plan_has_the_two_problems_its_story_tells(self):
        client = self.session(FIXING)
        plan = self.main(client)
        url, draft = f"/api/roadmaps/{plan['roadmapId']}/checks", [{key: item[key] for key in ("itemId", "courseId", "term")} for item in plan["items"]]
        found = self.ok(client.post(url, json={"items": draft}))["checks"]["issues"]
        missing, order = found
        self.assertIn("아직 없는 전공필수: 빅데이터기초", missing["message"])
        self.assertIn("데이터베이스는 공식 교육과정에 3학년 1학기 과목으로 올라 있는데 2027년 2학기에 담았습니다.", order["message"])
        add, move = missing["fixes"][0]["changes"][0], order["fixes"][0]["changes"][0]
        fixed = [{**item, "term": move["to"]} if item["itemId"] == move["itemId"] else item for item in draft] + [{"courseId": add["courseId"], "term": add["to"]}]
        self.assertEqual([], self.ok(client.post(url, json={"items": fixed}))["checks"]["issues"])
        last = self.session(LAST)
        for plan in self.ok(last.get("/api/roadmaps")):  # 3학년의 두 계획에는 문제가 없다.
            self.assertEqual([], self.ok(last.post(f"/api/roadmaps/{plan['roadmapId']}/checks", json={}))["checks"]["issues"])


class OwnCopyTests(DemoCase):
    def test_every_visitor_changes_only_their_own_student(self):
        listed = self.ok(self.guest().get("/api/demo/students"))
        self.assertEqual(list(ROWS), [s["studentId"] for s in listed if "demo" in s])
        mine, other = self.session(FIXING), self.session(FIXING)
        a, b = self.me(mine), self.me(other)
        self.assertNotEqual(a["studentId"], b["studentId"])
        academics = {key: a[key] for key in ("admissionType", "exceptionStatus", "graduationMonth", "courseTracks")}
        self.ok(mine.patch("/api/students/me", json={"studentId": a["studentId"], "cohortYear": 2023, **academics}))
        self.assertTrue(self.ok(mine.get("/api/tracks"))["canChange"])
        changed = self.ok(mine.put("/api/students/me/tracks", json={"studentId": a["studentId"], "primaryTrackCode": "V022", "secondaryTrackCode": "V024"}))
        self.assertEqual((2023, ["V022", "V024"]), (changed["cohortYear"], changed["trackIds"]))
        plan = self.main(mine)
        self.ok(mine.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": plan["version"], "items": []}))
        self.assertEqual((b, len(ROWS[FIXING]["plans"][0]["courses"])), (self.me(other), len(self.main(other)["items"])))
        self.assertEqual(listed, self.ok(self.guest().get("/api/demo/students")))  # 만든 학생은 고르는 목록에 나오지 않는다.
        self.assertEqual(ROWS[FIXING]["profile"]["cohortYear"], self.me(self.session(FIXING))["cohortYear"])

    def test_coming_back_to_a_student_keeps_what_was_changed(self):
        client = self.session(FIXING)
        first = self.me(client)
        plan = self.main(client)
        self.ok(client.patch(f"/api/roadmaps/{plan['roadmapId']}", json={"expectedVersion": plan["version"], "items": []}))
        self.assertEqual(LAST, self.switch(client, LAST)["demo"]["id"])
        self.assertEqual(len(ROWS[LAST]["plans"]), len(self.ok(client.get("/api/roadmaps"))))
        self.assertEqual(STUDENT_1, self.switch(client, STUDENT_1)["studentId"])
        for again in (FIXING, first["studentId"]):  # 목록에서 고르거나, 지금 학생의 번호로 다시 불러도 같은 학생이다.
            self.assertEqual(first, self.switch(client, again))
            self.assertEqual((plan["roadmapId"], []), (self.main(client)["roadmapId"], self.main(client)["items"]))
        self.assertEqual(1, len(self.ok(client.get("/api/roadmaps"))))

    def test_a_student_made_for_another_visitor_cannot_be_opened(self):
        theirs, client = self.me(self.session(FIXING))["studentId"], self.session(LAST)
        before = self.dump("auth_limits")
        self.fails(client.put(SESSION, json={"studentId": theirs}), 400, "UNKNOWN_STUDENT")
        self.fails(self.guest().post("/api/demo/sessions", json={"studentId": theirs}), 400, "UNKNOWN_STUDENT")
        self.assertTrue(before == self.dump("auth_limits"))

    def test_one_address_cannot_start_demos_without_end(self):
        with patch("server.app.DEMO_STARTS", 2):
            self.session(FIXING), self.session(NEW)
            self.fails(self.guest().post("/api/demo/sessions", json={"studentId": NEW}), 429, "AUTH_RATE_LIMIT")
            other = self.guest().post("/api/demo/sessions", json={"studentId": NEW}, headers={"cf-connecting-ip": "203.0.113.7"})
        self.ok(other, 201)


class RecommendationTests(DemoCase):
    def boot(self):
        self.engine = create_course_engine(self.settings.db_path)
        super().boot()

    def test_programs_of_my_college_come_first_and_those_for_foreign_students_last(self):
        def program(n, title, organizer):
            return {"id": f"HSU-ECO-{n}", "title": title, "organizer": organizer, "eligibility": "unknown", "tags": [], "application": None, "points": 10,
                    "source": {"kind": "official", "label": "공고", "url": f"{program_catalog.HOST}/ko/program/all/view/{n}", "checkedOn": "2027-01-02"}}
        listed = [program(1, "외국인 유학생 상담", "글로벌인재대학"), program(2, "개인 상담", "행정부서"), program(3, "해커톤", "IT공과대학 컴퓨터공학부"), program(4, "데이터 공모전", "행정부서")]
        client = self.session(FIXING)  # 관심 분야에 데이터가 있고 글쓰기 상담에 참여했다.
        with patch("server.program_catalog.listing", return_value=listed):
            found = self.ok(client.get("/api/recommendations"))["programs"]
            answer = self.ok(client.post("/api/advice", json={"studentId": self.me(client)["studentId"], "text": "비교과 추천해줘", "focus": "program", "goals": [], "useAi": False}))
        expected = [("데이터 공모전", "목표·관심 키워드: 데이터"), ("해커톤", "내 단과대학(IT공과대학)에서 여는 프로그램"),
                    ("개인 상담", "참여 활동과 관련된 프로그램 주제 탐색"), ("외국인 유학생 상담", "유학생을 위한 프로그램")]
        self.assertEqual(expected, [(p["title"], p["matchReason"]) for p in found])
        self.assertEqual([title for title, _ in expected], [pick["program"]["title"] for pick in answer["picks"]])
        asked = {"goal": None, "interests": ["유학생 교류"], "activities": []}
        self.assertEqual([0, 0, 0, 100], sorted(p["relevanceScore"] for p in program_catalog.recommend(asked, programs=listed)))
