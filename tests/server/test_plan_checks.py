"""계획 문제와 수정안, 저장본 이력. 학생은 공개 시연용 가상 학생이고 과목은 학교가 공개한 교육과정의 것이다."""
import json

from server import course_facts, db, seed
from tests.server.fakes import fake_assistant
from tests.server.support import STUDENT_1, ServerCase
from tools.server.import_school_catalog import REFERENCE

STUDENT = REFERENCE["studentId"]  # 모바일소프트웨어트랙 + 빅데이터트랙, 2026학번 1학년, 2030년 2월 졸업 예정
BASICS = "V022006"  # 빅데이터기초, 빅데이터트랙 전공필수, 2학년 2학기
# 모바일 전공필수 18학점, 빅데이터 전공필수 15학점과 2학년 2학기의 전공선택 네 과목
PLAN = ["V022006@2027-2", "V021003@2027-2", "V020010@2027-2", "V020007@2027-2", "V020009@2027-2", "V020011@2027-2", "V021004@2028-1", "V022003@2028-1",
        "V021006@2028-2", "V022004@2028-2", "V021005@2029-1", "V021008@2029-1", "V022005@2029-1", "V022008@2029-1", "V021009@2029-2"]


def items(*plan):
    return [dict(zip(("courseId", "term"), text.split("@"))) for text in plan]


def without(*codes):
    return items(*(text for text in PLAN if text.split("@")[0] not in codes))


class PlanCheckCase(ServerCase):
    def setUp(self):
        super().setUp()
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            seed.make_upsert(conn)("students", "studentId", REFERENCE)
        self.client = self.session(STUDENT)
        self.roadmap = self.ok(self.client.post("/api/roadmaps", json={"items": items(*PLAN)}), 201)
        self.url = f"/api/roadmaps/{self.roadmap['roadmapId']}"

    def check(self, draft=None, **options):
        return self.ok(self.client.post(f"{self.url}/checks", json={**({} if draft is None else {"items": draft}), **options}))["checks"]

    def issue(self, code, draft=None, **options):
        found = [i for i in self.check(draft, **options)["issues"] if i["code"] == code]
        self.assertEqual(1, len(found), [i["message"] for i in found])
        return found[0]

    def apply(self, draft, fix):
        """화면이 하는 것처럼 수정안의 변경을 편집본에 옮긴다."""
        result = [dict(item) for item in draft]
        for change in fix["changes"]:
            if change["op"] == "add":
                result.append({"courseId": change["courseId"], "term": change["to"]})
                continue
            item = next(i for i in result if i.get("itemId") == change["itemId"])
            if change["op"] == "move":
                item["term"] = change["to"]
            else:
                result.remove(item)
        return result


def keyed(plan):
    return [{**item, "itemId": f"row-{n}"} for n, item in enumerate(plan)]


