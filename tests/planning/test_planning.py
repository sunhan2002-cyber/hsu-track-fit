"""Behavior and boundary tests for SH01..07; these are not HTTP/UI tests."""
from copy import deepcopy
from datetime import datetime
import json
from pathlib import Path
import unittest

from domain.planning import (PlanningError, build_seed, apply_seed, validate_dataset,
                            list_applicable_catalog, applicable_records, calculate_credits, check_plan,
                            calculate_progress, rank_actions, evaluate_roadmap)

ROOT = Path(__file__).resolve().parents[2]
NOW = "2026-12-15T09:00:00+09:00"


class PlanningTests(unittest.TestCase):
    def setUp(self):
        self.fixture = json.loads((ROOT / "fixtures/week-01/seed.json").read_text(encoding="utf-8"))
        self.academic = json.loads((ROOT / "data/academic/demo-v1.json").read_text(encoding="utf-8"))
        self.data = build_seed(self.fixture, self.academic)
        self.profile = self.data["students"][0]
        self.plan = self.data["roadmaps"][0]

    def catalog(self, on="2026-12-15"):
        return list_applicable_catalog(self.profile, self.data, on=on)

    def credits(self):
        return calculate_credits(self.profile, self.plan, self.data["courses"])

    def checks(self, **kwargs):
        return check_plan(self.profile, self.plan, self.data, on="2026-12-15", **kwargs)

    def codes(self, **kwargs):
        return {i["code"] for i in self.checks(**kwargs)["issues"]}

    def event(self, **kwargs):
        return {"actionId": "A1", "kind": "deadline", "reason": "신청 확인",
                "sourceStatus": "synthetic", "sourceUrl": None,
                "dueAt": "2026-12-15T09:00:00+09:00", **kwargs}

    def test_nullable_goal_and_unknown_profile(self):
        self.profile.update(goal=None, cohortYear=None, collegeId=None, trackIds=None)
        validate_dataset(self.data)
        self.assertTrue(any(r["applicabilityStatus"] == "needs_review" for r in self.catalog()["rules"]))

    def test_catalog_is_a_copy_and_records_are_the_same_choice_without_one(self):
        """서버는 검사를 마친 자료를 여러 학생이 함께 써서, 검사와 복사가 없는 applicable_records를 부른다."""
        before, listed, shared = deepcopy(self.data), self.catalog(), applicable_records(self.profile, self.data, on="2026-12-15")
        self.assertEqual(listed, shared)
        self.assertIs(self.data["rules"][0]["parameters"], shared["rules"][0]["parameters"])
        for rule in listed["rules"]:
            rule["parameters"].clear()
        self.assertEqual(before, self.data)
        for choose in (list_applicable_catalog, applicable_records):
            with self.assertRaises(PlanningError):
                choose({**self.profile, "cohortYear": "2024"}, self.data, on="2026-12-15")

    def test_duplicate_student_rejected(self):
        self.data["students"].append(deepcopy(self.profile))
        with self.assertRaisesRegex(PlanningError, "duplicate studentId"):
            validate_dataset(self.data)

    def test_duplicate_course_rejected(self):
        self.data["courses"].append(deepcopy(self.data["courses"][0]))
        with self.assertRaises(PlanningError):
            self.catalog()

    def test_invalid_credits_rejected(self):
        for value in (-1, True, float("nan"), float("inf"), "3", None):
            with self.subTest(value=value), self.assertRaises(PlanningError):
                data = deepcopy(self.data)
                data["courses"][0]["credits"] = value
                validate_dataset(data)

    def test_missing_course_reference_rejected(self):
        self.plan["items"][0]["courseId"] = "absent"
        with self.assertRaises(PlanningError) as ctx:
            validate_dataset(self.data)
        self.assertEqual(ctx.exception.code, "UNKNOWN_COURSE")

    def test_invalid_term_and_version(self):
        for field, value in (("term", "2027-3"), ("status", "oops")):
            plan = deepcopy(self.plan)
            plan["items"][0][field] = value
            with self.assertRaises(PlanningError):
                calculate_credits(self.profile, plan, self.data["courses"])
        self.plan["version"] = True
        with self.assertRaises(PlanningError):
            self.credits()

    def test_profile_mismatch_rejected(self):
        profile = deepcopy(self.profile)
        profile["studentId"] = "other"
        with self.assertRaises(PlanningError) as ctx:
            calculate_credits(profile, self.plan, self.data["courses"])
        self.assertEqual(ctx.exception.code, "PROFILE_MISMATCH")

    def test_other_cohort_not_applied(self):
        self.profile["cohortYear"] = 2025
        self.assertNotIn("SYN-RULE-REQUIRED-01", {r["ruleId"] for r in self.catalog()["rules"]})

    def test_college_mismatch_not_applied(self):
        self.profile["collegeId"] = "SYN-COLLEGE-02"
        rules = self.catalog()["rules"]
        self.assertEqual([r["parameters"]["targetPoints"] for r in rules if r["kind"] == "points_target"], [400])

    def test_track_unknown_match_and_mismatch(self):
        rule = self.data["rules"][0]
        rule["applicability"] = {"trackIds": ["T1"]}
        self.assertEqual(self.catalog()["rules"][0]["applicabilityStatus"], "needs_review")
        self.profile["trackIds"] = ["T1"]
        self.assertEqual(self.catalog()["rules"][0]["applicabilityStatus"], "applies")
        self.profile["trackIds"] = ["T2"]
        self.assertNotIn(rule["ruleId"], {r["ruleId"] for r in self.catalog()["rules"]})

    def test_effective_dates_inclusive(self):
        self.data["rules"][0].update(effectiveFrom="2026-12-15", effectiveTo="2026-12-16")
        rid = "SYN-RULE-REQUIRED-01"
        for d, expected in (("2026-12-14", False), ("2026-12-15", True), ("2026-12-16", True), ("2026-12-17", False)):
            self.assertEqual(rid in {r["ruleId"] for r in self.catalog(d)["rules"]}, expected)

    def test_scope_typo_and_reversed_range_rejected(self):
        for scope in ({"cohortFrom": 2027, "cohortTo": 2026}, {"trakIds": ["T1"]}, {"trackIds": []}):
            self.data["rules"][0]["applicability"] = scope
            with self.assertRaises(PlanningError):
                self.catalog()

    def test_same_title_distinct_ids(self):
        courses = self.catalog()["courses"]
        same = [c for c in courses if c["title"] == courses[0]["title"]]
        self.assertEqual(len(same), 2)
        self.assertEqual(len({c["courseId"] for c in same}), 2)

    def test_baseline_six_planned_zero_earned(self):
        result = self.credits()
        self.assertEqual((result["plannedCredits"], result["earnedCredits"]), (6, 0))
        self.assertEqual(result["plannedCreditsByTerm"], {"2027-1": 6})

    def test_cancelled_and_failed_excluded(self):
        for state in ("cancelled", "failed"):
            self.plan["items"][0]["status"] = state
            self.assertEqual(self.credits()["plannedCredits"], 3)

    def test_duplicate_same_term_not_double_counted(self):
        item = {**self.plan["items"][0], "itemId": "duplicate"}
        self.plan["items"].append(item)
        self.assertEqual(self.credits()["plannedCredits"], 6)
        self.assertIn("DUPLICATE_COURSE", self.codes())

    def test_retake_workload_each_term_earned_once(self):
        item = self.plan["items"][0]
        self.plan["items"].append({**item, "itemId": "retake", "term": "2027-2"})
        self.assertEqual(self.credits()["plannedCredits"], 9)
        for i in (item, self.plan["items"][-1]):
            i.update(status="completed", recognitionStatus="approved")
        self.assertEqual(self.credits()["earnedCredits"], 3)
        self.assertEqual(self.credits()["plannedCredits"], 3)

    def test_unapproved_completion_not_earned(self):
        self.plan["items"][0]["status"] = "completed"
        self.assertEqual(self.credits()["earnedCredits"], 0)
        self.assertIn("RECOGNITION_NEEDS_REVIEW", self.codes())

    def test_unknown_course_recognition_not_earned(self):
        self.plan["items"][0].update(status="completed", recognitionStatus="approved")
        self.data["courses"][0]["sourceStatus"] = "needs_review"
        self.assertEqual(self.credits()["earnedCredits"], 0)
        self.assertIn("REQUIRED_COURSE_MISSING", self.codes())

    def test_required_delete_restore(self):
        self.assertNotIn("REQUIRED_COURSE_MISSING", self.codes())
        item = self.plan["items"].pop(0)
        missing = self.checks()["issues"][0]
        self.assertEqual(missing["code"], "REQUIRED_COURSE_MISSING")
        self.assertEqual(missing["ruleId"], "SYN-RULE-REQUIRED-01")
        self.assertEqual(missing["itemIds"], [])
        self.plan["items"].insert(0, item)
        self.assertNotIn("REQUIRED_COURSE_MISSING", self.codes())

    def test_offering_mismatch_item_identity(self):
        self.plan["items"][1]["term"] = "2027-2"
        issue = next(i for i in self.checks()["issues"] if i["code"] == "OFFERING_MISMATCH")
        self.assertEqual(issue["itemIds"], ["SYN-ITEM-1-2"])
        self.assertEqual(issue["sourceStatus"], "synthetic")

    def test_user_load_exact_limit_and_exceeded(self):
        self.assertNotIn("USER_LOAD_EXCEEDED", self.codes(max_credits=6))
        self.assertIn("USER_LOAD_EXCEEDED", self.codes(max_credits=5))
        with self.assertRaises(PlanningError):
            self.checks(max_credits=-1)

    def test_unknown_rule_not_passed(self):
        self.data["rules"][0]["sourceStatus"] = "needs_review"
        self.assertEqual(self.checks()["assessmentStatus"], "needs_review")
        self.data["rules"][0].update(sourceStatus="synthetic", kind="unimplemented_requirement")
        self.assertIn("RULE_NEEDS_REVIEW", self.codes())
        self.assertEqual(self.checks()["graduationDecision"], "not_evaluated")

    def test_points_approved_only_and_round_up(self):
        result = calculate_progress(target_points=800, remaining_terms=3, point_records=[
            {"recordId": "P1", "points": 200, "status": "approved"},
            {"recordId": "P2", "points": 700, "status": "planned"}])
        self.assertEqual(result["averagePerTerm"], 200)
        # 예정 포인트는 따로 더하고, 그것만으로 목표를 채웠다고 하지 않는다.
        self.assertEqual((200, 600, 700, 0, "in_progress"), tuple(result[k] for k in ("approvedPoints", "remainingPoints", "plannedPoints", "projectedRemainingPoints", "status")))
        result = calculate_progress(target_points=10, remaining_terms=3, point_records=[])
        self.assertEqual(result["averagePerTerm"], 4)

    def test_points_zero_terms_and_overfilled(self):
        result = calculate_progress(target_points=100, remaining_terms=0, point_records=[])
        self.assertEqual(result["status"], "no_remaining_terms")
        self.assertIsNone(result["averagePerTerm"])
        result = calculate_progress(target_points=100, remaining_terms=0, point_records=[{"recordId": "P", "points": 120, "status": "approved"}])
        self.assertEqual((result["remainingPoints"], result["projectedRemainingPoints"], result["averagePerTerm"]), (0, 0, 0))

    def test_points_unknown_and_invalid(self):
        unknown = calculate_progress(target_points=None, remaining_terms=None, point_records=[{"recordId": "P", "points": 30, "status": "planned"}])
        self.assertEqual(("needs_review", 30, None), tuple(unknown[k] for k in ("status", "plannedPoints", "projectedRemainingPoints")))
        for target, terms in ((-1, 3), (100, -1), (100, True), (100, 1.5)):
            with self.assertRaises(PlanningError):
                calculate_progress(target_points=target, remaining_terms=terms, point_records=[])
        with self.assertRaises(PlanningError):
            calculate_progress(target_points=1, remaining_terms=1, point_records=[{"recordId": "P", "points": -1, "status": "approved"}])

    def test_points_duplicate_record_rejected(self):
        p = {"recordId": "P", "points": 10, "status": "approved"}
        with self.assertRaises(PlanningError):
            calculate_progress(target_points=100, remaining_terms=2, point_records=[p, p])

    def test_deadline_exact_instant_included_then_expired(self):
        result = rank_actions(now=NOW, actions=[self.event()])
        self.assertEqual(result["topAction"]["actionId"], "A1")
        result = rank_actions(now="2026-12-15T09:00:00.000001+09:00", actions=[self.event()])
        self.assertIsNone(result["topAction"])
        self.assertEqual(result["excludedActionIds"], ["A1"])

    def test_utc_kst_equivalence(self):
        a = rank_actions(now=NOW, actions=[self.event()])
        b = rank_actions(now="2026-12-15T00:00:00Z", actions=[self.event()])
        self.assertEqual(a, b)

    def test_naive_datetime_rejected(self):
        for value in ("2026-12-15T09:00:00", datetime(2026, 12, 15), None):
            with self.assertRaises(PlanningError):
                rank_actions(now=value, actions=[])

    def test_empty_actions(self):
        result = rank_actions(now=NOW, actions=[])
        self.assertIsNone(result["topAction"])
        self.assertEqual(result["laterActions"], [])

    def test_week_priority_later_learning_and_completed(self):
        actions = [self.event(), self.event(actionId="late", dueAt="2026-12-23T00:00:00+09:00"),
                   self.event(actionId="learn", kind="learning", dueAt=None),
                   self.event(actionId="done", status="completed")]
        result = rank_actions(now=NOW, actions=actions)
        self.assertEqual(result["topAction"]["actionId"], "A1")
        self.assertEqual(result["nextActions"][0]["actionId"], "learn")
        self.assertEqual(result["laterActions"][0]["actionId"], "late")
        self.assertIn("done", result["excludedActionIds"])

    def test_future_open_and_unverified_not_recommended(self):
        actions = [self.event(availableFrom="2026-12-15T09:00:00+09:00"),
                   self.event(actionId="unknown", sourceStatus="needs_review")]
        result = rank_actions(now="2026-12-15T08:00:00+09:00", actions=actions)
        self.assertIsNone(result["topAction"])
        self.assertEqual(len(result["laterActions"]), 2)

    def test_learning_without_deadline_is_action(self):
        result = rank_actions(now=NOW, actions=[self.event(kind="learning", dueAt=None)])
        self.assertEqual(result["topAction"]["priority"], "learning")
        self.assertIsNone(result["topAction"]["dueAt"])

    def test_overdue_learning_remains_actionable(self):
        result = rank_actions(now="2026-12-16T09:00:00+09:00", actions=[self.event(kind="learning")])
        self.assertEqual(result["topAction"]["actionId"], "A1")
        self.assertEqual(result["excludedActionIds"], [])

    def test_invalid_action_rejected(self):
        for edit in ({"reason": ""}, {"dueAt": "oops"}, {"availableFrom": "2026-12-16T00:00:00+09:00"}):
            with self.assertRaises(PlanningError):
                rank_actions(now=NOW, actions=[self.event(**edit)])

    def test_seed_idempotent_contract_using_explicit_test_double(self):
        rows = {}
        def upsert(table, key, row):
            rows[(table, row[key])] = row
        first = apply_seed(self.data, upsert)
        count = len(rows)
        second = apply_seed(self.data, upsert)
        self.assertEqual(first, second)
        self.assertEqual(len(rows), count)
        self.assertNotIn("documents", first)
        self.assertNotIn("quests", first)
        self.assertEqual(rows[("courses", "SYN-COURSE-01")]["sourceStatus"], "synthetic")

    def test_seed_failure_propagates(self):
        def fail(*args):
            raise RuntimeError("DB unavailable (test double)")
        with self.assertRaises(RuntimeError):
            apply_seed(self.data, fail)

    def test_seed_not_mutating_and_no_answer_leak(self):
        original = deepcopy(self.fixture)
        bundle = build_seed(self.fixture, self.academic)
        self.assertEqual(self.fixture, original)
        self.assertNotIn("correctOptionId", json.dumps(bundle))
        bundle["courses"][0]["title"] = "changed"
        self.assertNotEqual(self.fixture["courses"][0]["title"], "changed")

    def test_seed_unmarked_fixture_rejected(self):
        self.fixture["isSynthetic"] = False
        with self.assertRaises(PlanningError):
            build_seed(self.fixture, self.academic)

    def test_composition_delete_restore_and_today_refresh(self):
        def evaluate():
            return evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, remaining_terms=3)
        baseline = evaluate()
        item = self.plan["items"].pop(0)
        self.plan["version"] += 1
        removed = evaluate()
        self.assertEqual(removed["version"], 2)
        self.assertEqual(removed["checks"]["credits"]["plannedCredits"], 3)
        self.assertTrue(any(a["kind"] == "plan_check" for a in removed["today"]["nextActions"]))
        self.plan["items"].append(item)
        self.plan["version"] += 1
        restored = evaluate()
        self.assertEqual(restored["checks"]["issues"], baseline["checks"]["issues"])
        self.assertFalse(any(a["kind"] == "plan_check" for a in restored["today"]["nextActions"]))

    def test_multiple_point_targets_require_review(self):
        self.data["rules"].append({**deepcopy(self.data["rules"][2]), "ruleId": "conflicting"})
        result = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, remaining_terms=3)
        self.assertEqual(result["progress"]["status"], "needs_review")

    def test_unconfirmed_target_blocks_met_status_and_keeps_approved_points(self):
        rule = {**deepcopy(self.data["rules"][2]), "ruleId": "unconfirmed", "sourceStatus": "needs_review"}
        rule["parameters"]["targetPoints"] = 1000
        self.data["rules"].append(rule)
        result = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, remaining_terms=3,
                                 point_records=[{"recordId": "P", "points": 800, "status": "approved"}])
        progress = result["progress"]
        self.assertEqual(progress["status"], "needs_review")
        self.assertEqual(progress["approvedPoints"], 800)
        for field in ("targetPoints", "remainingPoints", "averagePerTerm"):
            self.assertIsNone(progress[field])

    def test_mismatched_unconfirmed_target_does_not_block_known_target(self):
        rule = {**deepcopy(self.data["rules"][2]), "ruleId": "other-cohort", "sourceStatus": "needs_review"}
        rule["applicability"] = {"cohortTo": 2025}
        self.data["rules"].append(rule)
        progress = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, remaining_terms=3)["progress"]
        self.assertEqual(progress["targetPoints"], 800)
        self.assertEqual(progress["status"], "in_progress")

    def test_unknown_applicability_target_is_not_silently_discarded(self):
        rule = {**deepcopy(self.data["rules"][2]), "ruleId": "unknown-track"}
        rule["applicability"] = {"trackIds": ["undecided-track"]}
        self.data["rules"].append(rule)
        progress = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, remaining_terms=3)["progress"]
        self.assertEqual(progress["status"], "needs_review")
        self.assertIsNone(progress["targetPoints"])

    def test_school_target_replaces_the_loaded_rule(self):
        points = [{"recordId": "P", "points": 200, "status": "approved"}]
        progress = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, remaining_terms=2,
                                    point_records=points, target_points=600)["progress"]
        self.assertEqual((600, 200, 400, 200), tuple(progress[k] for k in ("targetPoints", "approvedPoints", "remainingPoints", "averagePerTerm")))

    def test_requirement_issues_lead_the_checks_and_the_week(self):
        issue = {"code": "REQUIRED_COURSE_MISSING", "ruleId": "R-REQUIRED", "sourceStatus": "verified", "itemIds": [], "severity": "warning",
                 "status": "action_required", "message": "합성 트랙 전공필수 9학점이 남았습니다.", "sourceUrl": "https://example.org/rule"}
        before = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW)
        result = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, requirement_issues=[issue])
        self.assertEqual([issue, *before["checks"]["issues"]], result["checks"]["issues"])
        self.assertEqual(before["checks"]["assessmentStatus"], result["checks"]["assessmentStatus"])
        shown = [result["today"]["topAction"], *result["today"]["nextActions"]]
        self.assertIn((issue["message"], issue["sourceUrl"]), [(a["reason"], a["sourceUrl"]) for a in shown if a])
        unclear = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, requirement_issues=[{**issue, "status": "needs_review"}])
        self.assertEqual("needs_review", unclear["checks"]["assessmentStatus"])

    def test_calendar_unknown_course_rejected(self):
        self.data["calendar"][0]["courseId"] = "missing"
        with self.assertRaises(PlanningError) as ctx:
            validate_dataset(self.data)
        self.assertEqual(ctx.exception.code, "UNKNOWN_COURSE")

    def test_calendar_optional_and_valid_course_reference(self):
        for value in (None, "SYN-COURSE-01"):
            self.data["calendar"][0]["courseId"] = value
            validate_dataset(self.data)

    def test_calendar_malformed_course_reference_rejected(self):
        for value in ([], {}, False, "", 1):
            with self.subTest(value=value), self.assertRaises(PlanningError) as ctx:
                self.data["calendar"][0]["courseId"] = value
                validate_dataset(self.data)
            self.assertEqual(ctx.exception.code, "INVALID_INPUT")

    def test_malformed_enums_return_typed_input_error(self):
        cases = [("courses", "sourceStatus"), ("item", "status"), ("item", "recognitionStatus"),
                 ("calendar", "kind"), ("calendar", "status")]
        for location, field in cases:
            for value in ([], {}, False, 1):
                with self.subTest(location=location, field=field, value=value):
                    data = deepcopy(self.data)
                    target = data["roadmaps"][0]["items"][0] if location == "item" else data[location][0]
                    target[field] = value
                    with self.assertRaises(PlanningError) as ctx:
                        validate_dataset(data)
                    self.assertEqual(ctx.exception.code, "INVALID_INPUT")

    def test_malformed_plan_and_rule_references_are_typed_errors(self):
        for location in ("item", "rule", "student"):
            for value in ([], {}, False):
                data = deepcopy(self.data)
                if location == "item":
                    data["roadmaps"][0]["items"][0]["courseId"] = value
                elif location == "rule":
                    data["rules"][0]["parameters"]["courseId"] = value
                else:
                    data["roadmaps"][0]["studentId"] = value
                with self.subTest(location=location, value=value), self.assertRaises(PlanningError) as ctx:
                    validate_dataset(data)
                self.assertEqual(ctx.exception.code, "INVALID_INPUT")

    def test_malformed_point_status_is_typed_error(self):
        for status in ([], {}, False):
            with self.subTest(status=status), self.assertRaises(PlanningError) as ctx:
                calculate_progress(target_points=800, remaining_terms=3,
                                   point_records=[{"recordId": "P", "points": 10, "status": status}])
            self.assertEqual(ctx.exception.code, "INVALID_INPUT")

    def test_each_optional_array_rejects_wrong_container_independently(self):
        for field in ("point_records", "learning_actions", "requirement_issues"):
            for value in ({}, {"unexpected": 1}, "", False, 0, ()):
                with self.subTest(field=field, value=value), self.assertRaises(PlanningError) as ctx:
                    evaluate_roadmap(self.profile, self.plan, self.data, now=NOW, **{field: value})
                self.assertEqual(ctx.exception.code, "INVALID_INPUT")

    def test_optional_array_none_and_empty_are_equivalent(self):
        empty = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW,
                                 point_records=[], learning_actions=[])
        omitted = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW)
        explicit_none = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW,
                                         point_records=None, learning_actions=None)
        self.assertEqual(empty, omitted)
        self.assertEqual(empty, explicit_none)

    def test_later_actions_ordered_by_instant_not_iso_string(self):
        actions = [self.event(actionId="EARLIER", dueAt="2026-12-24T01:00:00+14:00"),
                   self.event(actionId="LATER", dueAt="2026-12-23T23:00:00-12:00")]
        result = rank_actions(now=NOW, actions=actions)
        self.assertEqual([a["actionId"] for a in result["laterActions"]], ["EARLIER", "LATER"])
        self.assertIsNone(result["topAction"])

    def test_later_equal_instant_uses_id_and_null_deadline_last(self):
        actions = [self.event(actionId="B", dueAt="2026-12-23T00:00:00Z"),
                   self.event(actionId="A", dueAt="2026-12-23T09:00:00+09:00"),
                   self.event(actionId="NO-DUE", kind="learning", dueAt=None, sourceStatus="needs_review")]
        result = rank_actions(now=NOW, actions=actions)
        self.assertEqual([a["actionId"] for a in result["laterActions"]], ["A", "B", "NO-DUE"])
        self.assertEqual(result["laterActions"][-1]["status"], "needs_review")

    def test_composition_preserves_input_and_not_graduation_decision(self):
        original = deepcopy(self.data)
        result = evaluate_roadmap(self.profile, self.plan, self.data, now=NOW)
        self.assertEqual(self.data, original)
        self.assertEqual(result["checks"]["graduationDecision"], "not_evaluated")
        json.dumps(result, allow_nan=False)


if __name__ == "__main__":
    unittest.main()
