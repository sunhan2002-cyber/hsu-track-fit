"""진로 검사의 문항 자료와 순서. 진로 이름은 학교가 공개한 트랙 안내의 것이고, 순서를 확인하는 문항과 트랙은 합성이다."""
from copy import deepcopy

import pytest

from domain.planning import PlanningError
from domain.planning.interests import MIN_LIKED, load_items, matching_tracks
from domain.planning.tracks import load_facts

ITEMS, TRACKS = load_items()["items"], load_facts()["tracks"]


def item(name, *names):
    return {"id": name, "text": f"합성 {name}", "interest": name, "names": list(names)}


def track(code, *jobs, skills=()):
    return {"code": code, "name": f"합성 {code}", "jobs": list(jobs), "skills": list(skills)}


def found(liked, disliked=(), *, tracks, items=(item("a", "가", "나"), item("b", "다", "가"), item("c", "라"), item("d", "마"), item("e"))):
    return [(row["track"]["code"], row["total"], "".join(row["liked"]), "".join(row["disliked"]), "".join(row["items"]))
            for row in matching_tracks(liked, disliked, items, tracks)]


# --- 자료 ---

def test_every_statement_uses_official_names_and_can_be_saved_as_an_interest():
    official = {name for row in TRACKS for name in row["jobs"] + row["skills"]}
    for row in ITEMS:
        assert row["names"] and len(set(row["names"])) == len(row["names"]) and set(row["names"]) <= official, row["id"]
        assert row["text"] and "," not in row["interest"] and len(row["interest"]) <= 100  # 관심 분야는 쉼표로 나누어 적는다.
    for key in ("id", "text", "interest"):
        assert len({row[key] for row in ITEMS}) == len(ITEMS)
    assert load_items()["official"]["url"].startswith("https://www.work24.go.kr/")


def test_every_official_job_belongs_to_a_statement():
    linked = {name for row in ITEMS for name in row["names"]}
    assert {job for row in TRACKS for job in row["jobs"]} - linked == set()  # 트랙 안내를 새로 옮기면 빠진 진로가 여기서 드러난다.


@pytest.mark.parametrize("code", [row["code"] for row in TRACKS if row["jobs"]])
def test_every_track_comes_up_for_someone_who_likes_its_work(code):
    names = {name for row in TRACKS if row["code"] == code for name in row["jobs"] + row["skills"]}
    likes = sorted(ITEMS, key=lambda row: (-len(names & set(row["names"])), row["id"]))[:MIN_LIKED]
    assert code in [row["track"]["code"] for row in matching_tracks([row["id"] for row in likes])][:6]


# --- 순서 ---

def test_a_job_that_several_likes_lead_to_counts_each_time():
    """'가'는 a와 b 모두와 이어진다. 비율이 같으면 이어진 이름이 많은 트랙, 그다음은 코드 순서다."""
    tracks = [track("D", "나", "다"), track("C", "다", "나"), track("B", "가", "나", "다", "라"), track("A", "마", "다"), track("F", "가", "없는 이름"), track("E", "라")]
    assert found("abe", tracks=tracks) == [("F", 1, "가", "", "ab"), ("B", 4, "가나다", "", "ab"), ("C", 2, "다나", "", "ab"), ("D", 2, "나다", "", "ab"), ("A", 2, "다", "", "b")]


def test_work_i_dislike_lowers_a_track_and_drops_it_when_nothing_is_left():
    tracks = [track("A", "가", "라"), track("B", "가", "나", "라"), track("C", "나", "라", "마"), track("D", "가", "나")]
    assert found("abe", "c", tracks=tracks) == [("D", 2, "가나", "", "ab"), ("B", 3, "가나", "라", "ab"), ("A", 2, "가", "라", "ab")]
    assert [row[0] for row in found("abe", tracks=tracks)] == ["D", "B", "A", "C"]  # 별로인 일이 없으면 C도 남는다.
    assert [found("cde", bad, tracks=[track("A", "가", "라", "마")]) for bad in ("a", "ab")] == [[("A", 3, "라마", "가", "cd")], []]


def test_a_name_shared_by_two_statements_follows_the_one_i_like():
    assert found("ace", "b", tracks=[track("A", "가", "다", "나", "라")]) == [("A", 4, "가나라", "다", "ac")]


def test_skills_count_like_jobs_and_a_repeated_name_counts_once():
    assert found("abc", tracks=[track("A", "가", "가", "라", skills=("나", "가", "마"))]) == [("A", 4, "가라나", "", "abc")]


def test_the_answers_and_the_data_are_left_as_they_were():
    items, tracks = [item("a", "가"), item("b"), item("c")], [track("A", "가")]
    before = deepcopy((items, tracks))
    matching_tracks(["a", "b", "c", "a"], [], items, tracks)
    assert (items, tracks) == before


@pytest.mark.parametrize("liked, disliked, code", [("ab", "", "TOO_FEW_LIKED"), ("aab", "", "TOO_FEW_LIKED"), ("abz", "", "UNKNOWN_ITEM"), ("abc", "z", "UNKNOWN_ITEM"), ("abc", "c", "BOTH_ANSWERS")])
def test_answers_that_make_no_sense_are_refused(liked, disliked, code):
    with pytest.raises(PlanningError) as error:
        found(liked, disliked, tracks=[track("A", "가")])
    assert error.value.code == code
