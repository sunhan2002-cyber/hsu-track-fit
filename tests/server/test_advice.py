"""추천 질문: 규칙 답, AI 한 번 호출과 저장된 답, 보내는 자료의 최소화, 실패 시 대체."""
import json
from unittest.mock import patch

from server import advice, course_facts, program_catalog, roadmaps, topics, tracks
from tests.server.fakes import fake_assistant
from tests.server.support import STUDENT_2, ServerCase
from tests.server.test_history import change

FACTS = {"SYN-BASIC-01": [20, 0, 0, 80, 0, 0], "SYN-MAJOR-11": [20, 40, 40, 0, 0, 0]}


def facts(course_id):
    values = FACTS.get(course_id)
    return {**dict(zip(course_facts._facts()["evaluationOrder"], values)), "varies": False, "term": "2026-2"} if values else None


class AdviceTests(ServerCase):
    def setUp(self):
        self.calls = []

        def counted(name, payload):
            self.calls.append((name, payload))
            return fake_assistant(name, payload)
        self.assistant_call = counted
        evaluation = patch("server.course_facts.evaluation", facts)
        evaluation.start()
        self.addCleanup(evaluation.stop)
        super().setUp()
        self.client = self.session(STUDENT_2)

    def ask(self, client=None, status=200, **body):
        return self.ok((client or self.client).post("/api/advice", json={"studentId": STUDENT_2, **body}), status)

    def test_rules_answer_costs_nothing_and_explains_itself(self):
        before = self.dump()
        result = self.ask(goals=["no_exam"], focus="major", useAi=False)
        self.assertEqual(("rules", None, []), (result["mode"], result["usage"], self.calls))
        self.assertEqual("SYN-BASIC-01", result["picks"][0]["course"]["courseId"])
        self.assertIn("시험 0%", result["picks"][0]["course"]["evaluation"])
        self.assertIn("학점 분포는 공개된 자료가 없어", result["evaluationNote"])
        self.assertEqual(before, self.dump())

    def test_unmet_condition_is_said_and_ranked_after_courses_that_meet_it(self):
        picks = [p for p in self.ask(text="시연 과목인데 시험 비중 낮은 과목", focus="major", useAi=False)["picks"] if p["type"] == "course"]
        order = [p["course"]["courseId"] for p in picks]
        self.assertEqual("SYN-BASIC-01", order[0])
        self.assertIn("시험 0%로 '시험 비중이 낮은 과목'에 가까운 편입니다", picks[0]["reason"])
        self.assertIn("다만 시험 80%라 '시험 비중이 낮은 과목'에는 맞지 않습니다", picks[order.index("SYN-MAJOR-11")]["reason"])

    def test_closest_courses_are_shown_when_none_meets_the_condition(self):
        with patch.dict(advice.FITS, no_exam=1.1):  # 실제 자료처럼 내 트랙 전공의 시험 비중이 모두 기준보다 높은 경우
            result = self.ask(goals=["no_exam"], focus="major", useAi=False)
            self.assertEqual([], self.ask(text="없는낱말", goals=["no_exam"], focus="major", useAi=False)["picks"])
        self.assertEqual(["SYN-BASIC-01", "SYN-MAJOR-11"], [p["course"]["courseId"] for p in result["picks"]])  # 평가 비율을 아는 과목만, 시험이 적은 순서
        self.assertIn("딱 맞는 과목은 없어서", result["summary"])
        self.assertIn("시험 80%로 '시험 비중이 낮은 과목' 기준에는 들지 않지만", result["picks"][1]["reason"])

    def test_ai_is_called_once_with_minimal_data(self):
        self.ok(self.client.patch("/api/history", json=change(goal="비밀목표", courses=[{
            "term": "2026-1", "courseCode": "SECRET-1", "title": "들은 과목 이름", "credits": 3, "category": None, "trackSlot": None, "status": "completed"}])))
        first = self.ask(text="시험 없는 전공 과목 추천해줘 010-1234-5678")
        self.assertEqual(("ai", 2, 9), (first["mode"], len(first["picks"]), first["remainingToday"]))  # 후보에 없는 id는 버린다
        self.assertTrue(first["picks"][0]["reason"].startswith("검증용 이유"))
        sent = json.dumps(self.calls[0][1], ensure_ascii=False)
        for secret in (STUDENT_2, "SECRET-1", "들은 과목 이름", "010-1234-5678"):
            self.assertNotIn(secret, sent)
        self.assertLess(len(sent.encode()), advice.MAX_ROWS_BYTES + 1500)
        again = self.ask(text="시험 없는 전공 과목 추천해줘 010-1234-5678")
        self.assertEqual(("cached", 1, first["picks"]), (again["mode"], len(self.calls), again["picks"]))

    def test_ai_limit_falls_back_to_rules(self):
        self.settings.policy["budget"]["requestsPerDayOwner"] = 0
        result = self.ask(text="발표를 연습하고 싶어요")
        self.assertEqual("rules", result["mode"])
        self.assertIn("AI 없이", result["notice"])

    def test_broken_ai_answer_is_not_shown(self):
        self.assistant_call = lambda name, payload: {**fake_assistant(name, payload), "text": '{"summary":"x","picks":[{"id":"C999","reason":"없는 후보"}]}'}
        self.shutdown()
        self.boot()
        result = self.ask(self.session(STUDENT_2), text="시연 전공 과목")
        self.assertEqual("rules", result["mode"])
        self.assertNotIn("없는 후보", str(result["picks"]))

    def test_input_is_required_and_scoped(self):
        self.fails(self.client.post("/api/advice", json={"studentId": STUDENT_2}), 400, "ADVICE_INPUT_REQUIRED")
        self.fails(self.client.post("/api/advice", json={"studentId": "SYN-OTHER", "text": "데이터"}), 409, "STUDENT_CHANGED")
        self.fails(self.guest().post("/api/advice", json={"studentId": STUDENT_2, "text": "데이터"}), 401, "SESSION_REQUIRED")

    def test_programs_only(self):
        result = self.ask(text="공모전 특강", focus="program", useAi=False)
        self.assertTrue(all(p["type"] == "program" for p in result["picks"]))

    def test_broad_question_uses_saved_history_instead_of_finding_nothing(self):
        self.ok(self.client.patch("/api/history", json=change(goal=None, interests=["AI"])))
        programs = self.ask(text="비교과 활동 추천", focus="program", useAi=False)
        self.assertEqual(advice.MAX_PICKS, len(programs["picks"]))
        self.assertIn("목표·관심 키워드", programs["picks"][0]["reason"])
        self.assertIn("내 이력의 목표·관심과 활동", programs["summary"])
        same = self.ask(goals=["no_exam"], focus="program", useAi=False)  # 평가 비율 조건은 비교과에 쓰지 않는다
        self.assertEqual(programs["picks"], same["picks"])
        self.assertIn("그 조건은 빼고", same["summary"])
        self.assertIsNone(same["evaluationNote"])
        courses = self.ask(text="다음 학기에 어떤 전공을 들으면 좋을까요?", useAi=False)
        self.assertTrue(courses["picks"] and all(p["type"] == "course" and p["course"]["kind"] == "major" for p in courses["picks"]))
        self.assertIn("필수 과목 여부", courses["summary"])
        self.assertEqual([], self.ask(text="없는낱말", useAi=False)["picks"])  # 낱말을 적었는데 맞는 것이 없으면 지어내지 않는다


