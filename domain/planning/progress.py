"""로드맵의 진행 상황을 세는 규칙. 계획한 것을 이력과 학생의 표시에 견주어 어디까지 했는지만 본다. 졸업에 인정되는지는 판단하지 않는다.

입력을 바꾸지 않는 순수 함수다.
"""
from .portfolio import _order, attended, finished

MARKS = ("planned", "applied", "done")  # 학생이 고르는 표시: 계획만 함, 신청했거나 하는 중, 마침
_RESULTS = ("done", "applied", "failed", "cancelled")  # 기록이 여럿이면 앞의 것을 결과로 본다


def term_on(date):
    """그날이 속한 정규학기. 3월부터 8월까지는 1학기, 9월부터 이듬해 2월까지는 2학기로 본다."""
    year, month = int(date[:4]), int(date[5:7])
    return f"{year}-1" if 3 <= month <= 8 else f"{year - (month < 3)}-2"


def outcome(names, term, records, mark=None):
    """계획한 과목이나 활동이 어디까지 됐는지 {"state", "recorded"}. 이력에 기록이 있으면 그것이 결과이고, 없으면 학생의 표시를 쓴다.

    records는 [{"names", "term", "state"}]이고 names는 견줄 과목코드와 이름이다. 계획보다 앞선 학기의 기록은 재수강이나 다시 하려는 계획일 수 있어
    결과로 보지 않는다. 언제인지 모르는 기록은 결과로 본다.
    """
    found = {r["state"] for r in records if names & r["names"] and (r["term"] is None or _order(r["term"]) >= _order(term))}
    state = next((state for state in _RESULTS if state in found), None)
    return {"state": state or mark or "planned", "recorded": state is not None}


def _school_year(courses, now, year):
    """학기를 학년으로 바꾸는 함수. 지난 학기는 다닌 학기를 세고(휴학한 학기는 앞 학기의 학년), 앞으로의 학기와 이력보다 앞선 학기는 지금 학년에서 해를 센다.

    편입했거나 몇 학기만 적은 이력은 지금 학기의 학년에 맞춰 민다.
    """
    seen = attended(courses)
    shift = year - seen[now] if now in seen else 0

    def of(term):
        before = [value for known, value in seen.items() if _order(known) <= _order(term)]
        if _order(term) > _order(now) or not before:
            return max(1, year + int(term[:4]) - int(now[:4]))
        return before[-1] + shift
    return of


def overview(rows, courses, activities, awards, now, year):
    """학년마다 모은 학점, 비교과 포인트, 학사제도, 교외 활동. 이수한 것, 하고 있는 것, 계획한 것을 섞지 않고 따로 더한다.

    rows는 outcome을 더한 계획의 항목이다. 이력에 결과가 있는 항목은 이력 쪽에서만 센다. 지금 학년을 모르면 비어 있다.
    """
    if not (now and year):
        return []
    of, table = _school_year(courses, now, year), {}

    def column(grade):
        return table.setdefault(grade, {"year": grade, "earned": 0, "studying": 0, "planned": 0, "received": 0, "expected": 0, "joined": 0, "system": [], "external": []})

    def cell(term):
        return column(of(term))

    for grade in range(1, 5):
        column(grade)
    for course in finished(courses):
        cell(course["term"])["earned"] += course["credits"]
    for course in courses:
        if course["status"] == "registered":
            cell(course["term"])["studying"] += course["credits"]
    for award in awards:
        cell(term_on(award["date"]))["received"] += award["points"]
    for activity in activities:
        if activity["term"] and activity["type"] == "program":
            cell(activity["term"])["joined"] += 1
        elif activity["term"]:
            cell(activity["term"])["external"].append({"title": activity["title"], "state": "done"})
    for row in rows:
        if row["recorded"]:
            continue
        if row["kind"] == "course":
            cell(row["term"])["planned"] += row["credits"]
        elif row["kind"] == "program":
            cell(row["term"])["expected"] += row["points"] or 0
        else:
            cell(row["term"])[row["kind"]].append({"title": row["title"], "state": row["state"]})
    return [table[grade] for grade in sorted(table)]
