import json
from pathlib import Path

import pytest

from domain.planning.engine import PlanningError
from domain.planning.graduation import evaluate_graduation, evaluate_student_graduation, load_rules


@pytest.fixture
def example():
    path = Path(__file__).resolve().parents[2] / "fixtures" / "week-02" / "sunhan-graduation.json"
    return json.loads(path.read_text(encoding="utf-8"))


def evaluate(example, rules=None):
    return evaluate_graduation(
        example["profile"], rules if rules is not None else load_rules("demo"),
        **{key: value for key, value in example.items() if key != "profile"},
    )


def area(result, key):
    return next(row for row in result["areas"] if row["areaId"] == key)


def test_confirmed_and_projected_are_distinct(example):
    result = evaluate(example)
    major = area(result, "major1")
    assert (major["minimum"], major["confirmed"], major["remaining"]) == (15, 9, 6)
    assert (major["projected"], major["projectedRemaining"], major["remainingCourseCount"]) == (15, 0, None)
    assert (area(result, "major2")["confirmed"], area(result, "major2")["remaining"]) == (0, 6)
    assert area(result, "total")["confirmed"] == 12


def test_planning_a_required_course_changes_projection_only(example):
    planned = evaluate(example)
    example["plans"] = []
    empty = evaluate(example)
    requirement = empty["missingRequirements"][0]
    assert (requirement["courseCode"], requirement["ruleId"]) == ("SYN-BASIC-01", "SYN-BASIC-REGULAR")
    assert requirement["courseTitle"] == "시연 전공기초 입문"
    assert (area(planned, "basic1")["remaining"], area(planned, "basic1")["projectedRemaining"]) == (1, 0)
    assert area(empty, "basic1")["remaining"] == area(planned, "basic1")["remaining"]
    assert planned["missingRequirements"] == []


@pytest.mark.parametrize(("cohort", "threshold"), [(2023, 3), (2024, 6)])
def test_cohort_boundary(example, cohort, threshold):
    example["profile"]["cohortYear"] = cohort
    assert area(evaluate(example), "liberal")["minimum"] == threshold


@pytest.mark.parametrize(("month", "threshold"), [(202801, 0), (202802, 1)])
def test_graduation_date_boundary(example, month, threshold):
    example["profile"]["graduationMonth"] = month
    cert = area(evaluate(example), "cert")
    assert cert["minimum"] == threshold
    assert cert["confirmed"] == 0


def test_exception_selects_approved_substitute(example):
    example["profile"]["exceptionStatus"] = "approved_substitution"
    result = evaluate(example)
    assert result["missingRequirements"][0]["courseCode"] == "SYN-BASIC-ALT"
    example["profile"]["exceptionStatus"] = None
    result = evaluate(example)
    assert area(result, "basic1")["status"] == "needs_review"
    assert not result["missingRequirements"]


def test_unknown_track_and_duplicate_rule_do_not_confirm(example):
    example["profile"]["secondaryTrackCode"] = "UNVERIFIED"
    rules = load_rules("demo")
    rules["rules"].append({**rules["rules"][1], "ruleId": "SYN-CONFLICT", "minimum": 18})
    result = evaluate(example, rules)
    assert area(result, "major1")["status"] == "needs_review"
    assert area(result, "major2")["remaining"] is None


def test_failed_duplicate_and_unapproved_credits_do_not_count(example):
    sample = example["courses"][0]
    example["courses"] += [sample, {**sample, "status": "failed"},
                           {**sample, "courseCode": "SYN-TRANSFER", "recognitionStatus": "needs_review"}]
    example["plans"] += [{**sample, "courseCode": "SYN-UNTRUSTED-PLAN"}]
    result = evaluate(example)
    assert area(result, "major1")["confirmed"] == 9
    assert area(result, "major1")["projected"] == 15
    assert result["pendingRecognitionCourseCodes"] == ["SYN-TRANSFER"]


