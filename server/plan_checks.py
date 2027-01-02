"""로드맵 점검과 수정안. 졸업 점검, 듣지 못한 과목, 교육과정의 학기, 학점 상한을 한 번에 확인하고 문제마다 고치는 방법을 붙인다.

문제와 수정안은 domain.planning이 정한다. 여기서는 이 학생의 자료를 모아 넘기고, 수정안을 적용한 계획을 같은 점검으로 다시 확인한다.
저장하지 않은 편집본도 점검할 수 있으며 아무것도 저장하지 않는다.
"""
from domain.planning import calculate_credits, check_plan, evaluate_roadmap
from domain.planning.fixes import LABELS, PLANNED, load_limits, missed_issues, openings, propose, school_limit, substitutes, term_issues
from domain.planning.progress import term_on

from . import catalog, course_facts, graduation, recommendations, reflections, roadmaps
from .config import KST
from .errors import ApiError

UNSET = object()
MAX_FIXED = 10  # 수정안을 한 번에 만들어 주는 문제 수. 앞의 문제를 고치면 다음 문제의 수정안이 나온다.
MAX_COMPARED = 3
MAX_SUBSTITUTES = 6
AREAS = {"major_basic": "basic", "major_required": "majorRequired", "major_elective": "majorElective"}  # 졸업 점검에서 그 이수구분의 학점을 세는 영역


def _draft(saved, items, activities):
    """편집본을 저장본과 견주어 인정 상태를 채운다. itemId는 화면이 정한 값이며 새 항목의 것도 그대로 돌려준다. 활동을 보내지 않으면 저장된 활동이다."""
    known, result = {i["itemId"]: i for i in saved["items"]}, []
    for n, item in enumerate(items):
        old = known.get(item["itemId"])
        same = old and all(old[key] == item[key] for key in ("courseId", "term", "kind", "status"))
        result.append({**item, "itemId": item["itemId"] or f"new:{n}", "recognitionStatus": old["recognitionStatus"] if same else "needs_review"})
    return {**saved, "items": result, "activities": saved["activities"] if activities is None else activities}


