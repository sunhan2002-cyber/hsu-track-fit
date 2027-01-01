import unittest
import tempfile
from pathlib import Path
from trackfit_courses import ObjectiveIndex, recommend, explain


def course(code="A", **changes):
    return {"courseId": code, "courseCode": code, "title": "합성 과목",
            "category": "major_basic", "objectives": "발표와 토론을 연습한다.",
            "eligibility": "all", "prerequisitesStatus": "verified", "prerequisites": [],
            "offerings": [{"term": "2027-1", "status": "confirmed", "sourceStatus": "verified",
                           "sourceUrl": "https://example.org/synthetic", "checkedOn": "synthetic"}], **changes}


class CourseTests(unittest.TestCase):
    def test_index_survives_restart(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "index.json"
            first = ObjectiveIndex(path)
            result = first.index(course())
            second = ObjectiveIndex(path)
            self.assertEqual(result, second.index(course()))
            self.assertEqual(0, second.updates)
    def rank(self, courses, **kwargs):
        values = dict(student={"goal": None}, history={"courses": [], "activities": []},
                      graduation={"areas": []}, required=[], courses=courses)
        return recommend(**{**values, **kwargs})

    def test_objective_index_and_reindex(self):
        index = ObjectiveIndex()
        self.assertEqual("presentation", index.index(course())["evidence"][0]["tag"])
        index.index(course())
        self.assertEqual(1, index.updates)
        for text in ("발표와 무관한 스토리텔링", "", "발표하지 않는다"):
            self.assertEqual([], index.index(course(objectives=text))["evidence"])
        self.assertEqual("research", index.index(course(objectives="데이터 분석을 수행한다"))["evidence"][0]["tag"])

    def test_filters_and_stable_ties(self):
        self.assertEqual(["A", "B"], [c["courseId"] for c in self.rank([course("B"), course(), course()])])
        self.assertEqual([], self.rank([course()], history={"courses": [{"courseCode": "A", "status": "completed"}]}))
        self.assertEqual([], self.rank([course(prerequisites=["P"])]))
        self.assertEqual([], self.rank([course(eligibility="ineligible")]))
        self.assertEqual([], self.rank([]))

    def test_past_and_unknown_not_confirmed(self):
        old = course(offerings=[{"term": "2026-2", "status": "confirmed", "sourceStatus": "verified"}])
        self.assertEqual("past", self.rank([old])[0]["offering"])
        self.assertEqual("unverified", self.rank([course(eligibility="unknown")])[0]["offering"])

    def test_three_different_reasons(self):
        items = [course(), course("B", category="liberal_required"), course("C")]
        needed = self.rank(items, required=[{"courseId": "A", "reason": "전공 필수 부족", "ruleId": "r"}])
        self.assertEqual("전공 필수 부족", needed[0]["reason"])
        general = self.rank(items, graduation={"areas": [{"areaId": "liberal", "status": "missing", "reason": "교양 부족"}]})
        self.assertEqual("교양 부족", general[0]["reason"])
        skill = self.rank(items, student={"desiredSkills": ["presentation"]})
        self.assertIn("발표", skill[0]["reason"])

    def test_track_gaps_use_server_area_ids(self):
        items = [course("A", trackSlot=2), course("B", trackSlot=1), course("C")]
        rows = self.rank(items, graduation={"areas": [
            {"areaId": "major1", "status": "missing", "reason": "first-track-gap", "ruleId": "R1"}]})
        self.assertEqual("B", rows[0]["courseId"])
        self.assertEqual("R1", rows[0]["ruleId"])
        self.assertEqual("first-track-gap", rows[0]["reason"])
        self.assertTrue(all(r["ruleId"] is None for r in rows[1:]))

    def test_a_course_of_both_tracks_fills_whichever_is_short(self):
        gap = {"areaId": "major2", "status": "missing", "label": "제2트랙 전공 전체 학점", "minimum": 39.0, "remaining": 33.0,
               "reason": "졸업 점검의 이유", "ruleId": "R2"}
        rows = self.rank([course("A"), course("B", trackSlots=[1, 2])], graduation={"areas": [gap]})
        self.assertEqual(("B", "R2", "제2트랙 전공 전체 학점 39학점 가운데 33학점이 남았습니다."),
                         tuple(rows[0][k] for k in ("courseId", "ruleId", "reason")))
        rows = self.rank([course("B", trackSlots=[1, 2])], graduation={"areas": [gap]}, student={"desiredSkills": ["presentation"]})
        self.assertIn("33학점이 남았습니다. · 역량 연습: 발표", rows[0]["reason"])
        # 이미 계획한 과목으로 다 채우는 영역은 부족하다고 하지 않는다.
        rows = self.rank([course("B", trackSlots=[1, 2])], graduation={"areas": [{**gap, "projectedRemaining": 0}]})
        self.assertEqual((None, "선택한 트랙의 과목"), (rows[0]["ruleId"], rows[0]["reason"]))

    def test_own_track_courses_survive_the_top_30_cut(self):
        general = [course(f"GEN{i:04}", category="liberal_elective", objectives="") for i in range(40)]
        rows = self.rank([*general, course("V021003", trackSlot=1, objectives="")])
        self.assertEqual("V021003", rows[0]["courseId"])
        self.assertIn("선택한 트랙", rows[0]["reason"])
        self.assertEqual(30, len(rows))
        # 학생이 밝힌 역량과 맞는 과목은 여전히 트랙보다 먼저다.
        rows = self.rank([course("GEN1", category="liberal_elective"), course("V021003", trackSlot=1, objectives="")],
                         student={"desiredSkills": ["presentation"]})
        self.assertEqual("GEN1", rows[0]["courseId"])

    def test_saved_goal_changes_rank_without_model(self):
        items = [course("A", objectives="글쓰기를 연습한다"), course("B", objectives="발표와 토론을 연습한다")]
        self.assertEqual("A", self.rank(items)[0]["courseId"])
        result = self.rank(items, history={"goal": "서비스 기획자", "interests": [], "courses": [], "activities": []})
        self.assertEqual("B", result[0]["courseId"])
        self.assertIn("presentation", result[0]["tags"])
        self.assertEqual(30, len(self.rank([course(str(i)) for i in range(100)])))

    def test_reflection_notes_move_courses_only_inside_their_group(self):
        up, down = [{"weight": 2, "text": "주제"}], [{"weight": -1, "text": "힘들었던 시험"}]
        mine = {"trackSlot": 1, "objectives": ""}
        items = [course("A", **mine), course("B", **mine, notes=down), course("C", **mine, notes=up), course("D", objectives="", notes=up), course("E", **mine, notes=down)]
        rows = self.rank(items)
        # 내 트랙이 아닌 D는 소감에 맞아도 내 트랙 과목보다 앞서지 않는다.
        self.assertEqual(["C", "A", "B", "E", "D"], [r["courseId"] for r in rows])
        self.assertEqual([[{"effect": "up", "text": "주제"}], [], [{"effect": "down", "text": "힘들었던 시험"}]], [r["notes"] for r in rows[:3]])
        # 필수, 재수강, 부족한 영역의 순서는 소감으로 바뀌지 않는다.
        failed = {"courses": [{"courseCode": "B", "title": "합성 재수강", "status": "failed"}], "activities": []}
        rows = self.rank([course("A", **mine, notes=up), course("B", **mine, title="합성 재수강", notes=down), course("C", trackSlot=2, objectives="", notes=down),
                          course("E", **mine, title="합성 필수", notes=down)], history=failed, required=[{"courseId": "E", "reason": "필수"}],
                         graduation={"areas": [{"areaId": "major2", "status": "missing", "reason": "부족", "ruleId": "R2"}]})
        self.assertEqual(["E", "B", "C", "A"], [r["courseId"] for r in rows])

    def test_a_way_that_was_hard_outweighs_a_related_experience(self):
        history = {"courses": [], "activities": [{"title": "합성 발표 대회", "skill": None, "level": None}]}
        items = [course("A", trackSlot=1, objectives=""), course("B", trackSlot=1), course("C")]
        self.assertEqual(["B", "C", "A"], [r["courseId"] for r in self.rank(items, history=history)])
        hard = [{"weight": -1, "text": "힘들었던 발표"}]
        items = [items[0], course("B", trackSlot=1, notes=[*hard, *hard]), course("C", notes=hard)]
        self.assertEqual(["A", "B", "C"], [r["courseId"] for r in self.rank(items, history=history)])

    def test_the_whole_order_is_available_for_comparison(self):
        items = [course(f"{n:03}") for n in range(40)]
        self.assertEqual((30, 40), (len(self.rank(items)), len(self.rank(items, limit=None))))

    def test_ai_bounded_cached_and_failure(self):
        candidates = self.rank([course(str(i)) for i in range(8)])
        self.assertEqual(0, explain(candidates)["calls"])
        calls = []
        def provider(payload):
            calls.append(payload)
            return payload
        cache = {}
        self.assertEqual("validated", explain(candidates, model_call=provider, cache=cache)["status"])
        self.assertEqual("cached", explain(candidates, model_call=provider, cache=cache)["status"])
        self.assertEqual(1, len(calls))
        self.assertEqual(5, len(calls[0]))
        self.assertEqual({"id", "reason"}, set(calls[0][0]))
        self.assertEqual("fallback", explain(candidates, model_call=lambda _: [{"id": "invented"}])["status"])
        def timeout(_):
            raise TimeoutError()
        self.assertEqual(candidates, explain(candidates, model_call=timeout)["courses"])


if __name__ == "__main__":
    unittest.main()