def test_conflicting_track_allocations_count_once_in_total_and_never_twice(example):
    example["courses"].append({**example["courses"][0], "trackSlot": 2})
    result = evaluate(example)
    assert area(result, "total")["confirmed"] == 12
    assert all(area(result, key)["status"] == "needs_review" for key in ("major1", "major2"))


def test_pending_points_and_partial_ledgers_are_not_a_verdict(example):
    assert area(evaluate(example), "points")["remaining"] == 100
    example["ledger_complete"] = []
    result = evaluate(example)
    assert area(result, "points")["confirmed"] == 100
    assert area(result, "points")["remaining"] is None
    assert result["status"] == "needs_review" and not result["missingRequirements"]


def test_planned_points_move_only_the_outlook(example):
    keys = ("confirmed", "remaining", "projected", "projectedRemaining", "status")
    for planned, expected in ((60, (100, 100, 160, 40, "missing")), (500, (100, 100, 600, 0, "missing"))):  # 계획만으로는 충족이 아니다.
        plan = {"recordId": "SYN-POINT-PLAN", "points": planned, "status": "planned"}
        row = area(evaluate({**example, "points": [*example["points"], plan]}), "points")
        assert tuple(row[key] for key in keys) == expected


def test_explicit_zero_requirement_does_not_need_an_evidence_ledger(example):
    example["ledger_complete"] = ["courses", "points"]
    example["profile"]["graduationMonth"] = 202801
    assert area(evaluate(example), "cert")["status"] == "met"


def test_official_common_rules_limit_scope_and_keep_special_requirements_open(example):
    example["profile"] = {
        "cohortYear": 2024, "programPath": "regular_dual",
        "admissionType": "freshman", "exceptionStatus": "standard",
    }
    rules = load_rules("regular-dual")
    result = evaluate(example, rules)
    assert area(result, "liberal")["minimum"] == 31
    assert area(result, "major2")["minimum"] == 39
    assert area(result, "certification")["status"] == "needs_review"
    example["profile"]["admissionType"] = "transfer"
    assert area(evaluate(example, rules), "total")["status"] == "needs_review"


@pytest.mark.parametrize(("cohort", "liberal", "required", "total"), [
    (2026, 31, 15, 130), (2024, 31, 15, 130), (2023, 28, 15, 130), (2019, 28, 15, 130), (2018, 22, 15, 130),
    (2017, 22, 15, 130), (2016, None, None, 130), (2015, None, None, None), (2027, None, None, None),
])
def test_official_credits_follow_the_cohort_tables(cohort, liberal, required, total):
    """학교 안내의 표가 학점을 적은 학번에만 숫자를 낸다. 16학번 이전은 전공 39+39만 있고 전공필수 구분이 없다."""
    result = student_check(official_profile(cohortYear=cohort))
    assert area(result, "liberal")["minimum"] == liberal
    assert area(result, "majorRequired1")["minimum"] == area(result, "majorRequired2")["minimum"] == required
    assert area(result, "total")["minimum"] == total
    assert area(result, "major1")["minimum"] == (39 if total else None)
    assert area(result, "points")["minimum"] == (800 if total else None)


def taken(code, category, slot, credits=3):
    return {"courseCode": code, "credits": credits, "category": category, "trackSlot": slot,
            "status": "completed", "recognitionStatus": "approved"}


def test_credits_without_a_track_are_neither_zero_nor_counted():
    first = taken("SYN-A", "major_required", 1)
    result = student_check(official_profile(), courses=[first, taken("SYN-B", "major_elective", None), taken("SYN-C", None, None, 2)])
    major = area(result, "major1")
    assert (major["confirmed"], major["remaining"], major["status"]) == (3, None, "needs_review")
    assert "5학점 더" in major["reason"]
    assert area(result, "majorRequired2")["remaining"] is None  # 구분을 모르는 과목이 전공필수일 수 있다.
    assert area(result, "total")["remaining"] == 122  # 총학점은 구분과 상관없이 센다.
    result = student_check(official_profile(), courses=[first, taken("SYN-B", "major_elective", 2), taken("SYN-C", "liberal_elective", None, 2)])
    assert [area(result, key)["remaining"] for key in ("major1", "major2", "majorRequired2", "liberal")] == [36, 36, 15, 29]


