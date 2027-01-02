"""추천 조회(W2-JG-03). 여기서는 아무것도 저장하지 않는다. 승인한 항목은 화면이 PATCH /api/roadmaps/{id}로 저장한다.

과목 후보의 순위는 원광 엔진(W2-WG-02·04)이 정한다. 엔진이 없거나 실패하면 졸업 규칙이 정한 필수 과목만 돌려준다.
"""
import logging
import re

from . import program_catalog, catalog, graduation, history, reflections, roadmaps, schemas as s, sessions
from .config import FIRST_PLAN_TERM

log = logging.getLogger("trackfit.recommendations")
STATUS_LABELS = {"met": "충족", "missing": "부족", "needs_review": "확인 필요"}


def _evidence(source_status, label, url, checked_on):
    return {"label": label, "url": url, "checkedOn": checked_on, "kind": "synthetic" if source_status == "synthetic" else "official"}


def _listing(course, offering):
    """과목명·학기·개설 상태·출처. 엔진이 낸 후보도 이 값으로 덮어써서 과거 목록이 다음 학기 확정으로 바뀌지 않게 한다."""
    verified, label = offering["sourceStatus"] == "verified", f"{offering['term']} 과목 목록"
    if offering["term"] < FIRST_PLAN_TERM:
        state = "past"
    else:
        state = "confirmed" if verified and offering["status"] == "confirmed" else "unverified"
    if offering["status"] != "confirmed":
        label += "(확인 필요)"
    return {"title": course["title"], "term": offering["term"], "offering": state,
            "source": _evidence(offering["sourceStatus"], label, offering["sourceUrl"], offering["checkedOn"])}


def untaken(courses, plan, history):
    """아직 듣거나 계획하지 않은 과목. 코드가 바뀐 과목은 이름으로 거른다."""
    taken = {i["courseId"].upper() for i in plan["items"]} if plan else set()
    taken |= {c["courseCode"].upper() for c in history["courses"] if c["status"] in ("completed", "registered")}
    titles = {re.sub(r"[\W_]+", "", c["title"]).casefold() for c in history["courses"]
              if c["status"] in ("completed", "registered")}
    return {code: c for code, c in courses.items() if code.upper() not in taken and re.sub(r"[\W_]+", "", c["title"]).casefold() not in titles}


def _choices(courses, plan, history):
    """엔진이 고를 수 있는 과목: 목록에 나온 적이 있고, 아직 듣거나 계획하지 않은 과목."""
    return {code: c for code, c in untaken(courses, plan, history).items() if any(o["term"] <= FIRST_PLAN_TERM for o in c["offerings"])}


def _required(requirements, courses):
    """부족한 필수 과목 중 과목 목록에 있는 것. 이유는 졸업 점검이 준 문장 그대로다."""
    result = []
    for need in requirements:
        # 졸업 점검이 최근 시간표에서 찾은 전공필수는 목록도 '확인 필요'다. 규칙이 과목을 지정한 것과 달리 그 사실을 이유와 출처에 적는다.
        listed_only = need["sourceStatus"] == "needs_review"
        course = courses.get(need["courseCode"])
        listed = [o for o in course["offerings"] if (listed_only or o["status"] == "confirmed") and o["term"] <= FIRST_PLAN_TERM] if course else []
        if not listed or course["category"] is None:
            continue  # 개설 근거나 이수구분이 없으면 후보로 올리지 않는다. 부족한 요건 자체는 graduation에 나온다.
        result.append({"id": f"required:{need['courseCode'] if listed_only else need['ruleId']}", "courseId": course["courseId"],
                       **_listing(course, listed[-1]),
                       "kind": "general" if s.trackless(course["category"]) else "major",
                       "tags": [], "reason": need["reason"], "ruleId": need["ruleId"]})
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


def _synthetic(student):
    return student.get("isSynthetic") is True and student.get("catalogMode") != "school_reference"


