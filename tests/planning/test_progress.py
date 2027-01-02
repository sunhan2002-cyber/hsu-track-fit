"""로드맵의 진행 상황을 세는 규칙. 과목과 활동은 모두 합성이다."""
from copy import deepcopy

from domain.planning.portfolio import attended
from domain.planning.progress import outcome, overview, term_on


def record(state, term="2027-1", *names):
    return {"names": set(names) or {"SYN-1"}, "term": term, "state": state}


def course(term, credits=3, status="completed", code=None):
    return {"term": term, "courseCode": code or f"SYN-{term}-{status}", "title": code or f"합성 {term}", "credits": credits, "category": None, "status": status}


def row(kind, term, recorded=False, state="planned", credits=None, points=None, title="합성 계획"):
    return {"kind": kind, "term": term, "title": title, "credits": credits, "points": points, "state": state, "recorded": recorded}


def column(table, year):
    return {key: value for key, value in next(row for row in table if row["year"] == year).items() if value and key != "year"}


def test_a_day_belongs_to_a_regular_term():
    assert [term_on(date) for date in ("2026-02-28", "2026-03-01", "2026-08-31", "2026-09-01", "2026-12-31", "2027-01-02")] == ["2025-2", "2026-1", "2026-1", "2026-2", "2026-2", "2026-2"]


def test_what_the_history_says_comes_before_my_mark():
    names = {"SYN-1", "합성과목"}
    assert outcome(names, "2027-1", []) == {"state": "planned", "recorded": False}
    assert outcome(names, "2027-1", [], "applied") == {"state": "applied", "recorded": False}
    assert outcome(names, "2027-1", [record("applied")], "done") == {"state": "applied", "recorded": True}
    assert outcome(names, "2027-1", [record("done", "2027-1", "SYN-2", "합성과목")]) == {"state": "done", "recorded": True}  # 코드가 바뀐 과목은 이름으로 찾는다.
    assert outcome(names, "2027-1", [record("done", "2027-1", "SYN-2")], "applied") == {"state": "applied", "recorded": False}


def test_the_best_result_counts_when_there_are_many():
    names = {"SYN-1"}
    order = ["cancelled", "failed", "applied", "done"]
    for n in range(1, 5):
        assert outcome(names, "2027-1", [record(state) for state in order[:n]])["state"] == order[n - 1]


def test_an_earlier_record_is_not_the_result_of_a_later_plan():
    names = {"SYN-1"}
    assert outcome(names, "2027-1", [record("done", "2026-2")]) == {"state": "planned", "recorded": False}  # 재수강 계획
    for later in ("2027-1", "2027-S", "2027-2"):
        assert outcome(names, "2027-1", [record("done", later)])["recorded"]
    assert outcome(names, "2027-1", [record("done", None)])["recorded"]  # 언제인지 모르는 활동


def test_credits_of_different_kinds_are_never_mixed():
    taken = [course("2026-1"), course("2026-1", 2, "failed"), course("2026-2", 1), course("2026-2", 3, "registered")]
    rows = [row("course", "2027-1", credits=3), row("course", "2027-1", credits=2, state="done"), row("course", "2027-2", credits=3, recorded=True, state="done"), row("program", "2027-2", points=30),
            row("program", "2027-2"), row("program", "2027-2", points=40, recorded=True, state="done")]
    before = deepcopy((rows, taken))
    table = overview(rows, taken, [], [{"date": "2026-05-02", "points": 20.0}, {"date": "2027-01-10", "points": 10.0}], "2026-2", 1)
    assert [column(table, year) for year in (1, 2, 3, 4)] == [{"earned": 4, "studying": 3, "received": 30.0}, {"planned": 5, "expected": 30}, {}, {}]
    assert (rows, taken) == before


def test_a_course_taken_again_counts_in_the_year_it_was_finished():
    taken = [course("2024-1", code="SYN-A"), course("2024-2"), course("2025-1", code="syn-a")]
    table = overview([], taken, [], [], "2026-2", 3)
    assert [column(table, year).get("earned", 0) for year in (1, 2, 3)] == [3, 3, 0]


def test_activities_go_to_the_year_they_happened():
    activities = [{"type": "program", "title": "합성 특강", "term": "2026-1"}, {"type": "program", "title": "합성 상담", "term": None}, {"type": "contest", "title": "합성 공모전", "term": "2026-S"}, {"type": "club", "title": "합성 동아리", "term": None}]
    rows = [row("system", "2027-1", title="합성 제도"), row("external", "2027-1", title="합성 시험", state="done"), row("external", "2027-1", title="합성 공모전", recorded=True, state="done")]
    table = overview(rows, [course("2026-1")], activities, [], "2026-2", 1)
    assert column(table, 1) == {"earned": 3, "joined": 1, "external": [{"title": "합성 공모전", "state": "done"}]}
    assert column(table, 2) == {"system": [{"title": "합성 제도", "state": "planned"}], "external": [{"title": "합성 시험", "state": "done"}]}


def test_a_leave_does_not_move_the_year_and_later_terms_follow_this_year():
    taken = [course("2023-1"), course("2023-2"), course("2025-1"), course("2025-S"), course("2025-2"), course("2026-1"), course("2026-2")]
    assert attended(taken) == {"2023-1": 1, "2023-2": 1, "2025-1": 2, "2025-S": 2, "2025-2": 2, "2026-1": 3, "2026-2": 3}
    awards = [{"date": "2024-05-01", "points": 5}]  # 휴학한 학기에 받은 포인트는 그 앞 학년에 둔다.
    table = overview([row("course", term, credits=3) for term in ("2027-1", "2029-1", "2028-2")], taken, [], awards, "2026-2", 3)
    assert [(line["year"], line["earned"], line["planned"], line["received"]) for line in table] == [(1, 6, 0, 5), (2, 9, 0, 0), (3, 6, 0, 0), (4, 0, 3, 0), (5, 0, 3, 0), (6, 0, 3, 0)]


def test_a_history_that_starts_late_is_matched_to_the_year_i_am_in():
    table = overview([], [course("2026-1"), course("2026-2")], [], [{"date": "2025-05-01", "points": 5}, {"date": "2020-05-01", "points": 1}], "2026-2", 3)
    assert [(line["year"], line["earned"], line["received"]) for line in table] == [(1, 0, 1), (2, 0, 5), (3, 6, 0), (4, 0, 0)]
    table = overview([row("course", "2026-1", credits=3)], [], [], [], "2026-2", 3)  # 이력이 없으면 지금 학년에서 해를 센다.
    assert [line["planned"] for line in table] == [0, 0, 3, 0]


def test_without_my_year_there_is_no_table():
    assert overview([row("course", "2027-1", credits=3)], [course("2026-1")], [], [], "2026-2", None) == []
    assert overview([], [], [], [], None, 1) == []


def test_a_course_i_could_not_take_is_not_a_planned_credit():
    rows = [row("course", "2027-1", credits=3), row("course", "2027-1", credits=2, state="failed"), row("course", "2027-1", credits=1, state="cancelled"), row("course", "2027-1", credits=3, state="applied")]
    assert column(overview(rows, [course("2026-1")], [], [], "2026-2", 1), 2) == {"planned": 6}