class _Checker:
    """한 학생의 계획을 바꿔 가며 점검한다. 자료(case)는 한 번만 읽는다. rank(계획, 졸업 점검, 날짜)는 추천 화면과 같은 순서의 과목코드다."""

    def __init__(self, case, now, max_credits, rank=None):
        self.case, self.on, self.own, self.rank = case, now.astimezone(KST).date().isoformat(), max_credits, rank
        self.student, self.names = self.case.student, course_facts.track_names()
        self.data = roadmaps.own_rules(self.student, self.case.data)
        self.rules = {rule["ruleId"]: rule for rule in self.data["rules"]}
        self.school = None if self.case.demo else school_limit(self.student.get("cohortYear"))
        self.pool = None  # 대신 넣을 수 있는 과목. 듣지 못한 과목이 있을 때만 한 번 읽는다.
        caps = [limit for limit in (max_credits, self.school and self.school["maximum"]) if limit is not None]
        self.limit = min(caps, default=None)  # 수정안이 한 학기에 채울 수 있는 학점

    def dataset(self, plan):
        """점검에 쓰는 과목만 담는다. 과목 목록 전체를 검사하지 않아 같은 점검을 여러 번 해도 빠르다."""
        used = {i["courseId"] for i in plan["items"]} | {r["parameters"].get("courseId") for r in self.data["rules"]} | {e.get("courseId") for e in self.data["calendar"]}
        return {**self.data, "courses": [c for c in self.data["courses"] if c["courseId"] in used]}

    def fact(self, course_id, track=None):
        """수정안을 만들 때 쓰는 과목 사실. track을 주면 그 트랙의 전공필수로 넣으려는 과목이다."""
        course, info = self.case.courses[course_id], self.case.described.get(course_id, catalog.UNDESCRIBED)
        slots = {slot: code for code, slot in catalog.slots(self.student).items()}
        kind, slot = ("major_required", None) if track else self.case.allocation(course)
        track = track or slots.get(slot)
        opens = openings(info["curriculumTerms"], [o["term"] for o in info["offerings"]])
        for rule in self.data["rules"]:
            if rule["kind"] == "offering" and rule["parameters"]["courseId"] == course_id:
                opens = {half: None for half in rule["parameters"]["semesters"]}
        return {"title": course["title"], "credits": course["credits"], "kind": kind, "trackName": track and self.names.get(track),
                "curriculum": info["curriculumTerms"], "opens": opens, "missed": self.case.results.missed_terms(course_id), "last": "IPP" in course["title"],
                "sourceUrl": graduation.curriculum_url(track or next(iter(info["tracks"]), None)) if info["curriculumTerms"] else None}

    def _required(self, checked):
        """전공필수가 모자란 트랙마다 한 줄과, 그 줄을 고칠 때 넣을 과목."""
        areas, found = {a["areaId"]: a for a in checked["areas"]}, []
        for track, slot in catalog.slots(self.student).items():
            area = areas.get(graduation.REQUIRED_SLOTS[slot])
            rows = [m for m in checked["missingRequirements"] if area and m["areaId"] == area["areaId"]]
            left = area and graduation.required_gap(area)
            if not (rows or left):
                continue
            name, sure = self.names.get(track, track), area["projectedRemaining"] is not None
            courses = ", ".join(m["courseTitle"] for m in rows[:7]) + (f" 외 {len(rows) - 7}과목" if len(rows) > 7 else "")
            if left is None:
                message = f"{name} 전공필수로 공식 교육과정이나 최근 시간표에 올라 있는 과목이 이수 내역과 계획에 없습니다: {courses}. 내 학번의 지정 과목인지 학과 이수표에서 확인하세요."
            else:
                message = f"{name} 전공필수 {area['minimum']:g}학점 가운데 {left:g}학점이 이수 내역과 계획에 없습니다." + (
                    f" 아직 없는 전공필수: {courses}." if rows else " 이 트랙의 전공필수는 앱의 과목 자료에 없으니 학과 이수표에서 찾아 직접 적어 주세요.") + ("" if sure else " 이수 내역을 다 불러오지 않았으면 실제로는 덜 모자랄 수 있습니다.")
            issue = {"code": "REQUIRED_COURSE_MISSING", "ruleId": area["ruleId"] or f"CATALOG-REQUIRED-{slot}", "itemIds": [], "severity": "warning", "message": message,
                     "sourceStatus": area["sourceStatus"] if sure else "needs_review", "status": "action_required" if sure else "needs_review",
                     "sourceUrl": next(iter(area["sources"]), None)}
            found.append((issue, {"kind": "required", "track": track, "courses": [m["courseCode"] for m in rows], "credits": left}))
        return found

    def check(self, plan, full=False):
        """이 계획의 (점검 결과, 졸업 점검, {문제 열쇠: 고칠 내용}). full이면 할 일과 비교과 준비량까지 계산하는 데 쓸 문제 목록을 함께 준다."""
        checked = self.case.graduation(plan)
        found = [] if self.case.demo else self._required(checked)
        facts = {i["courseId"]: self.fact(i["courseId"]) for i in plan["items"]}
        extra = missed_issues(plan["items"], facts, self.case.timeline(plan)) + [issue for issue, _ in found]
        extra += [] if self.case.demo else term_issues(plan["items"], facts, self.student.get("cohortYear"))
        if full:
            return checked, extra, found, facts
        base = check_plan(self.student, plan, self.dataset(plan), on=self.on, max_credits=self.own)
        return checked, [*extra, *base["issues"]], found, facts

    def keyed(self, plan, issues):
        """문제마다 붙이는 이름표. 수정안을 적용한 뒤에도 같은 문제인지 견줄 수 있게 과목과 학기로 만든다."""
        items = {i["itemId"]: i for i in plan["items"]}
        for issue in issues:
            at = [items[i] for i in issue["itemIds"] if i in items]
            place = [at[0]["term"]] if issue["code"].endswith("LOAD_EXCEEDED") and at else [f"{i['courseId']}@{i['term']}" for i in at]
            issue["key"] = ":".join([issue["code"], issue["ruleId"], *place])
        return {issue["key"]: issue for issue in issues}

    def substitutes(self, item, plan, checked):
        """듣지 못한 과목의 빈자리에 넣을 만한 과목. 추천 화면의 순서를 먼저 따르고, 그 밖의 과목은 공식 교육과정에서 찾는다. 이미 지난 학기의 빈자리는 채울 수 없다."""
        if item["term"] < term_on(self.on):
            return []
        if self.pool is None:
            rest = recommendations.untaken(self.case.courses, plan, self.case.mine)
            self.pool = [*dict.fromkeys([*(self.rank(plan, checked, self.on) if self.rank else ()),
                                         *(code for code, course in rest.items() if not course.get("custom") and course["sourceStatus"] != "synthetic")])]
        known = [*(c["title"] for c in self.case.mine["courses"] if c["status"] in ("completed", "registered")),
                 *(self.case.courses[i["courseId"]]["title"] for i in plan["items"] if i["status"] in PLANNED and i["term"] < item["term"])]
        facts = {code: self.fact(code) for code in {item["courseId"], *self.pool}}
        return substitutes(item, self.pool, facts, self.case.timeline(plan), known)[:MAX_SUBSTITUTES]

    def need(self, issue, required, plan, checked):
        """이 문제를 고치려면 무엇이 필요한지. 고칠 방법을 만들 수 없는 문제는 None이다."""
        about = [i for i in plan["items"] if i["itemId"] in issue["itemIds"]]
        rule = self.rules.get(issue["ruleId"], {})
        if issue["code"] == "REQUIRED_COURSE_MISSING":
            if rule.get("kind") == "required_course":
                return {"kind": "required", "track": None, "courses": [rule["parameters"]["courseId"]], "credits": None}
            return next((need for made, need in required if made["ruleId"] == issue["ruleId"] and need["courses"]), None)
        if issue["code"] == "COURSE_MISSED":
            return {"kind": "missed", "itemId": about[0]["itemId"], "missed": about[0]["courseId"], "courses": self.substitutes(about[0], plan, checked)}
        if issue["code"].endswith("LOAD_EXCEEDED"):
            return {"kind": "load", "term": about[0]["term"], "limit": self.own if issue["code"] == "USER_LOAD_EXCEEDED" else self.school["maximum"]}
        kind = {"OFFERING_MISMATCH": "term", "DUPLICATE_COURSE": "repeat"}.get(issue["code"])
        # 이미 신청했거나 들은 과목의 학기는 계획이 아니므로 고치자고 하지 않는다.
        return {"kind": kind, "itemId": about[0]["itemId"]} if kind and about and about[0]["status"] == "planned" else None

    def fixes(self, plan, issue, need, facts, before, checked):
        """(수정안, 모든 수정안이 함께 푸는 문제의 열쇠). 수정안마다 적용한 계획을 다시 점검해 무엇이 풀리고 무엇이 새로 생기는지 붙인다."""
        facts = {**facts, **{code: self.fact(code, need.get("track")) for code in need.get("courses", ()) if code not in facts}}
        timeline, options = self.case.timeline(plan), []
        for fix in propose(need, plan["items"], facts, timeline, self.limit):
            after_plan = {**plan, "items": fix["items"]}
            after_checked, issues, _, _ = self.check(after_plan)
            after = self.keyed(after_plan, issues)
            new = [i for key, i in after.items() if key not in before and i["code"] != "RECOGNITION_NEEDS_REVIEW"]
            options.append({
                "title": fix["title"], "changes": fix["changes"], "left": [facts[code]["title"] for code in fix["left"]], "gone": before.keys() - after.keys(),
                "solved": issue["key"] not in after, "alsoSolved": [i["message"] for key, i in before.items() if key not in after and key != issue["key"]],
                "newIssues": [i["message"] for i in new], "terms": self._terms(plan, after_plan, fix["changes"], facts),
                "requirement": self._requirement(need, checked, after_checked), "blocked": any(i["status"] == "action_required" for i in new)})
        kept = [option for option in options if not option["blocked"]] or options[:1]
        together = set.intersection(*(set(option["gone"]) for option in kept)) if kept else set()
        return [{"id": "ABC"[n], **{key: value for key, value in option.items() if key not in ("blocked", "gone")}} for n, option in enumerate(kept)], together

    def _terms(self, before, after, changes, facts):
        """바뀌는 학기의 학점을 적용 전후로."""
        def total(plan, term):
            return sum(facts[course]["credits"] for course in {i["courseId"] for i in plan["items"] if i["term"] == term and i["status"] in PLANNED})
        touched = sorted({term for change in changes for term in (change["from"], change["to"]) if term})
        return [{"term": term, "before": total(before, term), "after": total(after, term)} for term in touched]

    def _requirement(self, need, before, after):
        """모자라던 전공필수나 듣지 못한 과목의 이수구분 학점이 어떻게 바뀌는지. 학번 기준을 모르면 적지 않는다."""
        slots = catalog.slots(self.student)
        kind, slot = (self.case.allocation(self.case.courses[need["missed"]]) if need["kind"] == "missed" else
                      ("major_required", slots[need["track"]]) if need["kind"] == "required" and need["track"] else (None, None))
        track = next((self.names.get(code, code) for code, held in slots.items() if held == slot), None)
        area_id, label = ("liberal", "교양") if (kind or "").startswith("liberal") else (f"{AREAS.get(kind)}{slot}", f"{track} {LABELS[kind]}")
        old, new = (next((a for a in checked["areas"] if a["areaId"] == area_id and a["metric"] == "credits"), None) for checked in (before, after))
        if not old or not new or None in (old["projected"], new["projected"], old["minimum"]):
            return None
        return {"label": label, "minimum": old["minimum"], "before": old["projected"], "after": new["projected"]}

    def attach(self, plan, issues, required, facts, checked):
        """문제 목록에 수정안을 붙인다. 앞 문제의 수정안과 똑같은 변경이면 되풀이하지 않고 그 문제를 가리킨다.

        꼭 들어야 하는 과목을 듣지 못하면 필수과목이 모자란 문제도 함께 나온다. 어느 대안으로도 함께 풀리는 문제도 그 대안을 가리킨다.
        """
        before, shown, solved, tried = self.keyed(plan, issues), {}, {}, 0
        for issue in issues:
            need = self.need(issue, required, plan, checked) if tried < MAX_FIXED and issue["key"] not in solved else None
            tried += need is not None
            options, together = self.fixes(plan, issue, need, facts, before, checked) if need else ([], set())
            mark = str([[(c["op"], c["courseId"], c["from"], c["to"]) for c in option["changes"]] for option in options])
            issue["fixedWith"] = solved.get(issue["key"]) or (shown.get(mark) if options else None)
            issue["fixes"] = [] if issue["fixedWith"] else options
            if options:
                shown.setdefault(mark, issue["key"])
            if need and need["kind"] == "missed":
                solved.update(dict.fromkeys(together - solved.keys() - {issue["key"]}, issue["key"]))


