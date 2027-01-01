"""낱말이 글에 나오는지 찾는 규칙. 글은 모두 합성이다."""
import pytest

from domain.planning.mentions import mention


@pytest.mark.parametrize("text, word, found", [
    ("가상 UI/UX 이론", "ui", "UI"), ("가상 UXD", "ux", "UX"), ("SW개론", "sw", "SW"), ("AI를 배운다", "ai", "AI"),
    ("How to build it", "ui", None), ("This course aims to train", "ai", None), ("Linux 기초", "ux", None), ("Requirements, then UI", "ui", "UI"),
    ("인공지능 개론", "인공지능", "인공지능"), ("개론", "인공지능", None), ("", "ai", None),
    ("가상 캡스톤디자인", "디자인", None), ("가상 캡스톤 디자인", "디자인", None), ("디자인 캡스톤디자인", "디자인", "디자인"), ("가상 캡스톤디자인", "캡스톤디자인", "캡스톤디자인"),
])
def test_a_word_is_found_as_it_is_written_but_not_inside_another_word(text, word, found):
    assert mention(text, word) == found