def course_candidates(conn, scope, engine, on, checked, mine, plan, told, **options):
    """과목 후보와 엔진의 상태. told는 순서에 반영할 과목 소감이고, options는 엔진에 그대로 넘긴다(limit=None이면 자르지 않은 전체 순서다)."""
    student = sessions.student(conn, scope.student_id)
    courses = {c["courseId"]: c for c in roadmaps.catalog(conn, scope, on)["courses"]
               if _synthetic(student) or c["sourceStatus"] != "synthetic"}  # 실제 학생에게 시연용 과목을 권하지 않는다.
    choices = _choices(courses, plan, mine)
    for code, notes in reflections.notes(conn, told, list(choices.values())).items():
        choices[code] = {**choices[code], "notes": notes}
    for need in checked["missingRequirements"]:  # 한 트랙에서는 필수, 다른 트랙에서는 선택인 과목도 필수로 다룬다.
        if need["areaId"].startswith("majorRequired") and (course := choices.get(need["courseCode"])) and course["category"] is None:
            choices[need["courseCode"]] = {**course, "category": "major_required"}
    candidates, engine_status = _required(checked["missingRequirements"], choices), "not_connected"
    if engine is not None:
        try:
            ranked = [s.CourseCandidate.model_validate(c).model_dump() for c in engine(
                student=student, history=mine, graduation=checked, courses=list(choices.values()), required=candidates, **options)]
            if any(c["courseId"] not in choices for c in ranked):
                raise ValueError("unknown course")
            candidates = [{**c, **_listing(courses[c["courseId"]], [
                o for o in courses[c["courseId"]]["offerings"] if o["term"] <= FIRST_PLAN_TERM][-1])} for c in ranked]
            engine_status = "ready"
        except Exception as error:  # 엔진·AI가 실패해도 규칙이 정한 결과는 그대로 보여 준다.
            log.error("course engine failed: %s", type(error).__name__)
            engine_status = "failed"
    return candidates, engine_status


def evaluate(conn, scope, engine, on):
    checked, mine = graduation.evaluate(conn, scope), history.get(conn, scope)
    student = sessions.student(conn, scope.student_id)
    synthetic = _synthetic(student)
    roadmap_id = checked["basis"]["roadmapId"]
    plan=roadmaps.get(conn,scope,roadmap_id) if roadmap_id else None
    told = reflections.rows(conn, scope, mine)
    candidates, engine_status = course_candidates(conn, scope, engine, on, checked, mine, plan, told)
    listing=program_catalog.listing(conn)
    checked_on=max((p['source']['checkedOn'] for p in listing),default='')
    wanted={**mine,'interests':[*mine['interests'],*(row['topic'] for row in told if row['topic'])]}  # 더 배우고 싶다고 적은 주제도 관심 분야다.
    programs=sorted(program_catalog.recommend(wanted,plan['activities'] if plan else [],listing,student.get('collegeId')),key=lambda p:(-p['relevanceScore'],p['id']))
    if synthetic:
        programs.append({'id':'SYN-SPEECH-LAB','title':'발표 실습 워크숍','organizer':'합성 시연 기관','eligibility':'all',
                         'tags':['presentation','collaboration'],'points':20,'application':{'opensAt':'2026-12-24T09:00:00+09:00','closesAt':'2027-01-04T18:00:00+09:00'},
                         'source':{'kind':'synthetic','label':'트랙 fit 합성 검증 표본','checkedOn':'2026-12-24'}})
    return {"basis": checked["basis"], "engineStatus": engine_status,
            "programs":programs,"programNotice":f"{checked_on}에 읽은 공식 비교과 공고입니다. 참여·계획에 이미 있는 프로그램을 제외하며, 신청 대상은 공고에서 확인하세요.",
            "kind": "synthetic" if synthetic else "connected",
            "observed": [{"type": "portfolio" if a["type"] == "portfolio" else "activity", "label": a["title"],
                          "tag": a["skill"], "level": a["level"]} for a in mine["activities"] if a["skill"]],
            "careerContext": {"goal":mine["goal"], "interests":mine["interests"],
                              "activities":[" ".join([a["title"],a.get("summary") or ""]) for a in mine["activities"]]},
            "historyNotice": "이수 내역이 없어 이미 들은 과목을 제외할 수 없습니다. 내 이력을 먼저 입력하세요." if not mine["courses"] else "입력한 이수·수강 중 과목을 코드와 과목명으로 제외했습니다. 직접 입력 이력은 졸업 인정과 별개입니다.",
            "courses": candidates, "graduation": [_requirement(a) for a in checked["areas"]]}