def test_a_general_elective_is_mentioned_but_not_counted_as_liberal():
    courses = [taken("SYN-L", "liberal_required", None, 28), taken("SYN-F", "free_elective", None)]
    liberal = area(student_check(official_profile(), courses=courses), "liberal")
    assert (liberal["confirmed"], liberal["remaining"]) == (28, 3)
    assert "일반선택 과목도 교양의 자율선택 학점으로 인정될 수 있어" in liberal["reason"]
    assert "일반선택" not in area(student_check(official_profile(), courses=courses[:1]), "liberal")["reason"]


def test_official_hotel_rule_applies_to_correct_cohort_and_approved_evidence(example):
    rules = load_rules("hotel-capstone")
    example["profile"] = {"cohortYear": 2024, "primaryTrackCode": "W020",
                          "collegeId": "FUTUREPLUS", "exceptionStatus": "standard"}
    example["evidence"] = [{"recordId": "SYN-HOTEL", "status": "approved",
                            "evidenceCode": "W020-TWO-CAPSTONES-PROJECT-80-APPROVED"}]
    result = evaluate(example, rules)
    status = area(result, "hotel_project_path")
    assert status["status"] == "met" and status["sources"][0].endswith("/721/subview.do")
    example["profile"]["cohortYear"] = 2023
    assert area(evaluate(example, rules), "hotel_project_path")["status"] == "needs_review"


def test_duplicate_point_ids_are_rejected(example):
    example["points"].append(example["points"][0])
    with pytest.raises(PlanningError, match="duplicate"):
        evaluate(example)


def official_profile(**changes):
    return {
        "cohortYear": 2024, "programPath": "regular_dual", "admissionType": "freshman",
        "primaryTrackCode": "V021", "secondaryTrackCode": "Y040", "exceptionStatus": "standard",
        "graduationMonth": 202802, **changes,
    }


def student_check(profile, **values):
    return evaluate_student_graduation(profile, **{"courses": [], "ledger_complete": ("courses", "evidence"),
                                                   **values})


def test_combines_official_components_and_keeps_general_verdict_unresolved():
    result = student_check(official_profile())
    assert area(result, "majorRequired1")["remaining"] == 15
    assert area(result, "majorElective2")["remaining"] == 21
    assert area(result, "basic2")["remaining"] == 3
    assert area(result, "cseIndustry")["status"] == "missing"
    assert len(area(result, "cseIndustry")["sources"]) == 1
    assert area(result, "securityCompetencies")["status"] == "missing"
    assert area(result, "securityIndustry")["minimum"] == 0
    assert result["status"] == "needs_review"


@pytest.mark.parametrize(("month", "status", "minimum"), [
    (202801, "met", 0), (202802, "missing", 1), (202808, "missing", 1),
    (None, "needs_review", None), (202800, "needs_review", None),
])
def test_cse_notice_uses_valid_graduation_month_instead_of_cohort(month, status, minimum):
    result = student_check(official_profile(graduationMonth=month))
    selected = area(result, "cseIndustry")
    assert (selected["status"], selected["minimum"]) == (status, minimum)
    assert selected["sources"] == ["https://www.hansung.ac.kr/bbs/CSE/1974/223717/artclView.do"]


@pytest.mark.parametrize(("cohort", "minimum"), [(2024, 0), (2025, 1)])
def test_security_industry_uses_admission_year_even_with_earlier_graduation_month(cohort, minimum):
    result = student_check(official_profile(cohortYear=cohort, graduationMonth=202801))
    assert area(result, "securityIndustry")["minimum"] == minimum
    assert area(result, "cseIndustry")["minimum"] == 0


