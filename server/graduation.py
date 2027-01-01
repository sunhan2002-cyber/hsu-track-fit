"""졸업 점검(W2-JG-03). 서버가 확인한 자료만 골라 선한 도메인에 넘긴다. 졸업 규칙은 여기서 계산하지 않는다."""
from domain.planning.graduation import evaluate_student_graduation

from . import school_records, catalog, course_facts, history, roadmaps, schemas, sessions

PROFILE = ("cohortYear", "collegeId", "programPath", "admissionType", "exceptionStatus", "graduationMonth",
           "primaryTrackCode", "secondaryTrackCode")


class Tracks:
    """전공 과목의 이수구분과 트랙. 학교 성적표의 값 → 과목 목록에서 하나로 정해지는 값 → 학생이 고른 값 순서로 쓴다.

    두 트랙에 모두 속하거나 목록에 없는 과목은 학생이 고를 때까지 모르는 것(None)으로 둔다. 학생이 '내 트랙 과목이 아님'을 고르면 0이다.
    """

    def __init__(self, student, described, courses=()):
        self.mine, self.described = catalog.slots(student), described
        self.chosen = {code.upper(): slot for code, slot in (student.get("courseTracks") or {}).items()}
        self.choices = {}
        self.recorded = self._recorded(student, courses)

    def listed(self, code, title):
        """이 과목이 속한 {트랙: 이수구분}. 시간표에 없는 과목은 공식 교육과정 표에서 찾는다."""
        return self.described.get(code, catalog.UNDESCRIBED)["tracks"] or course_facts.curriculum_tracks(code, title)

    def _recorded(self, student, courses):
        """이력에 적힌 제1·제2가 가리키는 트랙 {1: 코드, 2: 코드}.

        앱에서 트랙을 바꾸면 이미 적힌 번호는 바꾸기 전 트랙(slotTracks)을 가리킨다. 학교가 새 트랙으로 다시 계산한 성적을
        불러오면 그 번호의 과목이 새 트랙에 더 많이 속하게 되므로, 그때부터 새 트랙으로 읽는다.
        """
        now = {slot: code for code, slot in self.mine.items()}
        before = {int(slot): code for slot, code in (student.get("slotTracks") or {}).items()}
        rows = {slot: [self.listed(c["courseCode"], c["title"]) for c in courses if c["trackSlot"] == slot] for slot in before}
        newer = {slot for slot, code in before.items() if slot in now and sum(now[slot] in r for r in rows[slot]) > sum(code in r for r in rows[slot])}
        return {**now, **{slot: code for slot, code in before.items() if slot not in newer}}

    def resolve(self, code, title, credits, status, category=None, slot=None):
        listed = {self.mine[track]: kind for track, kind in self.listed(code, title).items() if track in self.mine}  # {1: 전공선택, 2: 전공필수}
        category = category or self.described.get(code, catalog.UNDESCRIBED)["category"]
        if slot or len(self.mine) < 2 or (schemas.trackless(category) if category else not listed):
            return category, slot
        fits = [found for found, kind in listed.items() if kind == category] or list(listed)
        # 과목코드 앞 네 자리는 여는 트랙의 코드다. 2026-2 목록의 전공기초·전공필수는 그 트랙의 과목이 아닌 경우가 하나도 없다.
        by_code = [found for track, found in self.mine.items() if code.upper().startswith(track)]
        if not listed and category in ("major_basic", "major_required"):
            fits = by_code
        if len(fits) == 1:
            return category or listed.get(fits[0]), fits[0]
        slot = self.chosen.get(code.upper())
        self.choices.setdefault(code.upper(), {
            "courseCode": code, "courseTitle": title, "credits": credits, "category": category, "status": status, "slot": slot,
            # 목록에 없는 전공선택은 다른 트랙에도 열릴 수 있어 미리 골라 주기만 하고, 학생이 저장해야 계산에 쓴다.
            "suggestedSlot": by_code[0] if len(by_code) == 1 and not listed else None})
        return category or listed.get(slot), slot

    def place(self, course):
        """이력 한 줄의 (이수구분, 트랙). 바꾸기 전 트랙으로 들은 과목은 지금 트랙의 과목일 때만 전공으로 본다."""
        code, title, slot, track = course["courseCode"], course["title"], course["trackSlot"], self.recorded.get(course["trackSlot"])
        if track is None:
            return self.resolve(code, title, course["credits"], course["status"], course["category"], slot)
        if track in self.mine:
            return self.resolve(code, title, course["credits"], course["status"], course["category"], self.mine[track])
        if not set(self.listed(code, title)) & set(self.mine):
            return course["category"], 0
        category, slot = self.resolve(code, title, course["credits"], course["status"])
        return category or course["category"], slot

    def taken(self, course):
        """이력의 한 줄에 빠진 이수구분과 트랙을 채운다. 저장된 이력은 바꾸지 않는다."""
        if course["recognitionStatus"] != "approved":
            return course
        category, slot = self.place(course)
        return {**course, "category": category, "trackSlot": slot}


