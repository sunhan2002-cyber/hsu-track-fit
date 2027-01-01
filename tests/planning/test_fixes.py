"""계획의 학기·학점 확인과 수정안. 신청 학점 상한은 공식 안내에서 옮긴 자료 파일 그대로 쓰고, 과목은 모두 합성이다."""
from copy import deepcopy

import pytest

from domain.planning.fixes import Timeline, curriculum_name, load_limits, openings, propose, school_limit, term_issues

# 2학년 1학기부터 4학년 2학기까지 남은 학생
LINE = Timeline("2027-1", year=1, term="2026-2", graduation=203002)


def course(title, kind="major_elective", curriculum=(), *, credits=3, track=None, opens=None):
    return {"title": title, "credits": credits, "kind": kind, "trackName": track, "curriculum": list(curriculum),
            "opens": openings(curriculum) if opens is None else opens, "last": "IPP" in title, "sourceUrl": "https://example.com/curriculum" if curriculum else None}


FACTS = {"NEED": course("합성 필수 가", "major_required", ["2-2"], track="합성 트랙"), "NEED2": course("합성 필수 나", "major_required", ["3-1"], track="합성 트랙"),
         "LATE": course("합성 현장실습(IPP)", "major_required", ["2-2"]), "REQ": course("합성 다른 필수", "major_required", ["2-2"]),
         "PICK": course("합성 선택", curriculum=["2-2"]), "GEN": course("합성 교양", "liberal_elective"), "FREE": course("합성 세미나", "free_elective", credits=1),
         "SPRING": course("합성 1학기 과목", curriculum=["3-1"]), **{f"R{n}": course(f"합성 필수 {n}", "major_required", ["2-2"]) for n in range(6)}}


def items(*plan):
    """"과목@학기" 또는 "과목@학기:상태"."""
    result = []
    for n, text in enumerate(plan):
        place, _, status = text.partition(":")
        code, _, term = place.partition("@")
        result.append({"itemId": f"i{n}", "courseId": code, "term": term, "kind": "course", "status": status or "planned"})
    return result


def changes(option):
    return [(c["op"], c["courseId"], c["from"], c["to"]) for c in option["changes"]]


def required(*courses, credits=3):
    return {"kind": "required", "courses": list(courses), "credits": credits}


# --- 자료와 학기 ---

def test_credit_limits_follow_the_cohort_and_name_the_official_guide():
    assert load_limits()["sourceUrl"].startswith("https://www.hansung.ac.kr/") and "2026학년도" in load_limits()["sourceTitle"]
    assert [school_limit(cohort)["maximum"] for cohort in (2026, 2016, 2015, 2010, None)] == [18, 18, 20, 20, 18]
    assert {row["extra"] for row in load_limits()["limits"]} == {3}


@pytest.mark.parametrize("known, terms, years", [
    ({"year": 1, "term": "2026-2", "graduation": 203002}, ("2027-1", "2029-2", 6), [2, 2, 3, 3, 4, 4]),
    ({"year": 3, "term": "2026-2"}, ("2027-1", "2027-2", 2), [4, 4]),
    ({"graduation": 202808}, ("2027-1", "2028-1", 3), [3, 4, 4]),  # 8월 졸업은 1학기가 마지막이다.
    ({}, ("2027-1", "2030-2", 8), [None] * 8),
])
def test_the_remaining_terms_and_grades(known, terms, years):
    line = Timeline("2027-1", **known)
    assert (line.terms[0], line.terms[-1], len(line.terms)) == terms
    assert [line.year(term) for term in line.terms] == years


def test_terms_already_planned_stay_reachable():
    assert Timeline("2027-1", year=4, term="2026-2", planned=["2028-2"]).terms[-1] == "2028-2"


def test_a_course_opens_in_its_curriculum_term_and_not_before_that_grade():
    assert LINE.opens(course("x", curriculum=["3-1"])) == ["2028-1", "2029-1"]
    assert LINE.opens(course("x")) == LINE.terms  # 개설 자료가 없으면 어느 학기든 계획할 수 있다.
    assert openings(["3-1"], ["2026-2"]) == {1: 3, 2: 3}  # 교육과정과 다른 학기에도 열렸던 과목이다.
    senior = Timeline("2027-1", year=3, term="2026-2")
    assert senior.opens(course("x", curriculum=["2-2"])) == ["2027-2"]
    assert curriculum_name(["3-1", "4-2"]) == "3학년 1학기, 4학년 2학기"


# --- 학기와 학점 문제 ---

def test_a_course_outside_its_curriculum_term_needs_a_check():
    found = term_issues(items("SPRING@2027-2", "SPRING@2028-2:registered", "PICK@2027-2", "GEN@2027-1"), FACTS)
    assert [(i["code"], i["itemIds"], i["status"]) for i in found] == [("OFFERING_MISMATCH", ["i0"], "needs_review")]
    assert found[0]["message"].startswith("합성 1학기 과목은 공식 교육과정에 3학년 1학기 과목으로 올라 있는데 2027년 2학기에 담았습니다.")
    assert found[0]["sourceUrl"] == "https://example.com/curriculum"


@pytest.mark.parametrize("count, cohort, status", [(6, 2024, None), (7, 2024, "needs_review"), (8, 2024, "action_required"), (7, 2015, "needs_review"), (6, 2015, None)])
def test_the_school_limit_allows_three_more_credits_only_on_condition(count, cohort, status):
    facts = {f"C{n}": course(f"합성 {n}") for n in range(count)}
    found = term_issues(items(*(f"C{n}@2027-1" for n in range(count))), facts, cohort)
    assert [i["status"] for i in found] == ([status] if status else [])
    if found:
        assert found[0]["code"] == "SCHOOL_LOAD_EXCEEDED" and len(found[0]["itemIds"]) == count
        assert f"신청 상한은 {18 if cohort > 2015 else 20}학점" in found[0]["message"]


