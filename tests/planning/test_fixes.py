"""계획의 학기·학점 확인과 수정안. 신청 학점 상한은 공식 안내에서 옮긴 자료 파일 그대로 쓰고, 과목은 모두 합성이다."""
from copy import deepcopy

import pytest

from domain.planning.fixes import Timeline, curriculum_name, load_limits, missed_issues, openings, propose, school_limit, substitutes, term_issues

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


# --- 듣지 못한 과목 ---

STEPS = {"ONE": course("합성 언어1", "major_required", ["2-1"], track="합성 트랙"), "TWO": course("합성 언어2", "major_elective", ["2-2"], track="합성 트랙"),
         "SWAP": course("합성 선택 가", curriculum=["2-1"], track="합성 트랙"), "OTHER": course("합성 선택 나", curriculum=["2-1"], track="다른 트랙"),
         "OLD": course("합성 선택 다", curriculum=["4-1"], track="합성 트랙"), "SHORT": course("합성 선택 라", curriculum=["2-1"], track="합성 트랙", credits=2),
         "FALL": course("합성 선택 마", curriculum=["2-2"], track="합성 트랙"), "ANY": course("합성 선택 바", track="합성 트랙"),
         "FIELD": course("합성 현장 실습", curriculum=["2-1"], track="합성 트랙"), "INTERN": course("합성 프리인턴십", curriculum=["2-1"], track="합성 트랙"),
         "MUST": course("합성 필수교양", "liberal_required", ["1-1"]), "TALK": course("합성 선택교양", "liberal_elective", ["1-1"]), "ODD": course("합성 이름 모를 과목", None, ["2-1"]),
         "STRANGE": course("합성 구분 모를 과목", None, ["2-1"])}


def missed(course_id, *courses):
    return {"kind": "missed", "itemId": "i0", "missed": course_id, "courses": list(courses)}


def message(*plan, facts=STEPS, **more):
    rows = [{**item, **more} if item["status"] in ("failed", "cancelled") else item for item in items(*plan)]
    issue, = missed_issues(rows, facts, LINE)
    assert (issue["code"], issue["status"], issue["itemIds"]) == ("COURSE_MISSED", "action_required", ["i0"])
    return issue["message"]


def test_a_missed_course_tells_what_is_left_and_when_it_opens_again():
    assert message("ONE@2027-1:failed", "SWAP@2027-1", "SWAP@2027-1", "TWO@2027-2") == (
        "2027년 1학기에 합성 언어1을 수강신청하지 못했습니다. 합성 트랙 전공필수 과목입니다. 이 과목을 빼면 그 학기 계획은 3학점입니다. "
        "과목 자료로 보면 다음에는 2028년 1학기에 열립니다. 이어지는 합성 언어2는 2027년 2학기에 담겨 있습니다.")
    assert message("SWAP@2029-1:cancelled") == (
        "2029년 1학기에 합성 선택 가를 취소했습니다. 이 과목을 빼면 그 학기 계획은 0학점입니다. 과목 자료로 보면 남은 학기에는 다시 열리지 않습니다.")
    assert message("MUST@2027-1:failed", recorded=True).startswith("2027년 1학기에 합성 필수교양을 이수하지 못했습니다.")
    assert "필수교양 과목입니다." in message("MUST@2027-1:failed")
    assert message("ANY@2027-1:failed").endswith("언제 다시 열리는지는 과목 자료에 없습니다.")
    assert missed_issues(items("ONE@2027-1", "TWO@2027-2:registered", "SWAP@2027-1:completed"), STEPS, LINE) == []
    # 이어지는 과목은 더 뒤의 학기에 계획한 것만 알린다. 이미 신청한 과목은 옮길 수 없다.
    assert not any("이어지는" in message("ONE@2027-1:failed", other) for other in ("TWO@2027-1", "TWO@2027-2:registered"))


