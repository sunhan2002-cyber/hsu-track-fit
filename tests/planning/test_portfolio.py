"""포트폴리오에 싣는 이수 결과를 세는 규칙. 과목은 모두 합성이다."""
from copy import deepcopy

from domain.planning.portfolio import finished, group, skills, terms


def course(term, credits=3, category="major_elective", status="completed", code=None):
    title = code or f"{term} {category} {status}"
    return {"term": term, "courseCode": title, "title": title, "credits": credits, "category": category, "status": status}


def share(**parts):
    return {"attendance": 0, "midterm": 0, "final": 0, "assignment": 0, "presentation": 0, "attitude": 0, **parts}


def test_categories_fall_into_three_groups():
    groups = {category: group(category) for category in ("major_basic", "major_required", "major_elective", "liberal_required", "liberal_distribution", "liberal_elective", "free_elective", None)}
    assert groups == {"major_basic": "major", "major_required": "major", "major_elective": "major", "liberal_required": "general", "liberal_distribution": "general",
                      "liberal_elective": "general", "free_elective": "other", None: "other"}


def test_credits_are_counted_by_term_in_the_order_they_were_taken():
    taken = [course("2025-1"), course("2024-W", 2, "liberal_elective"), course("2024-2", 1, None), course("2024-S", 3, "liberal_required"), course("2024-1"), course("2024-1", 2, "liberal_required")]
    before = deepcopy(taken)
    assert terms(taken) == [
        {"term": "2024-1", "year": 1, "major": 3, "general": 2, "other": 0}, {"term": "2024-S", "year": 1, "major": 0, "general": 3, "other": 0},
        {"term": "2024-2", "year": 1, "major": 0, "general": 0, "other": 1}, {"term": "2024-W", "year": 1, "major": 0, "general": 2, "other": 0},
        {"term": "2025-1", "year": 2, "major": 3, "general": 0, "other": 0}]
    assert taken == before


def test_only_finished_courses_count_but_every_attended_term_moves_the_year():
    taken = [course("2024-1", status="failed"), course("2024-2"), course("2025-1", status="cancelled"), course("2025-2"), course("2025-2", status="failed"), course("2026-1", status="registered")]
    assert [(row["term"], row["year"], row["major"]) for row in terms(taken)] == [("2024-2", 1, 3), ("2025-2", 2, 3)]
    assert [(row["term"], row["year"]) for row in terms([course("2024-1"), course("2024-2", status="cancelled"), course("2025-1")])] == [("2024-1", 1), ("2025-1", 1)]
    assert terms([]) == []
    assert [row["year"] for row in terms([course("2024-S")])] == [1]


def test_a_course_taken_again_counts_once_in_its_last_term():
    taken = [course("2025-1", code="SYN-b"), course("2024-S", code="syn-A"), course("2024-2", code="SYN-A"), course("2025-2", code="SYN-A", status="failed"), course("2024-2", 2, "liberal_required", code="SYN-C")]
    assert [(c["term"], c["courseCode"]) for c in finished(taken)] == [("2024-2", "SYN-A"), ("2024-2", "SYN-C"), ("2025-1", "SYN-b")]
    assert [(row["term"], row["major"], row["general"]) for row in terms(taken)] == [("2024-2", 3, 2), ("2025-1", 3, 0)]


def test_a_skill_is_shown_with_what_backs_it():
    courses = [{"title": "가상 기획", "tags": ["writing"], "evaluation": share(final=50, presentation=20, attendance=30)},
               {"title": "가상 이론", "tags": [], "evaluation": share(midterm=45, final=45, presentation=5, assignment=5)}, {"title": "가상 세미나", "tags": ["presentation"], "evaluation": None}]
    activities = [{"title": "가상 발표 모임", "skill": "presentation", "level": "demonstrated"}, {"title": "가상 글 모임", "skill": "writing", "level": "needs-practice"},
                  {"title": "가상 팀", "skill": "collaboration", "level": "demonstrated"}, {"title": "가상 봉사", "skill": None, "level": None}]
    assert skills(courses, activities) == [
        {"skill": "presentation", "courses": [{"title": "가상 기획", "basis": "20%"}, {"title": "가상 세미나", "basis": "수업목표"}], "activities": ["가상 발표 모임"]},
        {"skill": "collaboration", "courses": [], "activities": ["가상 팀"]},
        {"skill": "writing", "courses": [{"title": "가상 기획", "basis": "수업목표"}], "activities": []}]
    assert skills([], []) == []