def test_department_evidence_is_not_shared_and_pending_does_not_count():
    result = student_check(official_profile(cohortYear=2025), evidence=[
        {"recordId": "SYN-CSE-APPROVED", "evidenceCode": "CSE-INDUSTRY-APPROVED", "status": "approved"},
        {"recordId": "SYN-SEC-PENDING", "evidenceCode": "Y040-INDUSTRY-APPROVED", "status": "pending"},
    ])
    assert area(result, "cseIndustry")["status"] == "met"
    assert area(result, "securityIndustry")["status"] == "missing"
    assert area(result, "securityCompetencies")["status"] == "missing"


@pytest.mark.parametrize("changes", [
    {"secondaryTrackCode": None}, {"secondaryTrackCode": "V021"}, {"programPath": "unverified"},
])
def test_unsupported_scope_has_actionable_review_and_no_rankable_course(changes):
    result = student_check(official_profile(**changes))
    assert result["status"] == "needs_review"
    assert area(result, "academic_scope")["remaining"] is None
    assert result["missingRequirements"] == []


def test_demo_is_never_automatically_selected(example):
    profile = example.pop("profile")
    result = evaluate_student_graduation(profile, **example)
    assert area(result, "academic_scope")["status"] == "needs_review"
    assert evaluate_student_graduation(profile, synthetic=True, **example)["rulesVersion"] == "synthetic-w2-v1"


def test_regular_credit_categories_do_not_double_count_across_track_slots():
    rows = [
        {"courseCode": "SYN-T1-ELECTIVE", "credits": 3, "trackSlot": 1, "category": "major_elective",
         "status": "completed", "recognitionStatus": "approved"},
        {"courseCode": "SYN-T2-REQUIRED", "credits": 3, "trackSlot": 2, "category": "major_required",
         "status": "completed", "recognitionStatus": "approved"},
    ]
    result = student_check(official_profile(), courses=rows)
    assert area(result, "total")["confirmed"] == 6
    assert area(result, "majorElective1")["remaining"] == 18
    assert area(result, "majorElective2")["remaining"] == 21
    assert area(result, "majorRequired1")["remaining"] == 15
    assert area(result, "majorRequired2")["remaining"] == 12


@pytest.mark.parametrize(("primary", "secondary"), [
    ("UNKNOWN", "Y040"), ("V021", "UNKNOWN"), ("Y070", "V022"), ("V021", "Y011"),
    ("W020", "V021"), ("V021", "O020"), ("V021", "G060"),
])
def test_track_scope_cannot_promote_unknown_or_special_codes(primary, secondary):
    result = student_check(official_profile(primaryTrackCode=primary, secondaryTrackCode=secondary))
    assert area(result, "academic_scope")["status"] == "needs_review"
    assert result["missingRequirements"] == []
    assert all(item["remaining"] is None for item in result["areas"])


def test_self_designed_and_startup_require_separate_approval():
    result = student_check(official_profile(primaryTrackCode="Y011", secondaryTrackCode="Y070",
                                            cohortYear=2025))
    assert area(result, "major1")["minimum"] == 39
    for code, reason in [("Y011", "운영위원회"), ("Y070", "컨소시엄")]:
        item = area(result, "program_" + code)
        assert reason in item["reason"] and item["sources"]
        assert item["remaining"] is None and item["status"] == "needs_review"


def test_roster_keeps_unmapped_contract_program_out_of_automatic_checks():
    path = Path(__file__).resolve().parents[2] / "data/academic/programs-2026.json"
    programs = json.loads(path.read_text(encoding="utf-8"))
    assert len(programs) == 66
    assert len({r["code"] for r in programs if r["code"]}) == 65
    assert [r["name"] for r in programs if not r["code"]] == ["인테리어디자인학과(계약학과)"]
    for row in programs:
        assert row["scope"] and row["checkedOn"] and row["source"].startswith("https://")
        if row["code"] and not row["code"].startswith(("W", "O")):
            result = student_check(official_profile(primaryTrackCode=row["code"]))
            assert area(result, "program_" + row["code"])["sources"] == [row["source"]]