class FixTests(PlanCheckCase):
    def test_a_complete_plan_has_nothing_to_fix(self):
        checks = self.check()
        self.assertEqual([], checks["issues"])
        self.assertEqual((None, 18, 3), tuple(checks["limits"][k] for k in ("own", "school", "extra")))
        self.assertTrue(checks["limits"]["sourceUrl"].startswith("https://www.hansung.ac.kr/"))

    def test_dropping_a_required_course_is_found_and_both_fixes_solve_it(self):
        """기획서의 시연: 빅데이터기초를 빼면 근거와 수정안이 나오고, 적용하면 학점과 필수과목 상태가 바뀌며 경고가 사라진다."""
        draft = keyed([*without(BASICS), *items("V024003@2027-2")])  # 그 자리를 다른 과목으로 채웠다.
        before = self.dump()
        issue = self.issue("REQUIRED_COURSE_MISSING", draft)
        self.assertIn("빅데이터트랙 전공필수 15학점 가운데 3학점이 이수 내역과 계획에 없습니다. 아직 없는 전공필수: 빅데이터기초", issue["message"])
        self.assertTrue(issue["sourceUrl"].startswith("https://www.hansung.ac.kr/"))
        swap, later = issue["fixes"]
        self.assertEqual([("move", "2027-2", "2028-2"), ("add", None, "2027-2")], [(c["op"], c["from"], c["to"]) for c in swap["changes"]])
        self.assertIn("전공선택", swap["changes"][0]["note"])
        self.assertEqual({"term": "2027-2", "before": 18.0, "after": 18.0}, swap["terms"][0])
        self.assertEqual({"label": "빅데이터트랙 전공필수", "minimum": 15.0, "before": 12.0, "after": 15.0}, swap["requirement"])
        self.assertEqual([("add", BASICS, "2028-2")], [(c["op"], c["courseId"], c["to"]) for c in later["changes"]])
        for fix in (swap, later):
            self.assertEqual((True, [], []), (fix["solved"], fix["left"], fix["newIssues"]))
            self.assertEqual([], self.check(self.apply(draft, fix))["issues"])
        self.assertEqual(before, self.dump())  # 편집본의 점검은 아무것도 저장하지 않는다.

        saved = self.ok(self.client.patch(self.url, json={"expectedVersion": 1, "items": [
            {key: item[key] for key in ("courseId", "term")} for item in self.apply(draft, swap)], "reason": swap["title"]}))
        self.assertEqual([], self.check()["issues"])
        area = next(a for a in self.ok(self.client.get("/api/graduation"))["areas"] if a["areaId"] == "majorRequired2")
        self.assertEqual((2, 15.0), (saved["version"], area["projected"]))

    def test_an_empty_plan_gets_the_required_courses_in_curriculum_order(self):
        issues = self.check([])["issues"]
        self.assertEqual(["REQUIRED_COURSE_MISSING"] * 2, [i["code"] for i in issues])
        fix, = issues[1]["fixes"]
        self.assertEqual([("빅데이터기초", "2027-2"), ("데이터마이닝", "2028-1"), ("데이터베이스설계", "2028-2"), ("빅데이터프로그래밍", "2029-1"), ("빅데이터 캡스톤디자인", "2029-1")],
                         [(c["title"], c["to"]) for c in fix["changes"]])
        both = self.apply(self.apply([], issues[0]["fixes"][0]), fix)
        self.assertEqual([], self.check(both)["issues"])

    def test_the_school_limit_and_my_own_limit_are_told_apart(self):
        over = keyed([*items(*PLAN), *items("V024003@2027-2")])
        school = self.issue("SCHOOL_LOAD_EXCEEDED", over)
        self.assertEqual(("needs_review", ["A", "B"]), (school["status"], [f["id"] for f in school["fixes"]]))
        self.assertIn("21학점을 담았습니다. 학교의 학기당 신청 상한은 18학점이고, 직전 학기에 15학점 이상을 평점 4.0 이상으로", school["message"])
        saved = self.ok(self.client.patch(f"{self.url}/settings", json={"maxCredits": 15}))
        self.assertEqual((15, 1), (saved["maxCredits"], saved["version"]))  # 계획은 그대로라 저장본 번호도 그대로다.
        mine = self.issue("USER_LOAD_EXCEEDED")
        self.assertEqual(("action_required", "2027년 2학기에 18학점을 담아 내가 정한 15학점을 넘었습니다."), (mine["status"], mine["message"]))
        self.assertTrue(all(fix["solved"] and fix["terms"][0]["after"] == 15 for fix in mine["fixes"]))
        self.assertEqual([], self.check(maxCredits=None)["issues"])  # null이면 이번만 상한 없이 본다.
        issues = {i["code"]: i for i in self.check(over)["issues"]}
        self.assertEqual([], issues["SCHOOL_LOAD_EXCEEDED"]["fixes"])  # 같은 수정안은 한 번만 적는다.
        self.assertEqual(issues["USER_LOAD_EXCEEDED"]["key"], issues["SCHOOL_LOAD_EXCEEDED"]["fixedWith"])
        self.fails(self.client.patch(f"{self.url}/settings", json={"maxCredits": 0}), 400, "INVALID_INPUT")
        self.assertIsNone(self.ok(self.client.patch(f"{self.url}/settings", json={"maxCredits": None}))["maxCredits"])

    def test_a_course_in_the_wrong_term_moves_to_its_curriculum_term(self):
        draft = keyed([*without("V022003"), *items("V022003@2028-2")])
        issue = self.issue("OFFERING_MISMATCH", draft)
        self.assertIn("데이터마이닝은 공식 교육과정에 3학년 1학기 과목으로 올라 있는데 2028년 2학기에 담았습니다.", issue["message"])
        self.assertEqual(["2029년 1학기로 미루기", "2028년 1학기로 당기기"], [f["title"] for f in issue["fixes"]])
        self.assertTrue(all(f["solved"] for f in issue["fixes"]))

    def test_repeats_and_unknown_courses(self):
        issue = self.issue("DUPLICATE_COURSE", keyed([*items(*PLAN), *items("V021009@2029-2")]))
        self.assertEqual(["remove"], [c["op"] for c in issue["fixes"][0]["changes"]])
        self.assertTrue(issue["fixes"][0]["solved"])
        for wrong, code in ((items("NO-COURSE@2027-1"), "UNKNOWN_COURSE"), (items(f"{BASICS}@2027-S"), "INVALID_INPUT"),
                            ([{**item, "itemId": "same"} for item in items(*PLAN[:2])], "DUPLICATE_ID")):
            with self.subTest(code=code):
                self.fails(self.client.post(f"{self.url}/checks", json={"items": wrong}), 400, code)

    def test_the_week_plan_repeats_the_problem_without_making_fixes(self):
        self.ok(self.client.patch(self.url, json={"expectedVersion": 1, "items": without(BASICS)}))
        today = self.ok(self.client.get("/api/today"))["today"]
        # 이수 내역이 비어 있어 확정할 수 없는 문제라 '나중에 할 일'에 둔다.
        self.assertIn("빅데이터기초", today["laterActions"][0]["reason"])

    def test_demo_rules_offer_fixes_too(self):
        client = self.session(STUDENT_1)
        url = f"/api/roadmaps/{self.ok(client.get('/api/roadmaps'))[0]['roadmapId']}/checks"
        missing = next(i for i in self.ok(client.post(url, json={"items": []}))["checks"]["issues"] if i["code"] == "REQUIRED_COURSE_MISSING")
        fix = missing["fixes"][0]
        self.assertEqual(("add", True, None), (fix["changes"][0]["op"], fix["solved"], fix["requirement"]))