class WordTests(ServerCase):
    def test_a_word_inside_another_word_brings_no_course_program_or_track(self):
        titles = {"SYN-BASIC-01": "합성 캡스톤디자인", "SYN-MAJOR-11": "합성 디자인론"}
        listed = [{**program_catalog.bundled()[0], "id": f"HSU-ECO-{n}", "title": title, "application": None, "tags": []} for n, title in enumerate(titles.values())]
        client, real = self.session(STUDENT_2), roadmaps.catalog

        def renamed(*args):
            found = real(*args)
            return {**found, "courses": [{**c, "title": titles.get(c["courseId"], c["title"])} for c in found["courses"]]}
        with patch("server.roadmaps.catalog", renamed), patch("server.program_catalog.listing", return_value=listed), patch(
                "server.catalog.objectives", return_value={"SYN-BASIC-01": "캡스톤디자인으로 작품을 만든다."}):
            picks = self.ok(client.post("/api/advice", json={"studentId": STUDENT_2, "text": "디자인", "useAi": False}))["picks"]
        self.assertEqual({"합성 디자인론"}, {p[p["type"]]["title"] for p in picks})
        self.assertEqual({"course", "program"}, {p["type"] for p in picks})
        mine = {"goal": "디자인", "interests": [], "courses": [], "activities": []}
        self.assertEqual([0, 100], [p["relevanceScore"] for p in program_catalog.recommend(mine, programs=listed)])
        mine = {**mine, "goal": None, "activities": [{"type": "contest", "title": "디자인 대회"}]}
        self.assertEqual([0, 5], [p["relevanceScore"] for p in program_catalog.recommend(mine, programs=listed)])
        found = [tracks._evidence({"name": "합성 트랙", "jobs": [], "skills": []}, [{"title": title}], {"디자인": 1}) for title in titles.values()]
        self.assertEqual([set(), {"디자인"}], [set(words) for words in found])

    def test_words_and_conditions(self):
        self.assertIn("프로그래밍", advice.words("코딩을 배우고 싶어요"))
        self.assertEqual(["데이터", "통계", "분석"], advice.words("데이터 관련 과목 추천해줘"))
        self.assertEqual(["light_work"], advice.said_goals("발표 없는 수업"))
        self.assertEqual(["presentation"], advice.said_goals("발표 실력을 키우고 싶어요"))
        self.assertEqual(["easy"], advice.said_goals("학점 따기 수월한 과목"))
        self.assertEqual([], advice.words("다음 학기에 어떤 과목을 들으면 좋을까요?"))
        # 비슷한 말은 무엇 때문에 찾는지 함께 알고, 같은 말은 적은 말과 같게 본다.
        self.assertEqual({"디자인": "디자인", "인공지능": "인공지능", "ux": "디자인", "ui": "디자인", "시각": "디자인", "ai": "ai", "머신러닝": "인공지능", "딥러닝": "인공지능",
                          "기계학습": "인공지능"}, topics.said("디자인과 인공지능"))
        areas = {"교양 추천해줘": "general", "전공 말고 교양": "general", "교양 과목은 빼고": "any", "교양이나 비교과": "any", "비교과 활동 추천": "program", "데이터": "any"}
        self.assertEqual(areas, {text: advice.said_area(text) for text in areas})
        self.assertIsNone(advice.evaluation_text(None))
