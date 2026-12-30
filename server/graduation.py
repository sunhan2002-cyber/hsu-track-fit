"""졸업 점검(W2-JG-03). 서버가 확인한 자료만 골라 선한 도메인에 넘긴다. 졸업 규칙은 여기서 계산하지 않는다."""
from domain.planning.graduation import evaluate_student_graduation

from . import school_records, catalog, history, roadmaps, schemas, sessions

PROFILE = ("cohortYear", "collegeId", "programPath", "admissionType", "exceptionStatus", "graduationMonth",
           "primaryTrackCode", "secondaryTrackCode")


def _plans(student, plan, courses, described):
    """approved는 '예상치에 쓸 과목 분류가 확인됐다'는 뜻이다. 이수구분이 하나로 정해지지 않으면 예상에도 넣지 않는다."""
    result = []
    for item in plan["items"]:
        course = courses[item["courseId"]]
        info = roadmaps.describe_custom(course) if course.get("custom") else described.get(item["courseId"], catalog.UNDESCRIBED)
        category, slot = info["category"], info["trackSlot"]
        clear = category is not None and (slot is not None or schemas.trackless(category))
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
    courses = {c["courseId"]: c for c in roadmaps.dataset(conn, scope)["courses"]}
    school = school_records.view(conn,scope)
    complete = _complete(ledger, mine["courses"])
    points = roadmaps.point_records(conn,scope)
    if school['status']=='ready':
        if school.get('points'):
            points=[{'recordId':'school-recognized-points','points':school['points']['recognizedPoints'],'status':'approved'}]
            complete=list(set(complete)|{'points'})
        if school.get('grades'):
            passed={c['courseCode'].upper():c['credits'] for c in mine['courses'] if c['status']=='completed' and c['recognitionStatus']=='approved'}
            if abs(sum(passed.values())-(school['grades'].get('combined') or school['grades']['summary'])['earnedCredits'])<0.01:
                complete=list(set(complete)|{'courses'})
    result = evaluate_student_graduation(
        {key: student.get(key) for key in PROFILE}, courses=mine["courses"],
        plans=_plans(student, plan, courses, catalog.describe(conn, student)) if plan else (),
        points=points, evidence=ledger["evidence"],
        ledger_complete=complete,
        synthetic=student.get("isSynthetic") is True and student.get("programPath") == "demo_dual")
    if school['status']=='ready' and school.get('grades'):
        summary=school['grades']['summary'];combined=school['grades'].get('combined')
        # Student-specific totals printed by the authenticated cumulative page; no guessed cohort rule.
        for area_id,required,confirmed in [('total',summary.get('requiredCredits'),(combined or summary).get('earnedCredits')),
                                           ('points',summary.get('requiredPoints'),(school.get('points') or {}).get('recognizedPoints'))]:
            if required is None or confirmed is None:continue
            for area in result['areas']:
                if area['areaId']!=area_id:continue
                remaining=max(0,required-confirmed)
                area.update(minimum=required,confirmed=confirmed,remaining=remaining,projected=confirmed,
                            projectedRemaining=remaining,status='met' if remaining==0 else 'missing',sourceStatus='verified',
                            metric='credits' if area_id=='total' else 'points',
                            reason='학교 누적성적 화면의 개인별 참고 기준과 조회값입니다. '
                                   +(f"누적 화면에 아직 없는 {combined['term']} 취득 학점을 더했습니다. " if combined and area_id=='total' else '')
                                   +'최종 졸업 판정은 졸업(가)사정 결과로 확인하세요.',
                            sources=[school['grades']['sourceUrl']])
        result['status']='needs_review'  # A cumulative reference page is not a final graduation decision.
    return {"basis": {"studentId": scope.student_id, "historyVersion": mine["version"],
                      "roadmapId": plan and plan["roadmapId"], "roadmapVersion": plan and plan["version"],
                      "catalogs": catalog.versions(conn)}, **result}