# --- 수정안 ---

def test_a_full_term_offers_a_swap_or_a_later_term():
    plan = items("REQ@2027-2", "PICK@2027-2", "GEN@2027-2")
    before = deepcopy(plan)
    swap, later = propose(required("NEED"), plan, FACTS, LINE, limit=9)
    assert changes(swap) == [("move", "PICK", "2027-2", "2028-2"), ("add", "NEED", None, "2027-2")]
    assert swap["title"] == "2027년 2학기에 합성 필수 가 넣고 합성 선택 옮기기"
    assert changes(later) == [("add", "NEED", None, "2028-2")] and later["title"].startswith("담은 과목은 그대로 두고")
    assert swap["changes"][1]["note"] == "합성 트랙 전공필수 · 교육과정 2학년 2학기"
    assert [i["term"] for i in swap["items"] if i["courseId"] == "PICK"] == ["2028-2"] and swap["left"] == []
    assert plan == before  # 원래 계획은 그대로다.


def test_a_term_with_room_gets_the_course_without_moving_anything():
    only, = propose(required("NEED"), items("PICK@2027-2"), FACTS, LINE, limit=18)
    assert changes(only) == [("add", "NEED", None, "2027-2")] and only["title"] == "2027년 2학기에 합성 필수 가 넣기"


@pytest.mark.parametrize("plan", [("REQ@2027-2", "R0@2027-2"), ("REQ@2027-2", "PICK@2027-2:registered")])
def test_required_and_registered_courses_are_never_moved_to_make_room(plan):
    only, = propose(required("NEED"), items(*plan), FACTS, LINE, limit=6)
    assert changes(only) == [("add", "NEED", None, "2028-2")]


def test_missing_credits_are_filled_in_curriculum_order_with_field_practice_last():
    option, = propose(required("LATE", "NEED2", "NEED", credits=6), [], FACTS, LINE, limit=18)
    assert changes(option) == [("add", "NEED", None, "2027-2"), ("add", "NEED2", None, "2028-1")]
    assert option["title"] == "합성 트랙 전공필수 2과목을 학기별로 넣기"
    one, = propose(required("NEED2", "NEED", credits=None), [], FACTS, LINE, limit=18)  # 모자란 학점을 모르면 한 과목만 권한다.
    assert changes(one) == [("add", "NEED", None, "2027-2")]


def test_courses_without_a_free_term_are_reported():
    full = items(*(f"R{n}@{term}" for n, term in enumerate(("2027-2", "2028-2", "2029-2"))))
    assert propose(required("NEED"), full, FACTS, LINE, limit=3) == []
    part, = propose(required("NEED", "NEED2", credits=6), full, FACTS, LINE, limit=3)
    assert changes(part) == [("add", "NEED2", None, "2028-1")] and part["left"] == ["NEED"]


def test_an_overloaded_term_moves_or_drops_the_least_bound_courses():
    plan = items("REQ@2027-2", "PICK@2027-2", "GEN@2027-2", "FREE@2027-2")
    move, drop = propose({"kind": "load", "term": "2027-2", "limit": 9}, plan, FACTS, LINE, limit=18)
    # 옮길 때는 전공선택부터, 뺄 때는 졸업 요건에서 먼 일반선택부터 고른다.
    assert changes(move) == [("move", "PICK", "2027-2", "2028-2")] and changes(drop) == [("remove", "FREE", "2027-2", None)]
    move, drop = propose({"kind": "load", "term": "2027-2", "limit": 4}, plan, FACTS, LINE, limit=18)
    assert [c["courseId"] for c in move["changes"]] == ["PICK", "GEN"] and {c["courseId"] for c in drop["changes"]} == {"PICK", "GEN"}
    only, = propose({"kind": "load", "term": "2027-2", "limit": 3}, items("REQ@2027-2", "R0@2027-2"), FACTS, LINE, limit=18)
    assert only["changes"][0]["op"] == "move"  # 필수 과목은 옮기자고만 하고 빼자고 하지 않는다.


def test_a_mismatched_term_moves_to_the_nearest_open_terms():
    late, early = propose({"kind": "term", "itemId": "i0"}, items("SPRING@2028-2"), FACTS, LINE, limit=18)
    assert (changes(late), changes(early)) == ([("move", "SPRING", "2028-2", "2029-1")], [("move", "SPRING", "2028-2", "2028-1")])
    assert (late["title"], early["title"]) == ("2029년 1학기로 미루기", "2028년 1학기로 당기기")


def test_repeats_leave_one_course():
    only, = propose({"kind": "repeat", "itemId": "i1"}, items("PICK@2027-2", "PICK@2027-2", "PICK@2027-2:registered", "PICK@2028-2"), FACTS, LINE)
    assert [i["itemId"] for i in only["items"]] == ["i2", "i3"] and len(only["changes"]) == 2


def test_particles_follow_the_last_sound_of_the_name():
    facts = {"A": course("합성 언어2", curriculum=["2-1"]), "B": course("합성 글쓰기(기초)", curriculum=["2-1"]), "C": course("합성 CAD", curriculum=["2-1"])}
    texts = [propose({"kind": "term", "itemId": "i0"}, items(f"{code}@2027-2"), facts, LINE)[0]["changes"][0]["text"] for code in facts]
    assert texts == ["합성 언어2를 2027년 2학기에서 2028년 1학기로 옮기기", "합성 글쓰기(기초)를 2027년 2학기에서 2028년 1학기로 옮기기", "합성 CAD를 2027년 2학기에서 2028년 1학기로 옮기기"]
