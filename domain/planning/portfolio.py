"""포트폴리오에 싣는 이수 결과를 세는 규칙. 이수한 과목만 세고, 기록에 없는 능력이나 성과를 만들지 않는다. 입력을 바꾸지 않는 순수 함수다."""
from .reflections import course_ways

SKILLS = ("presentation", "collaboration", "writing", "research", "portfolio")
_ORDER = "1S2W"


def group(category):
    """이수구분을 전공, 교양, 그 밖으로 묶는다. 일반선택과 이수구분을 모르는 과목은 그 밖이다."""
    kind = (category or "").split("_")[0]
    return {"major": "major", "liberal": "general"}.get(kind, "other")


def _order(term):
    return term[:4], _ORDER.index(term[5])


def finished(courses):
    """이수한 과목을 들은 순서로. 같은 과목을 다시 들었으면 마지막에 이수한 것만 남긴다."""
    last = {c["courseCode"].upper(): c for c in sorted(courses, key=lambda c: _order(c["term"])) if c["status"] == "completed"}
    return sorted(last.values(), key=lambda c: (_order(c["term"]), c["title"]))


def attended(courses):
    """다닌 학기마다의 학년 {학기: 학년}. 다닌 정규학기를 두 학기씩 세고, 계절학기는 바로 앞 정규학기의 학년이다. 모두 취소한 학기는 다닌 학기로 세지 않는다."""
    years, regular = {}, 0
    for term in sorted({c["term"] for c in courses if c["status"] != "cancelled"}, key=_order):
        regular += term[5] in "12"
        years[term] = max(1, (regular + 1) // 2)
    return years


def terms(courses):
    """이수한 과목이 있는 학기마다의 학점 [{"term", "year", "major", "general", "other"}]."""
    rows, done = [], finished(courses)
    for term, year in attended(courses).items():
        row = {"term": term, "year": year, "major": 0, "general": 0, "other": 0}
        for course in (c for c in done if c["term"] == term):
            row[group(course["category"])] += course["credits"]
        if row["major"] + row["general"] + row["other"]:
            rows.append(row)
    return rows


def skills(courses, activities):
    """역량마다 그것을 다룬 과목과 활동 [{"skill", "courses": [{"title", "basis"}], "activities": [이름]}]. 근거가 없는 역량은 넣지 않는다.

    과목은 {"title", "tags", "evaluation"}이고 근거는 수업목표나 강의계획서의 평가 비율이다. 활동은 학생이 '활용 경험'으로 고른 역량만 쓴다.
    """
    ways = [(c["title"], course_ways(c["tags"], c["evaluation"])) for c in courses]
    rows = [{"skill": skill, "courses": [{"title": title, "basis": found[skill]} for title, found in ways if skill in found],
             "activities": [a["title"] for a in activities if a["skill"] == skill and a["level"] == "demonstrated"]} for skill in SKILLS]
    return [row for row in rows if row["courses"] or row["activities"]]
