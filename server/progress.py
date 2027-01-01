"""로드맵 현황(OT의 '학기 중 모니터링'). 대표 계획에 담은 것을 이력과 학생의 표시에 견주어 어디까지 했는지 보여 준다.

표시는 학점이나 포인트를 세는 데 쓰지 않는다. 이수한 학점은 이력으로, 받은 포인트는 학교의 비교과 기록으로만 센다.
"""
from domain.planning import progress as rules

from . import course_facts, db, graduation, roadmaps, sessions
from .errors import ApiError, not_found

_RECORDED = {"completed": "done", "registered": "applied", "failed": "failed", "cancelled": "cancelled"}


class _Board:
    """한 학생의 대표 계획과 그것에 견줄 이력. 한 번만 읽어 두고, 표시를 고친 뒤에는 상태만 다시 붙인다."""

    def __init__(self, conn, scope):
        self.conn, self.scope, self.case = conn, scope, graduation.Case(conn, scope)
        self.plan = roadmaps.main(conn, scope) or {"items": [], "activities": []}
        self.points = self.case.school.get("points")
        self.awards = [award for award in (self.points or {}).get("awards") or () if award["date"]]
        given = {award["url"]: rules.term_on(award["date"]) for award in self.awards}  # 학교의 비교과 기록에는 학기가 없어 포인트를 받은 날로 채운다.
        self.activities = [{**a, "term": a["term"] or given.get(a["url"])} for a in self.case.mine["activities"]]

    def rows(self):
        """계획한 과목과 활동에 어디까지 했는지를 붙인다. 졸업 후 계획은 학기가 없어 뺀다."""
        plain, case = course_facts.plain, self.case
        marks = {(m["term"], m["kind"], m["subject"]): m["state"] for m in self.conn.execute(
            "SELECT * FROM plan_marks WHERE owner_id = ? AND student_id = ?", (self.scope.owner_id, self.scope.student_id))}
        taken = [{"names": {c["courseCode"].upper(), plain(c["title"])}, "term": c["term"], "state": _RECORDED[c["status"]]} for c in case.mine["courses"]]
        joined = {"program": [], "external": [], "system": []}
        for activity in self.activities:
            joined["program" if activity["type"] == "program" else "external"].append({"names": {plain(activity["title"])}, "term": activity["term"], "state": "done"})
        rows = []
        for item in self.plan["items"]:
            course, code = case.courses[item["courseId"]], item["courseId"].upper()
            mark = marks.get((item["term"], "course", code)) or _RECORDED.get(item["status"])
            rows.append({"key": item["itemId"], "kind": "course", "subject": code, "term": item["term"], "title": course["title"], "credits": course["credits"],
                         "category": case.allocation(course)[0], "points": None, **rules.outcome({code, plain(course["title"])}, item["term"], taken, mark)})
        for activity in self.plan["activities"]:
            kind, term, name = activity["kind"], activity["term"], plain(activity["title"])
            if kind != "after":
                rows.append({"key": activity["activityId"], "kind": kind, "subject": name, "term": term, "title": activity["title"], "credits": None, "category": None,
                             "points": activity["points"], **rules.outcome({name}, term, joined[kind], marks.get((term, kind, name)))})
        return rows

    def view(self, on):
        rows, plan, student = self.rows(), self.plan, self.case.student
        return {"studentId": self.scope.student_id, "plan": {key: plan[key] for key in ("roadmapId", "name", "version")} if "roadmapId" in plan else None,
                "currentTerm": rules.term_on(on), "done": sum(row["state"] == "done" for row in rows), "total": len(rows),
                "terms": [{"term": term, "rows": [row for row in rows if row["term"] == term]} for term in sorted({row["term"] for row in rows})],
                "years": rules.overview(rows, self.case.mine["courses"], self.activities, self.awards, student.get("term"), student.get("year")),
                "pointsChecked": self.points is not None,
                "after": sorted(({"term": a["term"], "title": a["title"]} for a in plan["activities"] if a["kind"] == "after"), key=lambda row: row["term"])}


def view(conn, scope, on):
    return _Board(conn, scope).view(on)


def mark(conn, scope, change, on, now):
    """계획한 것 하나를 어디까지 했는지 표시한다. 이력에 결과가 있으면 표시하지 않는다."""
    sessions.expect_student(scope, change["studentId"])
    board = _Board(conn, scope)
    with db.transaction(conn):
        row = next((row for row in board.rows() if row["key"] == change["key"]), None)
        if row is None:
            raise not_found("PLAN_ITEM")
        if row["recorded"]:
            raise ApiError(409, "RESULT_RECORDED", "내 이력에 결과가 있는 항목입니다. 내 이력에서 고치세요.")
        conn.execute("INSERT INTO plan_marks VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner_id, student_id, term, kind, subject) DO UPDATE SET "
                     "state = excluded.state, updated_at = excluded.updated_at",
                     (scope.owner_id, scope.student_id, row["term"], row["kind"], row["subject"], change["state"], db.iso(now)))
    return board.view(on)
