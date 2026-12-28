"""추천 조회(W2-JG-03). 여기서는 아무것도 저장하지 않는다. 승인한 항목은 화면이 PATCH /api/roadmaps/{id}로 저장한다.

과목 후보의 순위는 원광 엔진(W2-WG-02·04)이 정한다. 엔진이 없거나 실패하면 졸업 규칙이 정한 필수 과목만 돌려준다.
"""
import logging

from . import catalog, graduation, history, roadmaps, schemas as s, sessions
from .config import FIRST_PLAN_TERM

log = logging.getLogger("trackfit.recommendations")
STATUS_LABELS = {"met": "충족", "missing": "부족", "needs_review": "확인 필요"}


def _evidence(source_status, label, url, checked_on):
    return {"label": label, "url": url, "checkedOn": checked_on, "kind": "synthetic" if source_status == "synthetic" else "official"}


def _required(requirements, courses):
    """부족한 필수 과목 중 과목 목록에 있는 것. 이유는 규칙이 준 문장 그대로다."""
    result = []
    for need in requirements:
        course = courses.get(need["courseCode"])
        listed = [o for o in course["offerings"] if o["status"] == "confirmed" and o["term"] <= FIRST_PLAN_TERM] if course else []
        if not listed or course["category"] is None:
            continue  # 개설 근거나 이수구분이 없으면 후보로 올리지 않는다. 부족한 요건 자체는 graduation에 나온다.
        latest = listed[-1]
        now = latest["term"] == FIRST_PLAN_TERM
        result.append({"id": f"required:{need['ruleId']}", "courseId": course["courseId"], "title": course["title"],
                       "kind": "general" if course["category"].startswith("liberal") else "major", "term": latest["term"],
                       "offering": ("confirmed" if latest["sourceStatus"] == "verified" else "unverified") if now else "past",
                       "tags": [], "reason": need["reason"], "ruleId": need["ruleId"],
                       "source": _evidence(latest["sourceStatus"], f"{latest['term']} 과목 목록", latest["sourceUrl"], latest["checkedOn"])})
    return result


def _requirement(area):
    explanation = area["reason"]
    if area["confirmed"] is not None and area["minimum"] is not None:
        explanation += f" 기준 {area['minimum']:g}, 확정 {area['confirmed']:g}"
        explanation += f", 계획 포함 예상 {area['projected']:g}." if area["projected"] is not None else "."
    if area["sourceStatus"] == "synthetic":
        source = _evidence("synthetic", "합성 졸업 규칙(시연용)", None, "미기재")
    else:
        source = _evidence(area["sourceStatus"], "졸업 규칙 출처", area["sources"][0], "미기재") if area["sources"] else None
    return {"ruleId": area["ruleId"] or area["areaId"], "area": area["label"], "status": STATUS_LABELS[area["status"]],
            "remainingCredits": area["remaining"] if area["metric"] == "credits" else None, "metric": area["metric"],
            "remaining": area["remaining"], "projectedRemaining": area["projectedRemaining"],
            "explanation": explanation, "sourceStatus": area["sourceStatus"], "source": source}


def evaluate(conn, scope, engine, on):
    checked = graduation.evaluate(conn, scope)
    student, mine = sessions.student(conn, scope.student_id), history.get(conn, scope)
    courses = {c["courseId"]: c for c in roadmaps.catalog(conn, scope, on)["courses"]}
    candidates, engine_status = _required(checked["missingRequirements"], courses), "not_connected"
    if engine is not None:
        try:
            ranked = [s.CourseCandidate.model_validate(c).model_dump() for c in engine(
                student=student, history=mine, graduation=checked, courses=list(courses.values()), required=candidates)]
            if any(c["courseId"] not in courses for c in ranked):
                raise ValueError("unknown course")
            candidates, engine_status = ranked, "ready"
        except Exception as error:  # 엔진·AI가 실패해도 규칙이 정한 결과는 그대로 보여 준다.
            log.error("course engine failed: %s", type(error).__name__)
            engine_status = "failed"
    return {"basis": checked["basis"], "engineStatus": engine_status,
            "kind": "synthetic" if student.get("isSynthetic") is True else "connected",
            "observed": [{"type": "portfolio" if a["type"] == "portfolio" else "activity", "label": a["title"],
                          "tag": a["skill"], "level": a["level"]} for a in mine["activities"] if a["skill"]],
            "courses": candidates, "graduation": [_requirement(a) for a in checked["areas"]]}
