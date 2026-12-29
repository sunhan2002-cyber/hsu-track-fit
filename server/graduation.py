"""졸업 점검(W2-JG-03). 서버가 확인한 자료만 골라 선한 도메인에 넘긴다. 졸업 규칙은 여기서 계산하지 않는다."""
from domain.planning.graduation import evaluate_student_graduation

from . import catalog, history, roadmaps, sessions

PROFILE = ("cohortYear", "collegeId", "programPath", "admissionType", "exceptionStatus", "graduationMonth",
           "primaryTrackCode", "secondaryTrackCode")


def _plans(student, plan, courses, described):
    """approved는 '예상치에 쓸 과목 분류가 확인됐다'는 뜻이다. 이수구분이 하나로 정해지지 않으면 예상에도 넣지 않는다."""
    result = []
    for item in plan["items"]:
        course, info = courses[item["courseId"]], described.get(item["courseId"], catalog.UNDESCRIBED)
        category, slot = info["category"], info["trackSlot"]
        clear = category is not None and (slot is not None or category.startswith("liberal"))
        usable = course["sourceStatus"] == "verified" or (course["sourceStatus"] == "synthetic" and student.get("isSynthetic") is True)
        result.append({"courseCode": item["courseId"], "credits": course["credits"], "category": category, "trackSlot": slot,
                       "status": item["status"], "recognitionStatus": "approved" if clear and usable else "needs_review"})
    return result


def _complete(ledger, courses):
    """과목 원장은 서버 원장의 모든 행이 이력에 인정된 채로 있을 때만 완전하다. 학생이 저장했다는 사실만으로는 켜지 않는다."""
    approved = {(c["term"], c["courseCode"].upper()) for c in courses if c["recognitionStatus"] == "approved"}
    missing = {(c["term"], c["courseCode"].upper()) for c in ledger["courses"]} - approved
    return [name for name in ledger["complete"] if name != "courses" or not missing]


def evaluate(conn, scope, roadmap_id=None):
    """roadmap_id를 생략하면 가장 최근에 수정한 로드맵을 쓴다. 로드맵이 없으면 계획 없이 이력만 점검한다."""
    student = sessions.student(conn, scope.student_id)
    if roadmap_id is not None:
        plan = roadmaps.get(conn, scope, roadmap_id)
    else:
        plan = next(iter(roadmaps.list_all(conn, scope)), None)
    mine = history.get(conn, scope)
    ledger = history.ledger(conn, scope.student_id)
    courses = {c["courseId"]: c for c in roadmaps.dataset(conn)["courses"]}
    result = evaluate_student_graduation(
        {key: student.get(key) for key in PROFILE}, courses=mine["courses"],
        plans=_plans(student, plan, courses, catalog.describe(conn, student)) if plan else (),
        points=roadmaps.point_records(conn, scope), evidence=ledger["evidence"],
        ledger_complete=_complete(ledger, mine["courses"]),
        synthetic=student.get("isSynthetic") is True and student.get("programPath") == "demo_dual")
    return {"basis": {"studentId": scope.student_id, "historyVersion": mine["version"],
                      "roadmapId": plan and plan["roadmapId"], "roadmapVersion": plan and plan["version"],
                      "catalogs": catalog.versions(conn)}, **result}