class ExplanationTests(PlanCheckCase):
    """수정안 설명. AI는 계산이 끝난 내용을 풀어 말할 뿐이고, 없던 숫자나 졸업 판정을 적으면 쓰지 않는다."""
    say = None

    def setUp(self):
        self.sent = []

        def call(name, payload):
            self.sent.append(payload)
            reply = fake_assistant(name, payload)
            if self.say:
                reply["text"] = json.dumps({"summary": self.say, "options": [{"id": o["id"], "text": "합성 설명입니다."} for o in payload["options"]]}, ensure_ascii=False)
            return reply
        self.assistant_call = call
        super().setUp()
        self.draft = keyed([*without(BASICS), *items("V024003@2027-2")])
        self.key = self.issue("REQUIRED_COURSE_MISSING", self.draft)["key"]

    def explain(self, **changes):
        return self.client.post(f"{self.url}/fixes/explanation", json={"key": self.key, "items": self.draft, **changes})

    def test_ai_explains_only_what_was_calculated(self):
        first = self.ok(self.explain())
        self.assertEqual(("ai", None, ["A", "B"]), (first["mode"], first["notice"], [o["id"] for o in first["options"]]))
        self.assertEqual({"problem", "options"}, set(self.sent[0]))  # 학생 정보와 이수 내역은 보내지 않는다.
        self.assertNotIn(STUDENT, str(self.sent[0]))
        self.assertNotIn("이수 내역", str(self.sent[0]))
        self.assertIn("2028년 2학기에 빅데이터기초 넣기", str(self.sent[0]["options"][1]))
        again = self.ok(self.explain())
        self.assertEqual(("cached", first["options"], 1), (again["mode"], again["options"], len(self.sent)))

    def test_invented_numbers_and_verdicts_are_replaced_by_the_calculated_text(self):
        for say in ("A안이면 42학점만 더 들으면 됩니다.", "A안을 고르면 졸업이 가능합니다."):
            with self.subTest(say=say):
                self.say = say
                result = self.ok(self.explain())
                self.assertEqual("rules", result["mode"])
                self.assertIn("대신 계산한 값으로만 비교했습니다.", result["notice"])
                self.assertEqual(["담아 둔 과목 1개를 다른 학기로 옮깁니다. 모자란 과목은 2027년 2학기까지 듣게 됩니다. 바뀌는 학기 가운데 2027년 2학기가 18학점으로 가장 많습니다.",
                                  "담아 둔 과목은 바꾸지 않습니다. 모자란 과목은 2028년 2학기까지 듣게 됩니다. 바뀌는 학기 가운데 2028년 2학기가 9학점으로 가장 많습니다."],
                                 [o["text"] for o in result["options"]])
            self.clock.advance(minutes=2)

    def test_a_problem_that_is_gone_has_nothing_to_explain(self):
        self.fails(self.explain(items=keyed(items(*PLAN))), 409, "PLAN_CHANGED")
        self.fails(self.explain(key="OFFERING_MISMATCH:nothing"), 409, "PLAN_CHANGED")
        self.assertEqual([], self.sent)


