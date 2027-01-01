"""공개 로드맵의 학년과 학기, 학교 교육과정으로 만드는 추천 로드맵."""
from copy import deepcopy
from itertools import permutations

import pytest

from domain.planning.pathways import level_of, order, pathway, term_at
from domain.planning.tracks import load_facts, minimums


def test_a_term_becomes_the_grade_of_the_student_who_planned_it():
    assert [level_of(term, "2026-2", 1) for term in ("2026-2", "2027-1", "2027-2", "2028-1", "2031-1")] == ["1-2", "2-1", "2-2", "3-1", "6-1"]
    assert [level_of(term, "2026-1", 2) for term in ("2026-2", "2027-1")] == ["2-2", "3-1"]


@pytest.mark.parametrize("now, year", [("2026-2", 1), ("2026-2", 3), ("2027-1", 2), ("2026-2", 6)])
def test_the_same_grade_comes_back_to_the_same_term(now, year):
    for term in ("2027-2", "2028-1", "2029-2"):
        assert term_at(level_of(term, now, year), now, year, "2027-1") == term


def test_a_past_grade_moves_to_the_nearest_same_half():
    assert [term_at(level, "2026-2", 3, "2027-1") for level in ("1-1", "1-2", "3-2", "4-1", "4-2")] == ["2027-1", "2027-2", "2027-2", "2027-1", "2027-2"]
    assert [term_at(level, "2026-2", 4, "2027-2") for level in ("1-1", "1-2")] == ["2028-1", "2027-2"]


def test_grades_are_ordered_as_numbers():
    assert sorted(["10-1", "9-2", "2-2", "2-1"], key=order) == ["2-1", "2-2", "9-2", "10-1"]


def track(code, *rows):
    return {"code": code, "courses": [list(row) for row in rows]}


NEEDED = {"basic": 3.0, "required": 3.0, "elective": 6.0, "total": 12.0}
FIRST = track("T1", ("B1", "기초", 3.0, "major_basic", ["1-1", "1-2"]), ("R1", "필수 가", 3.0, "major_required", ["2-1"]), ("R2", "필수 나", 3.0, "major_required", ["3-1"]),
              ("E0", "1학년 선택", 3.0, "major_elective", ["1-2"]), ("E1", "선택 가", 3.0, "major_elective", ["2-1"]), ("E2", "선택 나", 3.0, "major_elective", ["2-2"]),
              ("E3", "선택 다", 3.0, "major_elective", ["3-1", "3-2"]))


def rows(found):
    return [(term["level"], [course["code"] for course in term["courses"]]) for term in found]


def test_all_fixed_courses_and_electives_from_the_lightest_terms():
    before = deepcopy(FIRST)
    found = pathway([FIRST], NEEDED)
    assert rows(found) == [("1-1", ["B1"]), ("2-1", ["R1"]), ("2-2", ["E2"]), ("3-1", ["R2"]), ("3-2", ["E3"])]
    assert found[0]["courses"][0] == {"code": "B1", "title": "기초", "credits": 3.0, "category": "major_basic", "trackCode": "T1"}
    assert FIRST == before


def test_first_year_electives_are_used_only_when_nothing_else_is_left():
    assert rows(pathway([FIRST], {**NEEDED, "elective": 9.0}))[1:3] == [("2-1", ["R1", "E1"]), ("2-2", ["E2"])]
    assert ("1-2", ["E0"]) in rows(pathway([FIRST], {**NEEDED, "elective": 99.0}))


def test_a_course_of_both_tracks_is_planned_once():
    second = track("T2", ("R1", "필수 가", 3.0, "major_required", ["2-1"]), ("R9", "필수 하", 3.0, "major_required", ["2-2"]), ("E2", "선택 나", 3.0, "major_elective", ["2-2"]),
                   ("E3", "선택 다", 3.0, "major_elective", ["3-2"]), ("E9", "선택 하", 3.0, "major_elective", ["4-1"]))
    found = pathway([FIRST, second], NEEDED)
    placed = {course["code"]: course["trackCode"] for term in found for course in term["courses"]}
    assert len(placed) == sum(len(term["courses"]) for term in found)
    assert {code: placed[code] for code in ("B1", "R1", "R2", "R9")} == {"B1": "T1", "R1": "T1", "R2": "T1", "R9": "T2"}
    assert sorted(placed.values()).count("T2") == 3  # 전공필수 하나와 기준만큼의 전공선택 두 과목


def test_a_fixed_course_may_go_to_the_first_year():
    assert rows(pathway([track("T4", ("B1", "기초", 3.0, "major_basic", ["1-2", "2-1"]))], NEEDED)) == [("1-2", ["B1"])]


def test_each_track_stops_at_its_own_standard():
    def electives(code, credits):
        return track(code, *((f"{code}{n}", "선택", credits, "major_elective", ["2-1", "2-2"]) for n in range(5)))

    found = [course["trackCode"] for term in pathway([electives("T5", 3.0), electives("T6", 2.0)], NEEDED) for course in term["courses"]]
    assert (found.count("T5"), found.count("T6")) == (2, 3)  # 3학점 두 과목과 2학점 세 과목이 모두 6학점이다


def test_rows_that_cannot_be_planned_are_left_out():
    bare = track("T3", (None, "코드 없음", 3.0, "major_required", ["2-1"]), ("X1", "학점 없음", None, "major_required", ["2-1"]), ("X2", "구분 없음", 3.0, None, ["2-1"]))
    assert pathway([bare], NEEDED) == []


def test_every_official_table_gives_a_plan_inside_the_school_limit():
    tables = [t for t in load_facts()["tracks"] if pathway([t], minimums())]
    assert len(tables) > 25
    for pair in [*((t,) for t in tables), *list(permutations(tables, 2))[::7]]:
        found = pathway(pair, minimums())
        written = {(t["code"], row[0]): row[4] for t in pair for row in t["courses"]}
        codes = [course["code"] for term in found for course in term["courses"]]
        assert len(codes) == len(set(codes))
        for term in found:
            assert sum(course["credits"] for course in term["courses"]) <= 18
            assert all(term["level"] in written[course["trackCode"], course["code"]] for course in term["courses"])
        assert {row[0] for t in pair for row in t["courses"] if row[3] in ("major_basic", "major_required")} <= set(codes)