def _urgent_first(issue):
    return issue["status"] != "action_required"


def summarize(case, plan, now):
    """저장한 계획 하나의 (졸업 점검, 급한 순서의 문제, 계획 학점). 수정안은 만들지 않는다."""
    checker, plan = _Checker(case, now, plan["maxCredits"]), case.actual(plan)
    checked, issues, _, _ = checker.check(plan)
    return checked, sorted(issues, key=_urgent_first), calculate_credits(case.student, plan, checker.dataset(plan)["courses"])


def compare(conn, scope, ids, now):
    """저장한 계획들을 같은 기준으로 점검해 나란히 둔다. 학점은 들은 과목에 그 계획을 더한 값이다."""
    case, rows = graduation.Case(conn, scope), []
    for roadmap_id in dict.fromkeys(ids):
        plan = roadmaps.get(conn, scope, roadmap_id)
        checked, issues, credits = summarize(case, plan, now)
        rows.append({"roadmap": plan, "plannedCredits": credits["plannedCredits"], "plannedCreditsByTerm": credits["plannedCreditsByTerm"],
                     "issues": [{"message": issue["message"], "status": issue["status"]} for issue in issues],
                     "areas": [{key: area[key] for key in ("areaId", "label", "metric", "minimum", "projected")} for area in checked["areas"] if area["metric"] in ("credits", "points")]})
    return {"studentId": scope.student_id, "plans": rows}


