"""Private catalog handoff, exercised only with synthetic inputs."""
import pytest

from tools.planning.export_catalog import build, SYLLABUS


def section(group="A", title="발표", objective="발표 연습"):
    plan = "20262SYN" + group
    return {"과목코드": "SYN", "분반": group, "계획서ID": plan, "학기": "2026-2",
            "과목명": title, "학점": "3", "출처": SYLLABUS + plan, "수업목표": objective,
            "확인시각": "2026-12-20T12:00:00+09:00"}


def entry(row, track="V021", category="전선"):
    return {"kwamokcode": row["과목코드"], "bunban": row["분반"], "plan": row["계획서ID"],
            "kwamokname": row["과목명"], "hakjum": row["학점"], "planurl": row["출처"],
            "tcd": track, "isugubun": category, "prof": "DO-NOT-EXPORT"}


def test_section_objectives_allocations_and_order():
    a, z = section(), section("Z", "발표(상상더학기)", "")
    table = [entry(a), entry(a), entry(a, "OLD"), entry(z, category="교필")]
    data, skipped = build([z, a], table, {"V021"})
    assert data == build([a, z], table[::-1], {"V021"})[0]
    assert data["sourceStatus"] == "needs_review" and skipped == {"전선": 1}
    normal, special = data["offerings"]
    assert normal["title"] == special["title"] == "발표"
    assert normal["objective"] == "발표 연습" and special["objective"] is None
    assert normal["allocations"] == [{"category": "major_elective", "trackCode": "V021"}]
    assert special["allocations"] == [{"category": "liberal_required", "trackCode": None}]
    assert "DO-NOT-EXPORT" not in str(data)


@pytest.mark.parametrize("change", [{"학기": "2027-1"}, {"과목명": "다른 과목"}, {"학점": "2"},
                                    {"출처": "https://example.org/"}, {"수업목표": "a@example.org"}])
def test_mismatches_and_contact_details_abort_export(change):
    row = section()
    with pytest.raises(ValueError):
        build([{**row, **change}], [entry(row)], {"V021"})


def test_rejects_unpaired_duplicate_or_conflicting_rows():
    a, b = section(), section("B", "별개 수업")
    for index in ([a], [a, a], [a, b]):
        with pytest.raises(ValueError):
            build(index, [entry(a), entry(b)], {"V021"})