def test_a_term_i_already_missed_is_not_suggested_again():
    fact = {**STEPS["ONE"], "missed": {"2028-1"}}
    assert (LINE.opens(STEPS["ONE"]), LINE.opens(fact)) == (["2027-1", "2028-1", "2029-1"], ["2027-1", "2029-1"])
    assert LINE.opens({**STEPS["ANY"], "missed": {"2027-1"}})[0] == "2027-2"
    assert "다음에는 2029년 1학기에 열립니다" in message("ONE@2027-1:failed", facts={**STEPS, "ONE": fact})


def test_a_required_course_is_postponed_and_its_place_can_be_filled():
    plan = items("ONE@2027-1:failed", "OLD@2028-1")
    later, fill, other = propose(missed("ONE", "SWAP", "SHORT", "OLD"), plan, STEPS, LINE, limit=18)
    assert (later["title"], changes(later)) == ("2028년 1학기로 미루기", [("move", "ONE", "2027-1", "2028-1")])
    assert fill["title"] == "2028년 1학기로 미루고 빈자리에 합성 선택 가 넣기"
    assert changes(fill) == [("move", "ONE", "2027-1", "2028-1"), ("add", "SWAP", None, "2027-1")]
    assert changes(other)[-1] == ("add", "SHORT", None, "2027-1")  # 대안은 세 가지까지다.
    assert [(i["courseId"], i["term"], i["status"]) for i in later["items"]] == [("ONE", "2028-1", "planned"), ("OLD", "2028-1", "planned")]
    assert plan[0]["status"] == "failed"


def test_an_elective_can_be_replaced_or_postponed():
    later, swap, drop = propose(missed("SWAP", "SHORT"), items("SWAP@2027-1:cancelled"), STEPS, LINE, limit=18)
    assert changes(later) == [("move", "SWAP", "2027-1", "2028-1")]
    assert (swap["title"], changes(swap)) == ("빈자리에 합성 선택 라 넣기", [("remove", "SWAP", "2027-1", None), ("add", "SHORT", None, "2027-1")])
    assert (drop["title"], changes(drop)) == ("계획에서 빼기", [("remove", "SWAP", "2027-1", None)])  # 대안이 셋이 안 되면 빼는 것도 보여 준다.


def test_the_course_that_follows_moves_behind_the_postponed_one():
    option, = propose(missed("ONE"), items("ONE@2027-1:failed", "TWO@2027-2"), STEPS, LINE, limit=18)
    assert changes(option) == [("move", "ONE", "2027-1", "2028-1"), ("move", "TWO", "2027-2", "2028-2")]
    stays, = propose(missed("ONE"), items("ONE@2027-1:failed", "TWO@2028-2"), STEPS, LINE, limit=18)
    assert changes(stays) == [("move", "ONE", "2027-1", "2028-1")]
    spring = {**STEPS, "TWO": course("합성 언어2", "major_elective", ["2-1"], track="합성 트랙")}  # 같은 학기에 열리면 그다음 해로 미룬다.
    for planned in ("2028-1", "2027-2"):
        assert changes(propose(missed("ONE"), items("ONE@2027-1:failed", f"TWO@{planned}"), spring, LINE, limit=18)[0]) == [("move", "ONE", "2027-1", "2028-1"), ("move", "TWO", planned, "2029-1")]
    full = items("ONE@2027-1:failed", "TWO@2027-2", "FALL@2028-2", "FALL@2029-2")  # 옮길 자리가 없으면 그대로 둔다.
    assert changes(propose(missed("ONE"), full, STEPS, LINE, limit=3)[0]) == [("move", "ONE", "2027-1", "2028-1")]


def test_room_is_made_when_the_next_term_is_full():
    option, = propose(missed("ONE"), items("ONE@2027-1:failed", "OTHER@2028-1", "MUST@2029-1"), STEPS, LINE, limit=3)
    assert changes(option) == [("move", "OTHER", "2028-1", "2027-1"), ("move", "ONE", "2027-1", "2028-1")]
    far, = propose(missed("ONE"), items("ONE@2027-1:failed", "OTHER@2028-1"), STEPS, LINE, limit=3)  # 그다음에 열리는 학기에 자리가 있으면 다른 과목을 옮기지 않는다.
    assert changes(far) == [("move", "ONE", "2027-1", "2029-1")]