def check(conn, scope, roadmap_id, now, max_credits=UNSET, remaining_terms=None, items=None, activities=None, fixes=True, engine=None):
    """로드맵 점검과 할 일. items를 주면 저장본 대신 그 편집본을 점검하고, max_credits를 주지 않으면 저장해 둔 학생의 상한을 쓴다.

    engine은 과목 추천 엔진이다. 듣지 못한 과목의 빈자리에 넣을 과목을 추천 화면과 같은 순서로 고르는 데만 쓴다.
    """
    saved, case = roadmaps.get(conn, scope, roadmap_id), graduation.Case(conn, scope)

    def rank(plan, checked, on):
        rows, _ = recommendations.course_candidates(conn, scope, engine, on, checked, case.mine, plan, reflections.rows(conn, scope, case.mine), limit=None)
        return [row["courseId"] for row in rows]
    checker = _Checker(case, now, saved["maxCredits"] if max_credits is UNSET else max_credits, rank)
    plan = saved if items is None else _draft(saved, items, activities)
    if unknown := {i["courseId"] for i in plan["items"]} - set(checker.case.courses):
        raise ApiError(400, "UNKNOWN_COURSE", "과목 목록에 없는 과목이 있습니다.", {"courseIds": sorted(unknown)})
    calculate_credits(checker.student, plan, checker.dataset(plan)["courses"])  # 학기 형식과 중복 ID를 저장할 때와 같은 규칙으로 거른다.
    plan = case.actual(plan)
    checked, extra, required, facts = checker.check(plan, full=True)
    points = next((a for a in checked["areas"] if a["areaId"] == "points" and a["sourceStatus"] == "verified" and a["remaining"] is not None), None)
    records = roadmaps.point_records(conn, scope) if points is None else [{"recordId": "recognized-points", "points": points["confirmed"], "status": "approved"}]
    records.append({"recordId": "planned-points", "points": checker.case.planned_points(plan), "status": "planned"})
    result = evaluate_roadmap(checker.student, plan, checker.dataset(plan), now=now, max_credits=checker.own, point_records=records, remaining_terms=remaining_terms,
                              learning_actions=roadmaps.learning_actions(conn, scope), target_points=points and points["minimum"], requirement_issues=extra)
    if points is not None:  # 학교가 적어 준 본인 기준과 인정 포인트를 앱의 규칙 대신 쓴다.
        result["progress"]["sourceStatus"] = points["sourceStatus"]
    limits = load_limits()
    result["checks"]["limits"] = {"own": checker.own, "school": checker.school and checker.school["maximum"], "extra": checker.school and checker.school["extra"],
                                  "sourceTitle": limits["sourceTitle"], "sourceUrl": limits["sourceUrl"]}
    result["checks"]["issues"].sort(key=_urgent_first)
    if fixes:
        checker.attach(plan, result["checks"]["issues"], required, facts, checked)
    return result
