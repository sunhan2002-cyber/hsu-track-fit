"""과목 소감을 추천 근거로 바꾸는 규칙. 과목과 소감은 모두 합성이다."""
from copy import deepcopy

import pytest

from domain.planning.reflections import WAYS, course_ways, gather, notes, stems


def told(title, feeling="neutral", liked=(), disliked=(), words=()):
    return {"title": title, "feeling": feeling, "liked": list(liked), "disliked": list(disliked), "words": dict(words) if isinstance(words, dict) else {word: word for word in words}}


def share(**parts):
    return {"attendance": 0, "midterm": 0, "final": 0, "assignment": 0, "presentation": 0, "attitude": 0, **parts}


def course(title="가상과목", objective=None, tags=(), evaluation=None):
    return {"title": title, "objective": objective, "tags": list(tags), "evaluation": evaluation}


def texts(found):
    return [(note["weight"], note["text"]) for note in found]


@pytest.mark.parametrize("title, found", [
    ("데이터베이스설계", ["데이터베이스"]), ("데이터베이스 실습(캡스톤)", ["데이터베이스"]), ("심리학으로 세상 읽기", ["심리"]), ("자료구조 및 알고리즘", ["자료구조", "알고리즘"]),
    ("캡스톤디자인", []), ("기초 프로젝트 실습", []), ("AI 활용", []), ("Web Programming", ["web", "programming"]), ("수학", ["수학"]),
])
def test_only_words_that_name_a_field_are_kept(title, found):
    assert stems(title) == found


@pytest.mark.parametrize("evaluation, found", [
    (share(midterm=30, final=40), {"exam": "70%"}), (share(midterm=30, final=39), {}), (share(assignment=20, presentation=10), {"assignment": "20%", "presentation": "10%"}),
    (share(assignment=19, presentation=9), {}), (None, {}),
])
def test_ways_come_from_the_shares_in_the_syllabus(evaluation, found):
    assert course_ways([], evaluation) == found


def test_objectives_name_a_way_and_a_listed_share_says_more():
    assert course_ways(["presentation", "research"], None) == {"presentation": "수업목표", "research": "수업목표"}
    assert course_ways(["presentation"], share(presentation=30)) == {"presentation": "30%"}


def test_opposite_reflections_on_the_same_way_cancel_out():
    felt = gather([told("가", liked=["exam", "presentation"]), told("나", disliked=["exam"]), told("다", liked=["presentation"]), told("라", disliked=["presentation"])])
    assert felt["ways"] == {"presentation": (1, ["가", "다"])}  # 더 많은 쪽의 과목만 이유로 적는다.
    assert gather([told("가상통계", "good"), told("가상통계 실습", "bad")])["names"] == {}
    assert gather([told("가상통계", "neutral")]) == {"ways": {}, "names": {}, "words": {}}


def test_notes_say_which_reflection_moves_the_course_and_how_far():
    felt = gather([told("데이터베이스", "good", ["assignment"], ["exam"], ["머신러닝", "ai"]), told("가상물리", "bad")])
    found = notes(course("AI 데이터베이스설계", "머신러닝을 배운다.", evaluation=share(midterm=40, final=40, assignment=20)), felt)
    assert texts(found) == [
        (2, "더 배우고 싶은 'AI'(과목 이름)"), (-1, "'데이터베이스'에서 힘들었던 시험(80%)"), (1, "'데이터베이스'에서 잘 맞은 과제(20%)"), (1, "잘 맞은 '데이터베이스'와 이어지는 과목")]
    assert texts(notes(course("통계", "Ai와 머신러닝을 배운다."), felt)) == [(1, "더 배우고 싶은 '머신러닝'(수업목표)")]
    assert texts(notes(course("가상물리실험"), felt)) == [(-1, "맞지 않았던 '가상물리'와 비슷한 과목")]
    assert notes(course("통계", "통계를 배운다.", ["presentation"]), felt) == []


def test_a_near_word_is_looked_for_in_titles_only_and_says_what_the_student_wrote():
    felt = gather([told("가", words={"디자인": "디자인", "ux": "디자인", "시각": "디자인"}), told("나", words={"시각": "시각"})])
    assert felt["words"] == {"디자인": "디자인", "ux": "디자인", "시각": "시각"}  # 다른 과목에 직접 적었으면 적은 낱말이다.
    near = gather([told("가", words={"디자인": "디자인", "ux": "디자인", "시각": "디자인"})])
    assert texts(notes(course("UX 리서치"), near)) == [(1, "더 배우고 싶은 '디자인'과 가까운 'UX'(과목 이름)")]
    assert notes(course("통계", "시각화와 UX를 다룬다."), near) == []
    assert texts(notes(course("UX 리서치", "디자인을 배운다."), near)) == [(1, "더 배우고 싶은 '디자인'(수업목표)")]
    assert notes(course("통계 캡스톤디자인", "캡스톤 디자인으로 통계를 다룬다."), near) == []



def test_several_courses_are_named_once_and_nothing_is_changed():
    reflections = [told("자료구조 및 알고리즘", "good", ["presentation"]), told("알고리즘", "good", ["presentation"])]
    before = deepcopy(reflections)
    found = notes(course("자료구조와 알고리즘 심화", tags=["presentation"]), gather(reflections))
    assert texts(found) == [(1, "'자료구조 및 알고리즘' 외 1과목에서 잘 맞은 발표(수업목표)"), (1, "잘 맞은 '자료구조 및 알고리즘'과 이어지는 과목")]
    assert reflections == before


def test_short_names_match_only_at_the_start_of_a_word():
    felt = gather([told("경제학", "good")])
    assert notes(course("경제수학"), felt) and not notes(course("가정경제"), felt)
    assert notes(course("생활속의 빅데이터"), gather([told("데이터 분석", "bad")]))  # 세 글자가 넘으면 낱말 안에서도 찾는다.
    assert notes(course("Smart 기기"), gather([told("Art 이론", "good")])) == []  # 다른 영어 단어의 일부는 같은 분야가 아니다.


def test_every_way_has_a_korean_name():
    assert set(WAYS) == {"presentation", "collaboration", "writing", "research", "portfolio", "assignment", "exam"}