def _plans(student, plan, courses, tracks):
    """approved는 '예상치에 넣을 만큼 과목 분류가 정해졌다'는 뜻이다. 개설이나 졸업 인정을 확인했다는 뜻이 아니다."""
    result = []
    for item in plan["items"]:
        course = courses[item["courseId"]]
        if course.get("custom"):
            info = roadmaps.describe_custom(course)
            category, slot = info["category"], info["trackSlot"]
        else:
            category, slot = tracks.resolve(item["courseId"], course["title"], course["credits"], item["status"])
        clear = category is not None and (slot is not None or schemas.trackless(category))
        usable = course["sourceStatus"] != "synthetic" or student.get("isSynthetic") is True
        result.append({"courseCode": item["courseId"], "credits": course["credits"], "category": category, "trackSlot": slot,
                       "status": item["status"], "recognitionStatus": "approved" if clear and usable else "needs_review"})
    return result


def _complete(ledger, courses):
    """과목 원장은 서버 원장의 모든 행이 이력에 인정된 채로 있을 때만 완전하다. 학생이 저장했다는 사실만으로는 켜지 않는다."""
    approved = {(c["term"], c["courseCode"].upper()) for c in courses if c["recognitionStatus"] == "approved"}
    missing = {(c["term"], c["courseCode"].upper()) for c in ledger["courses"]} - approved
    return [name for name in ledger["complete"] if name != "courses" or not missing]


def _passed(courses):
    return {c["courseCode"].upper(): c["credits"] for c in courses if c["status"] == "completed" and c["recognitionStatus"] == "approved"}


def _apply_school_totals(areas, school, passed, upcoming):
    """학교 누적성적 화면에 적힌 이 학생의 기준과 값을 그대로 쓴다. 학번별 규칙을 추측하지 않는다."""
    summary = school["grades"]["summary"]
    combined = school["grades"].get("combined")
    added = sum(value for code, value in upcoming.items() if code not in passed)
    for area_id, label, metric, required, confirmed, later in (
            ("points", "비교과 졸업 인정 포인트", "points", summary.get("requiredPoints"), (school.get("points") or {}).get("recognizedPoints"), 0),
            ("total", "총 졸업학점", "credits", summary.get("requiredCredits"), (combined or summary).get("earnedCredits"), added)):
        if required is None or confirmed is None:
            continue
        area = next((a for a in areas if a["areaId"] == area_id), None)
        if area is None:  # 트랙을 고르지 않은 1학년처럼 적용할 규칙이 없어도 학교가 적어 준 값은 보여 준다.
            area = {"areaId": area_id, "label": label, "ruleId": None, "courseCode": None, "courseTitle": None, "remainingCourseCount": None}
            areas.insert(0, area)
        remaining = max(0, required - confirmed)
        area.update(minimum=required, confirmed=confirmed, remaining=remaining, projected=confirmed + later,
                    projectedRemaining=max(0, remaining - later), status="met" if remaining == 0 else "missing",
                    sourceStatus="verified", metric=metric,
                    reason="학교 누적성적 화면의 개인별 참고 기준과 조회값입니다. "
                           + (f"누적 화면에 아직 없는 {combined['term']} 취득 학점을 더했습니다. " if combined and area_id == "total" else "")
                           + "최종 졸업 판정은 졸업(가)사정 결과로 확인하세요.",
                    sources=[school["grades"]["sourceUrl"]])


