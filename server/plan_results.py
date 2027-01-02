"""계획한 과목이 실제로 어떻게 됐는지. 이력에 기록이 있으면 그것이 결과이고, 없으면 학생이 로드맵 현황에 남긴 표시다.

신청하지 못했거나 취소한 과목은 계획에는 남아 있지만 학점에 세지 않는다. 저장된 계획은 바꾸지 않는다.
"""
from domain.planning import progress as rules
from domain.planning.fixes import MISSED

from . import course_facts

RECORDED = {"completed": "done", "registered": "applied", "failed": "failed", "cancelled": "cancelled"}


def marks(conn, scope):
    """학생이 남긴 표시 {(학기, 종류, 과목코드나 활동 이름): 상태}."""
    return {(row["term"], row["kind"], row["subject"]): row["state"] for row in conn.execute(
        "SELECT * FROM plan_marks WHERE owner_id = ? AND student_id = ?", (scope.owner_id, scope.student_id))}


class Results:
    def __init__(self, marks, taken):
        self.marks = marks
        self.taken = [{"names": {c["courseCode"].upper(), course_facts.plain(c["title"])}, "term": c["term"], "state": RECORDED[c["status"]]} for c in taken]
        self._any = any(state in MISSED for state in (*marks.values(), *(row["state"] for row in self.taken)))

    def course(self, item, title):
        """계획한 과목 하나의 {"state", "recorded"}."""
        code = item["courseId"].upper()
        mark = self.marks.get((item["term"], "course", code)) or RECORDED.get(item["status"])
        return rules.outcome({code, course_facts.plain(title)}, item["term"], self.taken, mark)

    def applied(self, plan, courses):
        """듣지 못한 과목의 상태를 failed나 cancelled로 바꾼 계획. 그 밖의 과목은 계획한 그대로 둔다."""
        if not (plan and self._any):
            return plan
        items = []
        for item in plan["items"]:
            result = self.course(item, courses[item["courseId"]]["title"])
            items.append({**item, "status": result["state"], "recorded": result["recorded"]} if result["state"] in MISSED else item)
        return {**plan, "items": items}

    def missed_terms(self, course_id):
        """이 과목을 신청하지 못했거나 취소했다고 표시한 학기. 수정안이 같은 학기를 다시 권하지 않게 한다."""
        return {term for (term, kind, subject), state in self.marks.items() if kind == "course" and subject == course_id.upper() and state in MISSED}