class CurriculumTests(PlanCheckCase):
    def test_first_term_courses_come_from_the_public_curriculum(self):
        courses = {c["courseId"]: c for c in self.ok(self.client.get("/api/catalog"))["courses"]}
        mining = courses["V022003"]
        self.assertEqual(("데이터마이닝", 3.0, ["3-1"], [], "verified"), tuple(mining[k] for k in ("title", "credits", "curriculumTerms", "offerings", "sourceStatus")))
        self.assertEqual({"V021": "major_elective", "V022": "major_required"}, {t: mining["tracks"][t] for t in ("V021", "V022")})
        self.assertEqual(len(courses), len(course_facts.curriculum()))

    def test_demo_students_do_not_see_real_courses(self):
        listed = self.ok(self.session(STUDENT_1).get("/api/catalog"))["courses"]
        self.assertTrue(listed and all(c["courseId"].startswith("SYN-") for c in listed))

    def test_a_course_required_in_one_of_my_tracks_counts_there_until_i_choose(self):
        result = self.ok(self.client.get("/api/graduation"))
        areas = {a["areaId"]: a["projected"] for a in result["areas"]}
        self.assertEqual((18.0, 15.0), (areas["majorRequired1"], areas["majorRequired2"]))


class VersionTests(PlanCheckCase):
    def save(self, version, plan, **more):
        return self.ok(self.client.patch(self.url, json={"expectedVersion": version, "items": plan, **more}))

    def versions(self):
        return self.ok(self.client.get(f"{self.url}/versions"))

    def test_every_save_keeps_the_plan_it_replaced(self):
        self.assertEqual([1], [v["version"] for v in self.versions()])
        self.clock.advance(minutes=5)
        self.save(1, without(BASICS), reason="빅데이터기초를 미루기로 함", activities=[{"kind": "program", "title": "합성 활동", "term": "2027-1"}])
        found = self.versions()
        self.assertEqual([(2, "빅데이터기초를 미루기로 함", 14, 1), (1, None, 15, 0)], [(v["version"], v["reason"], len(v["items"]), len(v["activities"])) for v in found])
        self.assertGreater(found[0]["savedAt"], found[1]["savedAt"])
        self.assertEqual(self.roadmap["items"], found[1]["items"])

        back = self.save(2, [{k: i[k] for k in ("courseId", "term", "kind", "status")} for i in found[1]["items"]], reason="저장본 1로 되돌리기")
        self.assertEqual((3, 15), (back["version"], len(back["items"])))
        self.assertEqual([3, 2, 1], [v["version"] for v in self.versions()])

    def test_only_the_latest_thirty_are_kept_and_others_cannot_read_them(self):
        for version in range(1, 33):
            self.save(version, [])
        self.assertEqual(list(range(33, 3, -1)), [v["version"] for v in self.versions()])
        other = self.session(STUDENT)
        self.fails(other.get(f"{self.url}/versions"), 404, "ROADMAP_NOT_FOUND")
        self.fails(other.patch(f"{self.url}/settings", json={"maxCredits": 12}), 404, "ROADMAP_NOT_FOUND")
        self.ok(self.client.delete(self.url, params={"expectedVersion": 33}), 204)
        self.assertEqual([], self.sql("SELECT * FROM roadmap_versions"))