@pytest.mark.parametrize("year", [2024, None])
def test_self_designed_does_not_assume_new_cohort_eligibility(year):
    result = student_check(official_profile(primaryTrackCode="Y011", cohortYear=year))
    assert area(result, "academic_scope")["remaining"] is None
    assert area(result, "program_Y011")["sources"]
    assert result["missingRequirements"] == []


@pytest.mark.parametrize(("year", "month", "capstone", "industry"), [
    (2024, 202701, 0, 0), (2024, 202702, 1, 0), (2025, 202701, 0, 1),
    (2025, 202702, 1, 1), (2025, None, None, 1), (None, 202702, 1, None),
])
def test_ai_independent_graduation_and_entry_boundaries(year, month, capstone, industry):
    profile = official_profile(primaryTrackCode="Y030", cohortYear=year, graduationMonth=month)
    result = student_check(profile)
    for key, expected in [("aiCapstone", capstone), ("aiIndustry", industry)]:
        item = area(result, key)
        assert item["minimum"] == expected
        assert item["sources"] == ["https://www.hansung.ac.kr/CreCon/2781/subview.do"]
        if expected is None:
            assert item["status"] == "needs_review"


@pytest.mark.parametrize(("status", "threshold"), [("approved", 0), ("pending", 1)])
def test_ai_waiver_only_affects_capstone_with_authoritative_recognition(status, threshold):
    profile = official_profile(secondaryTrackCode="Y030", cohortYear=2025, graduationMonth=202702)
    proof = {"recordId": "SYN-WAIVER", "status": status,
             "evidenceCode": "Y030-2025S1-SIX-SEMESTERS-APPROVED"}
    result = student_check(profile, evidence=[proof])
    assert area(result, "aiCapstone")["minimum"] == threshold
    assert area(result, "aiIndustry")["remaining"] == 1
    assert area(result, "cseCapstone")["remaining"] == 1
    if status == "approved":
        assert "6학기" in area(result, "aiCapstone")["reason"]
        assert area(result, "aiCapstone")["confirmed"] == 0
    for exception in (None, "unverified"):
        result = student_check({**profile, "exceptionStatus": exception}, evidence=[proof])
        assert area(result, "aiCapstone")["remaining"] is None
        assert result["missingRequirements"] == []


@pytest.mark.parametrize(("year", "minimum"), [(2016, None), (2017, 1), (2026, 1)])
def test_cse_capstone_has_a_separate_rule_from_industry(year, minimum):
    result = student_check(official_profile(cohortYear=year), evidence=[
        {"recordId": "SYN-IND", "evidenceCode": "CSE-INDUSTRY-APPROVED", "status": "approved"}])
    assert area(result, "cseIndustry")["remaining"] == 0
    assert area(result, "cseCapstone")["remaining"] == minimum
    assert area(result, "cseCapstone")["sources"] != area(result, "cseIndustry")["sources"]


def test_missing_source_only_blocks_affected_requirement(example):
    ruleset = load_rules("demo")
    rule = next(r for r in ruleset["rules"] if r.get("courseCode") == "SYN-BASIC-01")
    rule.update(sourceStatus="verified", sourceUrl=None)
    example["plans"] = []
    result = evaluate(example, ruleset)
    assert area(result, "basic1")["remaining"] is None
    assert area(result, "basic1")["sources"] == []
    assert result["missingRequirements"] == []
    assert area(result, "major1")["remaining"] == 6


def test_unique_review_ids_and_track_exceptions():
    path = Path(__file__).resolve().parents[2] / "data/academic/programs-2026.json"
    registry = json.loads(path.read_text(encoding="utf-8"))
    assert len({row["ruleId"] for row in registry}) == 66
    for row in registry:
        assert row["exceptions"].strip()
    item = area(student_check(official_profile()), "program_V021")
    assert "CTE" in item["reason"] and "캡스톤" in item["reason"]
    assert item["ruleId"] == "HSU-2026-V021-REVIEW"
