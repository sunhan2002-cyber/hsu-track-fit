"""졸업 점검(W2-JG-03). 서버가 확인한 자료만 골라 선한 도메인에 넘긴다. 졸업 규칙은 여기서 계산하지 않는다."""
from copy import copy

from domain.planning.fixes import MISSED, Timeline, curriculum_name, openings
from domain.planning.graduation import evaluate_student_graduation
from domain.planning.tracks import load_facts

from . import school_records, catalog, course_facts, history, plan_results, roadmaps, schemas, sessions
from .config import FIRST_PLAN_TERM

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

    def _mine(self, code, title):
        """내 트랙에서의 이수구분 {1: 전공선택, 2: 전공필수}."""
        return {self.mine[track]: kind for track, kind in self.listed(code, title).items() if track in self.mine}

    def resolve(self, code, title, credits, status, category=None, slot=None):
        listed = self._mine(code, title)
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

    def plan(self, course, status="planned"):
        """계획한 과목의 (이수구분, 트랙). 한 트랙에서만 꼭 들어야 하는 전공기초·전공필수면 학생이 고르기 전까지 그 트랙에 센다."""
        code, title = course["courseId"], course["title"]
        category, slot = self.resolve(code, title, course["credits"], status)
        listed = self._mine(code, title) if slot is None and code.upper() in self.choices else {}
        needed = [found for found, kind in listed.items() if kind in ("major_basic", "major_required")]
        if len(needed) != 1:
            return category, slot
        self.choices[code.upper()]["suggestedSlot"] = needed[0]
        return listed[needed[0]], needed[0]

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


def _complete(ledger, courses):
    """과목 원장은 서버 원장의 모든 행이 이력에 인정된 채로 있을 때만 완전하다. 학생이 저장했다는 사실만으로는 켜지 않는다."""
    approved = {(c["term"], c["courseCode"].upper()) for c in courses if c["recognitionStatus"] == "approved"}
    missing = {(c["term"], c["courseCode"].upper()) for c in ledger["courses"]} - approved
    return [name for name in ledger["complete"] if name != "courses" or not missing]


_PLANNED_POINTS = "계획한 비교과의 예정 포인트는 예상에만 더했습니다. 졸업에 얼마나 인정되는지는 학교가 정합니다. "


def _passed(courses):
    return {c["courseCode"].upper(): c["credits"] for c in courses if c["status"] == "completed" and c["recognitionStatus"] == "approved"}


def _apply_school_totals(areas, school, passed, upcoming, unearned=0, planned=0):
    """학교 누적성적 화면에 적힌 이 학생의 기준과 값을 그대로 쓴다. 학번별 규칙을 추측하지 않는다.

    unearned는 한 학기 전을 볼 때 취득학점에서 빼는 그 학기의 학점이고, planned는 계획한 비교과로 받을 예정 포인트다.
    """
    summary = school["grades"]["summary"]
    combined = school["grades"].get("combined")
    earned = (combined or summary).get("earnedCredits")
    added = sum(value for code, value in upcoming.items() if code not in passed)
    for area_id, label, metric, required, confirmed, later in (
            ("points", "비교과 졸업 인정 포인트", "points", summary.get("requiredPoints"), (school.get("points") or {}).get("recognizedPoints"), planned),
            ("total", "총 졸업학점", "credits", summary.get("requiredCredits"), earned and earned - unearned, added)):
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
                           + (_PLANNED_POINTS if planned and area_id == "points" else "")
                           + "최종 졸업 판정은 졸업(가)사정 결과로 확인하세요.",
                    sources=[school["grades"]["sourceUrl"]])


REQUIRED_SLOTS = {1: "majorRequired1", 2: "majorRequired2"}


def _kept(plan):
    """계획에서 듣지 못한 과목을 뺀 것."""
    return [item for item in plan["items"] if item["status"] not in MISSED] if plan else []