def test_a_course_planned_again_or_never_open_is_only_taken_out():
    again, = propose(missed("ONE"), items("ONE@2027-1:failed", "ONE@2028-1"), STEPS, LINE, limit=18)
    assert (again["title"], changes(again)) == ("듣지 못한 학기에서만 빼기", [("remove", "ONE", "2027-1", None)])
    twice = {**STEPS, "ONE": {**STEPS["ONE"], "missed": {"2027-1", "2028-1"}}}  # 두 번 다 못 들었으면 다시 담은 것이 아니다.
    assert propose(missed("ONE"), items("ONE@2027-1:failed", "ONE@2028-1:failed"), twice, LINE, limit=18)[0]["title"] == "2029년 1학기로 미루기"
    last, = propose(missed("SWAP"), items("SWAP@2029-1:failed"), STEPS, LINE, limit=18)
    assert (last["title"], changes(last)) == ("계획에서 빼기", [("remove", "SWAP", "2029-1", None)])
    # 빈자리보다 학점이 많은 과목은 권하지 않는다.
    assert [o["title"] for o in propose(missed("SHORT", "SWAP"), items("SHORT@2029-1:failed", "OTHER@2029-1"), STEPS, LINE, limit=5)] == ["계획에서 빼기"]


def test_substitutes_are_of_the_same_kind_and_track_and_open_that_term():
    def found(code, term="2027-1", order=tuple(STEPS)):
        return substitutes(items(f"{code}@{term}:failed")[0], [c for c in order if c != code], STEPS, LINE)
    # 학점이 같고 학년이 가까운 것부터이고, 그 안에서는 추천 순서다. 다른 트랙, 다른 학기, 열리는 학기를 모르는 과목, 현장실습은 뺀다.
    assert found("SWAP") == ["SHORT"] and found("SWAP", "2029-1") == ["OLD", "SHORT"]
    assert found("ONE") == ["SWAP", "SHORT"] and found("ONE", "2029-1", ("SHORT", "OLD", "SWAP")) == ["OLD", "SWAP", "SHORT"]
    assert found("MUST") == ["TALK"] and found("TALK") == []  # 꼭 들어야 하는 교양의 자리에는 다른 교양도 넣지만, 그 반대는 아니다.
    assert found("ODD") == []  # 이수구분을 모르면 대신할 과목도 고르지 않는다.


def test_the_next_step_is_suggested_only_after_the_first_one():
    steps = {**STEPS, **{code: course(title, "major_elective", ["2-1"], track="합성 트랙") for code, title in (("TWO", "합성 언어2"), ("THREE", "합성 언어3"), ("FIRST", "합성 작문1"))}}

    def found(*known):
        return substitutes(items("SWAP@2027-1:failed")[0], ["TWO", "THREE", "FIRST"], steps, LINE, known)
    assert found() == ["FIRST"] and found("합성언어1") == ["TWO", "FIRST"] and found("합성 언어Ⅱ", "합성 언어1") == ["TWO", "THREE", "FIRST"]


def test_a_general_course_open_only_in_the_other_term_is_marked_as_unconfirmed():
    general = {"LOST": course("합성 교양 가", "liberal_elective", opens={1: None}), "AUTUMN": course("합성 교양 나", "liberal_elective", opens={2: None}),
               "SPRING": course("합성 교양 다", "liberal_elective", opens={1: None}), "MAJOR": course("합성 전공", "liberal_elective", ["2-2"])}
    plan = items("LOST@2027-1:failed")
    assert substitutes(plan[0], ["AUTUMN", "MAJOR", "SPRING"], general, LINE) == ["SPRING", "AUTUMN"]  # 그 학기에 열린 적이 있는 과목이 먼저다.
    options = propose(missed("LOST", "SPRING", "AUTUMN"), plan, general, LINE, limit=18)
    assert [o["changes"][-1]["note"] for o in options[1:]] == ["일반교양", "일반교양 · 1학기에 열리는지 확인 필요"]
    refused = {**general, "AUTUMN": {**general["AUTUMN"], "missed": {"2027-1"}}}
    assert substitutes(plan[0], ["AUTUMN"], refused, LINE) == []