def _unlisted_required(student, areas, described, courses, mine, plan):
    """내 트랙의 전공필수로 시간표에 올라 있는데 이수 내역과 계획에 없는 과목.

    학번별 지정 필수 과목표는 아직 없어 가장 최근 시간표의 구분을 쓰고, 그래서 늘 '확인 필요'로 둔다.
    전공필수 기준 학점을 계획까지 더해 다 채운 트랙은 묻지 않는다.
    """
    if not mine["courses"] and student.get("isSynthetic") is not True:
        return []  # 실제 학생의 이력이 비어 있으면 아직 안 불러온 것이다. 이미 들은 과목을 빠졌다고 하지 않는다.
    taken = [c for c in mine["courses"] if c["status"] in ("completed", "registered")]
    codes = {c["courseCode"].upper() for c in taken} | {i["courseId"].upper() for i in (plan or {"items": []})["items"]}
    titles = {course_facts.plain(c["title"]) for c in taken}
    by_area, names, result = {a["areaId"]: a for a in areas}, course_facts.track_names(), []
    for track, slot in catalog.slots(student).items():
        area = by_area.get(f"majorRequired{slot}")
        if area is None or area["projectedRemaining"] == 0:
            continue
        for code, info in described.items():
            course = courses.get(code)
            if (course is None or course["sourceStatus"] == "synthetic" or info["tracks"].get(track) != "major_required"
                    or code.upper() in codes or course_facts.plain(course["title"]) in titles):
                continue
            listed = info["offerings"][-1]
            result.append({
                "ruleId": area["ruleId"] or f"CATALOG-REQUIRED-{slot}", "areaId": area["areaId"], "courseCode": code, "courseTitle": course["title"],
                "reason": f"{names.get(track, track)} 전공필수로 {listed['term']} 시간표에 올라 있는데 이수 내역과 계획에 없습니다. "
                          "내 학번의 지정 과목인지는 학과 이수표에서 확인하세요.",
                "sourceStatus": "needs_review", "sources": [listed["sourceUrl"]] if listed["sourceUrl"] else []})
    return result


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
    school = school_records.view(conn, scope)
    complete = set(_complete(ledger, mine["courses"]))
    points = roadmaps.point_records(conn, scope)
    passed = _passed(mine["courses"])
    if school["status"] == "ready":
        if school.get("points"):
            points = [{"recordId": "school-recognized-points", "points": school["points"]["recognizedPoints"], "status": "approved"}]
            complete.add("points")
        if school.get("grades") and abs(sum(passed.values()) - (
                school["grades"].get("combined") or school["grades"]["summary"])["earnedCredits"]) < 0.01:
            complete.add("courses")
    demo = student.get("isSynthetic") is True and student.get("programPath") == "demo_dual"
    described = catalog.describe(conn, student)
    tracks = Tracks(student, described, mine["courses"])
    taken = mine["courses"] if demo else [tracks.taken(c) for c in mine["courses"]]
    plans = _plans(student, plan, courses, tracks) if plan else []
    result = evaluate_student_graduation(
        {key: student.get(key) for key in PROFILE}, courses=taken, plans=plans,
        points=points, evidence=ledger["evidence"], ledger_complete=list(complete), synthetic=demo)
    if school["status"] == "ready" and school.get("grades"):
        upcoming = {c["courseCode"].upper(): c["credits"] for c in [*taken, *plans] if c["status"] in ("registered", "planned")}
        _apply_school_totals(result["areas"], school, passed, upcoming)
        result["status"] = "needs_review"  # A cumulative reference page is not a final graduation decision.
    if not demo:
        result["missingRequirements"] += _unlisted_required(student, result["areas"], described, courses, mine, plan)
    return {"basis": {"studentId": scope.student_id, "historyVersion": mine["version"],
                      "roadmapId": plan and plan["roadmapId"], "roadmapVersion": plan and plan["version"],
                      "catalogs": catalog.versions(conn)}, **result,
            "trackChoices": [] if student.get("isSynthetic") is True else list(tracks.choices.values())}


def _required_issues(student, checked):
    """전공필수가 모자란 트랙마다 한 줄. 남은 학점을 계산할 수 있으면 학점으로, 아니면 시간표의 과목 이름으로 알린다."""
    areas, names, issues = {a["areaId"]: a for a in checked["areas"]}, course_facts.track_names(), []
    for track, slot in catalog.slots(student).items():
        area = areas.get(f"majorRequired{slot}")
        gaps = [m["courseTitle"] for m in checked["missingRequirements"] if area and m["areaId"] == area["areaId"]]
        left = area and area["projectedRemaining"]
        if not (gaps or left):
            continue
        name, courses = names.get(track, track), ", ".join(gaps)
        if left is None:
            message = f"{name} 전공필수로 최근 시간표에 올라 있는 과목이 이수 내역과 계획에 없습니다: {courses}. 내 학번의 지정 과목인지 학과 이수표에서 확인하세요."
        else:
            message = f"{name} 전공필수 {area['minimum']:g}학점 가운데 {left:g}학점이 이수 내역과 계획에 없습니다." + (
                f" 최근 시간표의 전공필수 중 아직 없는 과목: {courses}." if gaps else "")
        issues.append({"code": "REQUIRED_COURSE_MISSING", "ruleId": area["ruleId"] or f"CATALOG-REQUIRED-{slot}",
                       "sourceStatus": "needs_review" if left is None else area["sourceStatus"], "itemIds": [],
                       "status": "needs_review" if left is None else "action_required", "severity": "warning", "message": message,
                       "sourceUrl": next(iter(area["sources"]), None)})
    return issues


def check(conn, scope, roadmap_id, now, max_credits=None, remaining_terms=None):
    """로드맵 점검과 할 일. 졸업 점검이 이미 아는 전공필수 부족과 비교과 기준·인정 포인트를 함께 넘긴다."""
    student, checked = sessions.student(conn, scope.student_id), evaluate(conn, scope, roadmap_id)
    points = next((a for a in checked["areas"] if a["areaId"] == "points" and a["sourceStatus"] == "verified" and a["remaining"] is not None), None)
    return roadmaps.evaluate(conn, scope, roadmap_id, now, max_credits, remaining_terms,
                             issues=_required_issues(student, checked), points=points)