class Case:
    """한 학생의 점검 자료. DB는 한 번만 읽고, 계획을 바꿔 가며 여러 번 점검할 수 있다."""

    def __init__(self, conn, scope):
        self.student, self.mine = sessions.student(conn, scope.student_id), history.get(conn, scope)
        self.data, self.described = roadmaps.dataset(conn, scope), catalog.describe(conn, self.student)
        self.courses = {c["courseId"]: c for c in self.data["courses"]}
        self.catalogs, self.synthetic = catalog.versions(conn), self.student.get("isSynthetic") is True
        self.demo = self.synthetic and self.student.get("programPath") == "demo_dual"  # 시연용 규칙을 쓰는 가상 학생
        ledger, self.school = history.ledger(conn, scope.student_id), school_records.view(conn, scope)
        self.complete, self.points = set(_complete(ledger, self.mine["courses"])), roadmaps.point_records(conn, scope)
        self.evidence, self.passed, self.unearned = ledger["evidence"], _passed(self.mine["courses"]), 0
        if self.school["status"] == "ready":
            grades = self.school.get("grades")
            if self.school.get("points"):
                self.points = [{"recordId": "school-recognized-points", "points": self.school["points"]["recognizedPoints"], "status": "approved"}]
                self.complete.add("points")
            if grades and abs(sum(self.passed.values()) - (grades.get("combined") or grades["summary"])["earnedCredits"]) < 0.01:
                self.complete.add("courses")
        self.tracks = Tracks(self.student, self.described, self.mine["courses"])
        self.taken = self.mine["courses"] if self.demo else [self.tracks.taken(c) for c in self.mine["courses"]]
        self.asked = self.tracks.choices  # 이력에서 트랙을 물어야 하는 과목
        self.results = plan_results.Results(plan_results.marks(conn, scope), self.mine["courses"])

    def before(self, term):
        """이 학기의 결과가 나오기 전. 그 학기의 과목을 아직 듣는 중으로 본다. 이수 내역이 다 들어왔는지는 지금 확인한 대로 둔다."""
        def waiting(courses):
            return [{**c, "status": "registered"} if c["term"] == term and c["status"] in ("completed", "failed") else c for c in courses]
        earlier = copy(self)
        earlier.mine, earlier.taken = {**self.mine, "courses": waiting(self.mine["courses"])}, waiting(self.taken)
        earlier.passed = _passed(earlier.mine["courses"])
        earlier.results = plan_results.Results(self.results.marks, earlier.mine["courses"])
        if "courses" in self.complete:  # 이력의 학점이 학교의 취득학점과 같을 때만 그 학기의 학점을 안다.
            earlier.unearned = sum(self.passed.values()) - sum(earlier.passed.values())
        return earlier

    def actual(self, plan):
        """실제 등록 결과를 반영한 계획. 듣지 못한 과목은 상태가 failed나 cancelled라서 어디에서도 학점에 세지 않는다."""
        return self.results.applied(plan, self.courses)

    def timeline(self, plan):
        """계획할 수 있는 학기와 학년. 계획에 더 뒤의 학기가 있으면 거기까지 본다."""
        return Timeline(FIRST_PLAN_TERM, year=self.student.get("year"), term=self.student.get("term"), graduation=self.student.get("graduationMonth"),
                        planned=[i["term"] for i in (plan or {"items": []})["items"] if i["term"] >= FIRST_PLAN_TERM])

    def _plans(self, plan):
        """approved는 '예상치에 넣는다'는 뜻이다. 개설이나 졸업 인정을 확인했다는 뜻이 아니다.

        트랙이나 이수구분이 정해지지 않은 과목은 총학점에만 들어가고, 정해지기 전까지 어느 영역에도 들어가지 않는다.
        """
        result = []
        for item in _kept(plan):
            course = self.courses[item["courseId"]]
            category, slot = self.allocation(course, item["status"])
            result.append({"courseCode": item["courseId"], "credits": course["credits"], "category": category, "trackSlot": slot, "status": item["status"],
                           "recognitionStatus": "approved" if course["sourceStatus"] != "synthetic" or self.synthetic else "needs_review"})
        return result

    def allocation(self, course, status="planned"):
        """계획에 담은 과목의 (이수구분, 트랙). 직접 적은 과목은 학생이 고른 값이다."""
        if course.get("custom"):
            return course["custom"]["category"], course["custom"]["trackSlot"]
        return self.tracks.plan(course, status)

    def planned_points(self, plan):
        """계획한 비교과로 받을 예정 포인트. 참여 기록에 있는 프로그램은 이미 인정 포인트에 들어 있을 수 있고 지난 학기의 계획은 결과를 모르므로 세지 않는다."""
        joined = {course_facts.plain(a["title"]) for a in self.mine["activities"] if a["type"] == "program"}
        return sum(a["points"] or 0 for a in plan["activities"]
                   if a["term"] >= FIRST_PLAN_TERM and course_facts.plain(a["title"]) not in joined) if plan else 0

    def graduation(self, plan):
        """plan이 None이면 이력만 점검한다."""
        plan, self.tracks.choices = self.actual(plan), dict(self.asked)
        plans, planned = self._plans(plan) if plan else [], self.planned_points(plan)
        result = evaluate_student_graduation(
            {key: self.student.get(key) for key in PROFILE}, courses=self.taken, plans=plans,
            points=[*self.points, {"recordId": "planned-points", "points": planned, "status": "planned"}], evidence=self.evidence,
            ledger_complete=list(self.complete), synthetic=self.demo)
        if self.school["status"] == "ready" and self.school.get("grades"):
            upcoming = {c["courseCode"].upper(): c["credits"] for c in [*self.taken, *plans] if c["status"] in ("registered", "planned")}
            _apply_school_totals(result["areas"], self.school, self.passed, upcoming, self.unearned, planned)
            result["status"] = "needs_review"  # A cumulative reference page is not a final graduation decision.
        if not self.demo:
            result["missingRequirements"] += self._unlisted_required(result["areas"], plan)
        return {**result, "trackChoices": [] if self.synthetic else list(self.tracks.choices.values())}

    def _unlisted_required(self, areas, plan):
        """내 트랙의 전공필수로 공식 교육과정이나 시간표에 올라 있는데 이수 내역과 계획에 없는 과목. 교육과정 순서로 늘어놓는다.

        학번별 지정 필수 과목표는 아직 없어 늘 '확인 필요'로 둔다. 전공필수 기준 학점을 계획까지 더해 다 채운 트랙은 묻지 않는다.
        """
        if not self.mine["courses"] and not self.synthetic:
            return []  # 실제 학생의 이력이 비어 있으면 아직 안 불러온 것이다. 이미 들은 과목을 빠졌다고 하지 않는다.
        taken = [c for c in self.mine["courses"] if c["status"] in ("completed", "registered")]
        codes = {c["courseCode"].upper() for c in taken} | {i["courseId"].upper() for i in _kept(plan)}
        titles = {course_facts.plain(c["title"]) for c in taken}
        by_area, names, timeline, result = {a["areaId"]: a for a in areas}, course_facts.track_names(), self.timeline(plan), []
        for track, slot in catalog.slots(self.student).items():
            area = by_area.get(REQUIRED_SLOTS[slot])
            if area is None or required_gap(area) == 0:
                continue
            found = []
            for code, info in self.described.items():
                course = self.courses.get(code)
                if (course is None or course["sourceStatus"] == "synthetic" or info["tracks"].get(track) != "major_required"
                        or code.upper() in codes or course_facts.plain(course["title"]) in titles):
                    continue
                terms, listed = info["curriculumTerms"], info["offerings"][-1:]
                where = [f"공식 교육과정의 {curriculum_name(terms)}"] if terms else []
                where += [f"{listed[0]['term']} 시간표"] if listed else []
                opens = timeline.opens({"opens": openings(terms, [o["term"] for o in info["offerings"]]), "missed": self.results.missed_terms(code)})
                found.append({
                    "ruleId": area["ruleId"] or f"CATALOG-REQUIRED-{slot}", "areaId": area["areaId"], "courseCode": code, "courseTitle": course["title"],
                    "credits": course["credits"], "curriculumTerms": terms, "suggestedTerm": next(iter(opens), None),
                    "reason": f"{names.get(track, track)} 전공필수로 {', '.join(where)}에 올라 있는데 이수 내역과 계획에 없습니다. "
                              "내 학번의 지정 과목인지는 학과 이수표에서 확인하세요.",
                    "sourceStatus": "needs_review", "sources": list(filter(None, [listed[0]["sourceUrl"] if listed else None, curriculum_url(track) if terms else None]))})
            result += sorted(found, key=lambda row: (row["curriculumTerms"][:1] or ["9"], row["courseCode"]))
        return result


def curriculum_url(track):
    return load_facts()["byCode"].get(track, {}).get("curriculumUrl")


def required_gap(area):
    """계획까지 더해도 모자란 학점. 이수 내역이 다 들어왔는지 몰라도, 아는 과목만으로 기준을 넘으면 0이다. 기준을 모르면 None이다."""
    if area["projectedRemaining"] is not None:
        return area["projectedRemaining"]
    return max(0, area["minimum"] - area["projected"]) if area["minimum"] is not None and area["projected"] is not None else None


def evaluate(conn, scope, roadmap_id=None):
    """roadmap_id를 생략하면 대표 계획을 쓴다. 로드맵이 없으면 계획 없이 이력만 점검한다."""
    plan = roadmaps.get(conn, scope, roadmap_id) if roadmap_id is not None else roadmaps.main(conn, scope)
    case = Case(conn, scope)
    missed = [item["itemId"] for item in case.actual(plan)["items"] if item["status"] in MISSED] if plan else []
    return {"basis": {"studentId": scope.student_id, "historyVersion": case.mine["version"], "roadmapId": plan and plan["roadmapId"],
                      "roadmapVersion": plan and plan["version"], "missedItemIds": missed, "catalogs": case.catalogs}, **case.graduation(plan)}
