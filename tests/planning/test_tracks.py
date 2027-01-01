"""트랙 조합의 선택 조건과 학점 나누기. 조건은 공식 안내에서 옮긴 자료 파일 그대로 쓰고, 학점 계산의 과목은 모두 합성이다."""
import pytest

from domain.planning.engine import PlanningError
from domain.planning.tracks import AREAS, check_pair, combine, home_of, load_facts, minimums

FACTS = load_facts()
TRACKS = FACTS["byCode"]
PAIR = ("V021", "V022")
NEEDED = {"total": 39.0, "basic": 3.0, "required": 15.0, "elective": 21.0}


def ids(result, level=None):
    return [check["id"] for check in result["checks"] if level in (None, check["level"])]


def row(code, category=None, *, credits=3.0, status="completed", track=None, **tracks):
    return {"code": code, "title": f"합성 {code}", "credits": credits, "status": status, "category": category, "trackCode": track, "tracks": tracks}


def amounts(result, code):
    return {area["area"]: (area["completed"], area["planned"]) for area in result["tracks"][code]["areas"]}


# --- 자료 ---

def test_the_fact_file_is_consistent_and_names_its_sources():
    assert len(FACTS["tracks"]) == len(TRACKS) == 56
    for track in FACTS["tracks"]:
        assert track["name"] and track["college"] and track["unit"] and set(track["times"]) <= {"day", "evening"} and track["times"]
        for url in filter(None, (track["introUrl"], track["curriculumUrl"])):
            assert url.startswith("https://www.hansung.ac.kr/") and "//" not in url[8:]
        assert (track["curriculum"] == "none") == (not track["courses"])
        assert {course[3] for course in track["courses"]} <= {*AREAS, None}
        assert len({course[0] for course in track["courses"] if course[0]}) == len([course for course in track["courses"] if course[0]])
    for rule in [*FACTS["rules"], *(FACTS[name] for name in ("unitRule", "timeRule", "changeRule", "motherRule", "convertRule", "sharedRule"))]:
        assert FACTS["sources"][rule["source"]]["url"].startswith("https://www.hansung.ac.kr/")
        assert set(rule.get("tracks", ())) <= set(TRACKS)
    assert {*FACTS["motherTracks"], *(code for codes in FACTS["motherTracks"].values() for code in codes)} <= set(TRACKS)


def test_minimums_come_from_the_graduation_rules():
    assert minimums(2024) == minimums(None) == NEEDED
    assert minimums(2016) == {"total": 39.0}  # 구분별 기준이 없던 학번은 합계만 안다


# --- 선택 조건 ---

def test_a_pair_without_listed_conditions_is_open():
    result = check_pair(*PAIR, cohort=2022)
    assert (result["status"], result["kind"], ids(result)) == ("open", "same_college", [])
    assert check_pair("V021", "R01G")["kind"] == "fusion"


@pytest.mark.parametrize("pair, rule", [
    (("V021", "V021"), "SAME_TRACK"), (("Y070", "V021"), "STARTUP_SECOND_ONLY"), (("V021", "Y011"), "SELF_DESIGNED_FIRST_ONLY"), (("V021", "O060"), "GLOBAL_COLLEGE_ONLY"),
])
def test_pairs_the_notice_rules_out_are_blocked(pair, rule):
    result = check_pair(*pair)
    assert result["status"] == "blocked" and rule in ids(result, "blocked")
    assert all(check["message"] and check["sourceUrl"].startswith("https://") for check in result["checks"])


def test_startup_track_is_allowed_only_as_the_second_track():
    assert "STARTUP_SECOND_ONLY" not in ids(check_pair("V021", "Y070"))


def test_global_college_students_cannot_pair_a_department_with_its_mother_track():
    inside = check_pair("O020", "O030", college="글로벌인재대학")
    assert "GLOBAL_COLLEGE_ONLY" not in ids(inside) and "MOTHER_TRACK" not in ids(inside)
    for pair in (("O020", "P013"), ("P013", "O020")):  # 순서를 바꿔도 같다
        assert "MOTHER_TRACK" in ids(check_pair(*pair, college="글로벌인재대학"), "blocked")


def test_grade_condition_starts_with_the_2023_cohort_and_reads_the_transcript():
    assert "CSE_WEB_GRADE" not in ids(check_pair("V021", "V024", cohort=2022))
    unknown = check_pair("V021", "V024", cohort=2024)
    assert unknown["status"] == "conditional" and "CSE_WEB_GRADE" in ids(unknown, "condition")
    met = check_pair("R01G", "V024", cohort=2024, grades={"CTE0002": "B0"})
    assert "CSE_WEB_GRADE" in ids(met, "met") and met["status"] == "open"
    short = check_pair("R01G", "V024", cohort=2024, grades={"CTE0002": "C+"})
    assert "맞지 않습니다" in next(c["message"] for c in short["checks"] if c["id"] == "CSE_WEB_GRADE") and short["status"] == "conditional"


def test_conditions_for_choosing_do_not_apply_to_tracks_already_held():
    held = ("V024", "V021")
    assert ids(check_pair(*held, held=held, cohort=2024)) == []
    changed = check_pair("V024", "Y030", held=held, cohort=2024)
    assert ids(changed, "condition") == ["CREATIVE_QUOTA"] and "AI응용학과는 주간 14명, 야간 9명입니다." in changed["checks"][0]["message"]
    assert ids(changed, "info") == ["CHANGE_WINDOW"]


def test_primary_track_outside_my_unit_needs_a_transfer():
    held = ("V021", "V022")
    assert home_of(held) == "IT공과대학" and home_of(()) is None
    assert "PRIMARY_UNIT" in ids(check_pair("R01G", "V021", held=held), "condition")
    assert "PRIMARY_UNIT" not in ids(check_pair("V024", "R01G", held=held))
    assert "PRIMARY_UNIT" in ids(check_pair("R01G", "V021", college="IT공과대학"), "condition")  # 트랙을 고르기 전에는 단과대학으로 본다
    assert "PRIMARY_UNIT" not in ids(check_pair("R01G", "V021"))  # 소속을 모르면 말하지 않는다


def test_day_or_evening_only_tracks_are_pointed_out():
    message = next(c["message"] for c in check_pair("V021", "T029")["checks"] if c["id"] == "TIME_OF_DAY")
    assert message.startswith("게임그래픽디자인트랙은 야간에만 있습니다.")


def test_unknown_tracks_are_refused():
    with pytest.raises(PlanningError):
        check_pair("V021", "Z999")


# --- 학점 나누기 ---

def test_a_course_counts_for_one_track_and_goes_where_credits_are_shorter():
    rows = [row("A", track="V021", category="major_elective", credits=21.0), row("B", V021="major_elective", V022="major_elective")]
    result = combine(rows, PAIR, NEEDED)
    assert result["placed"] == {"A": "V021", "B": "V022"} and result["shared"] == [{"code": "B", "title": "합성 B", "countedFor": "V022"}]
    assert amounts(result, "V022")["elective"] == (3.0, 0.0)
    assert sum(track["completed"] for track in result["tracks"].values()) == 24.0


def test_the_track_written_in_the_record_wins_only_while_it_is_in_the_pair():
    course = row("A", track="V022", category="major_required", V021="major_elective", V022="major_required", V024="major_elective")
    assert amounts(combine([course], PAIR, NEEDED), "V022")["required"] == (3.0, 0.0)
    elsewhere = combine([course], ("V021", "R01G"), NEEDED)
    assert amounts(elsewhere, "V021")["elective"] == (3.0, 0.0)  # 그 트랙의 이수구분으로 다시 센다


def test_a_written_category_picks_the_track_that_lists_it():
    course = row("A", category="major_required", V021="major_elective", V022="major_required")
    assert combine([course], PAIR, NEEDED)["placed"] == {"A": "V022"}
    assert combine([{**course, "category": "major_basic"}], PAIR, NEEDED)["shared"]  # 어느 쪽에도 없는 구분이면 목록을 따른다


def test_courses_of_neither_track_are_left_outside():
    rows = [row("A", track="V024", category="major_required", V024="major_required"), row("B", category="liberal_required")]
    result = combine(rows, PAIR, NEEDED)
    assert (result["placed"], result["outside"]) == ({}, ["A"])
    assert all(track["remaining"] == 39.0 for track in result["tracks"].values())


def test_completed_plans_and_repeats_are_counted_once():
    rows = [row("A", status="planned", V021="major_required"), row("a", V021="major_required"), row("B", status="registered", V021="major_required"),
            row("C", status="failed", V021="major_required")]
    progress = combine(rows, PAIR, NEEDED)["tracks"]["V021"]
    assert (progress["completed"], progress["planned"], progress["remaining"], progress["afterPlan"]) == (3.0, 3.0, 36.0, 33.0)


def test_extra_credits_in_one_area_do_not_fill_another():
    progress = combine([row("A", credits=30.0, V021="major_elective")], PAIR, NEEDED)["tracks"]["V021"]
    assert progress["remaining"] == 18.0  # 전공기초 3과 전공필수 15는 그대로 남는다
    assert combine([row("A", credits=30.0, V021="major_elective")], PAIR, {"total": 39.0})["tracks"]["V021"]["remaining"] == 9.0


def test_inputs_are_not_changed_and_the_pair_must_differ():
    rows = [row("A", V021="major_elective", V022="major_elective")]
    before = [dict(r) for r in rows]
    combine(rows, PAIR, NEEDED)
    assert rows == before
    with pytest.raises(PlanningError):
        combine(rows, ("V021", "V021"), NEEDED)
