"""Deterministic planning calculations. Synthetic rules are never school policy.

All dates and scopes are explicit. Callers enforce session ownership, optimistic
locking and transactions before invoking these pure, non-mutating functions.
"""
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_CEILING
import re

KST = timezone(timedelta(hours=9), name="Asia/Seoul")
SOURCES = {"synthetic", "verified", "needs_review"}
ITEM_STATES = {"planned", "registered", "completed", "cancelled", "failed"}


class PlanningError(ValueError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def require(condition, message, code="INVALID_INPUT"):
    if not condition:
        raise PlanningError(code, message)


def number(value, label):
    require(type(value) in (int, float, Decimal), f"{label}: numeric value required")
    try:
        result = Decimal(str(value))
    except InvalidOperation:
        raise PlanningError("INVALID_INPUT", f"{label}: invalid number") from None
    require(result.is_finite() and result >= 0, f"{label}: finite non-negative value required")
    return result


def identifier(value, label):
    require(isinstance(value, str) and bool(value.strip()), f"{label}: non-empty ID required")
    return value


def enum_value(value, allowed, label):
    # Type-check before set lookup: JSON arrays/objects are unhashable.
    require(isinstance(value, str) and value in allowed, f"invalid {label}")


def course_reference(value, courses):
    identifier(value, "courseId")
    require(value in courses, "unknown course reference", "UNKNOWN_COURSE")


def indexed(rows, key):
    require(isinstance(rows, list), f"{key}: array required")
    result = {}
    for row in rows:
        require(isinstance(row, dict), f"{key}: object required")
        value = identifier(row.get(key), key)
        require(value not in result, f"duplicate {key}: {value}", "DUPLICATE_ID")
        result[value] = row
    return result


def day(value):
    try:
        require(isinstance(value, str), "date must be ISO YYYY-MM-DD")
        return date.fromisoformat(value)
    except ValueError:
        raise PlanningError("INVALID_INPUT", "date must be ISO YYYY-MM-DD") from None


def instant(value):
    try:
        result = datetime.fromisoformat(value) if isinstance(value, str) else value
        require(isinstance(result, datetime) and result.utcoffset() is not None,
                "timezone-aware datetime required")
        return result.astimezone(KST)
    except (ValueError, TypeError):
        raise PlanningError("INVALID_INPUT", "timezone-aware datetime required") from None


def validate_profile(profile):
    require(isinstance(profile, dict), "profile must be object")
    identifier(profile.get("studentId"), "studentId")
    cohort = profile.get("cohortYear")
    require(cohort is None or (type(cohort) is int and 1900 <= cohort <= 9999), "invalid cohortYear")
    require(profile.get("collegeId") is None or isinstance(profile["collegeId"], str), "invalid collegeId")
    tracks = profile.get("trackIds")
    require(tracks is None or (isinstance(tracks, list) and all(isinstance(t, str) and t for t in tracks)
                              and len(tracks) == len(set(tracks))), "invalid trackIds")
    require(profile.get("goal") is None or isinstance(profile["goal"], str), "invalid goal")


def validate_scope(record):
    require(isinstance(record, dict), "scoped record must be object")
    enum_value(record.get("sourceStatus"), SOURCES, "sourceStatus")
    scope = record.get("applicability", {})
    require(isinstance(scope, dict), "applicability must be object")
    require(not (set(scope) - {"cohortFrom", "cohortTo", "collegeIds", "trackIds"}), "unknown scope key")
    for key in ("cohortFrom", "cohortTo"):
        if key in scope:
            require(type(scope[key]) is int and 1900 <= scope[key] <= 9999, f"invalid {key}")
    require(scope.get("cohortFrom", 1900) <= scope.get("cohortTo", 9999), "reversed cohort range")
    for key in ("collegeIds", "trackIds"):
        if key in scope:
            require(isinstance(scope[key], list) and bool(scope[key]) and
                    all(isinstance(v, str) and v for v in scope[key]), f"invalid {key}")
    start = day(record["effectiveFrom"]) if record.get("effectiveFrom") else date.min
    end = day(record["effectiveTo"]) if record.get("effectiveTo") else date.max
    require(start <= end, "reversed effective dates")


def validate_plan(profile, plan, courses):
    validate_profile(profile)
    require(isinstance(plan, dict), "plan must be object")
    identifier(plan.get("roadmapId"), "roadmapId")
    require(plan.get("studentId") == profile["studentId"], "profile/roadmap mismatch", "PROFILE_MISMATCH")
    require(type(plan.get("version")) is int and plan["version"] >= 1, "positive version required")
    for item in indexed(plan.get("items"), "itemId").values():
        require(item.get("kind") == "course", "W1 planning accepts course items only")
        course_reference(item.get("courseId"), courses)
        require(isinstance(item.get("term"), str) and re.fullmatch(r"\d{4}-[12]", item["term"]), "term must be YYYY-1 or YYYY-2")
        enum_value(item.get("status"), ITEM_STATES, "item status")
        enum_value(item.get("recognitionStatus", "needs_review"), {"approved", "needs_review", "rejected"}, "recognitionStatus")


def validate_dataset(data):
    require(isinstance(data, dict), "dataset must be object")
    students = indexed(data.get("students"), "studentId")
    for profile in students.values():
        validate_profile(profile)
    courses = indexed(data.get("courses"), "courseId")
    for course in courses.values():
        require(isinstance(course.get("title"), str) and bool(course["title"].strip()), "course title required")
        number(course.get("credits"), "credits")
        validate_scope(course)
    for plan in indexed(data.get("roadmaps"), "roadmapId").values():
        identifier(plan.get("studentId"), "studentId")
        require(plan.get("studentId") in students, "unknown student reference")
        validate_plan(students[plan["studentId"]], plan, courses)
    for rule in indexed(data.get("rules", []), "ruleId").values():
        validate_scope(rule)
        identifier(rule.get("kind"), "rule kind")
        params = rule.get("parameters")
        require(isinstance(params, dict), "rule parameters required")
        if rule["kind"] in {"required_course", "offering"}:
            course_reference(params.get("courseId"), courses)
        if rule["kind"] == "offering":
            require(isinstance(params.get("semesters"), list) and bool(params["semesters"]) and
                    all(type(v) is int and v in (1, 2) for v in params["semesters"]), "invalid semesters")
        if rule["kind"] == "points_target":
            number(params.get("targetPoints"), "targetPoints")
    for event in indexed(data.get("calendar", []), "actionId").values():
        validate_action(event)
        if event.get("courseId") is not None:
            course_reference(event["courseId"], courses)
    return data


def applicability(profile, record, on):
    scope = record.get("applicability", {})
    unknown = record["sourceStatus"] == "needs_review"
    if (record.get("effectiveFrom") and on < day(record["effectiveFrom"])) or (record.get("effectiveTo") and on > day(record["effectiveTo"])):
        return "not_applicable"
    if "cohortFrom" in scope or "cohortTo" in scope:
        cohort = profile.get("cohortYear")
        if cohort is None:
            unknown = True
        elif not scope.get("cohortFrom", 1900) <= cohort <= scope.get("cohortTo", 9999):
            return "not_applicable"
    for scope_key, profile_key in (("collegeIds", "collegeId"), ("trackIds", "trackIds")):
        if scope_key in scope:
            actual = profile.get(profile_key)
            if actual is None or actual == []:
                unknown = True
            elif not (set(actual) & set(scope[scope_key]) if isinstance(actual, list) else actual in scope[scope_key]):
                return "not_applicable"
    return "needs_review" if unknown else "applies"


def list_applicable_catalog(profile, data, *, on):
    validate_dataset(data)
    return deepcopy(applicable_records(profile, data, on=on))


def applicable_records(profile, data, *, on):
    """validate_dataset을 이미 통과한 자료에서 이 학생에게 적용되는 것만 고른다. 자료를 다시 검사하거나 복사하지 않으므로 받은 값의 안쪽을 고치면 안 된다."""
    validate_profile(profile)
    on = day(on)
    return {key: [{**record, "applicabilityStatus": status} for record in data.get(key, []) if (status := applicability(profile, record, on)) != "not_applicable"]
            for key in ("courses", "rules", "calendar")}


def calculate_credits(profile, plan, courses):
    course_map = indexed(courses, "courseId")
    for course in courses:
        number(course.get("credits"), "credits")
        validate_scope(course)
    validate_plan(profile, plan, course_map)
    planned, earned, seen, awarded, issues = {}, Decimal(0), set(), set(), []
    for item in plan["items"]:
        course = course_map[item["courseId"]]
        key = (item["term"], item["courseId"])
        if item["status"] in {"planned", "registered"}:
            if key in seen:
                issues.append({"code": "DUPLICATE_COURSE", "itemId": item["itemId"]})
                continue
            seen.add(key)
            planned[item["term"]] = planned.get(item["term"], Decimal(0)) + number(course["credits"], "credits")
        elif item["status"] == "completed":
            if item.get("recognitionStatus") != "approved" or course["sourceStatus"] == "needs_review":
                issues.append({"code": "RECOGNITION_NEEDS_REVIEW", "itemId": item["itemId"]})
            elif item["courseId"] not in awarded:
                earned += number(course["credits"], "credits")
                awarded.add(item["courseId"])
    return {"plannedCredits": float(sum(planned.values(), Decimal(0))),
            "plannedCreditsByTerm": {k: float(v) for k, v in sorted(planned.items())},
            "earnedCredits": float(earned), "issues": issues}


def check_plan(profile, plan, data, *, on, max_credits=None):
    catalog = list_applicable_catalog(profile, data, on=on)
    credits = calculate_credits(profile, plan, data["courses"])
    active = [i for i in plan["items"] if i["status"] in {"planned", "registered"} or
              (i["status"] == "completed" and i.get("recognitionStatus") == "approved")]
    course_map = {c["courseId"]: c for c in data["courses"]}
    issues = []

    def add(code, rule_id, source, items, status="action_required", message=""):
        issues.append({"code": code, "ruleId": rule_id, "sourceStatus": source,
                       "itemIds": items, "status": status, "severity": "warning",
                       "message": message or code})

    for entry in credits["issues"]:
        add(entry["code"], "SYSTEM-CREDIT-COUNT", "verified", [entry["itemId"]],
            "needs_review" if "REVIEW" in entry["code"] else "action_required")
    for rule in catalog["rules"]:
        if rule["applicabilityStatus"] == "needs_review" or rule["kind"] not in {"required_course", "offering", "points_target"}:
            add("RULE_NEEDS_REVIEW", rule["ruleId"], rule["sourceStatus"], [], "needs_review")
            continue
        params = rule["parameters"]
        if rule["kind"] == "required_course":
            found = [i for i in active if i["courseId"] == params["courseId"] and
                     course_map[i["courseId"]]["sourceStatus"] != "needs_review"]
            if not found:
                add("REQUIRED_COURSE_MISSING", rule["ruleId"], rule["sourceStatus"], [], message="계획에 필수과목을 추가하거나 인정 이력을 확인하세요.")
        if rule["kind"] == "offering":
            for item in active:
                if item["status"] != "completed" and item["courseId"] == params["courseId"] and int(item["term"][-1]) not in params["semesters"]:
                    add("OFFERING_MISMATCH", rule["ruleId"], rule["sourceStatus"], [item["itemId"]])
    if max_credits is not None:
        limit = number(max_credits, "maxCredits")
        for term, total in credits["plannedCreditsByTerm"].items():
            if Decimal(str(total)) > limit:
                add("USER_LOAD_EXCEEDED", "USER-MAX-CREDITS", "verified",
                    [i["itemId"] for i in active if i["term"] == term and i["status"] != "completed"],
                    message=f"{term[:4]}년 {term[-1]}학기에 {total:g}학점을 담아 내가 정한 {float(limit):g}학점을 넘었습니다.")
    return {"roadmapId": plan["roadmapId"], "version": plan["version"], "issues": issues,
            "credits": credits, "assessmentStatus": "needs_review" if any(i["status"] == "needs_review" for i in issues) else "checked",
            "coverage": "loaded_rules_only", "graduationDecision": "not_evaluated"}


def calculate_progress(*, target_points, point_records, remaining_terms):
    """승인된 포인트만 채운 것으로 본다. 예정 포인트는 섞지 않고 따로 더해, 계획대로 받았을 때 남는 양을 알리는 데만 쓴다."""
    require(remaining_terms is None or (type(remaining_terms) is int and remaining_terms >= 0), "remainingTerms must be non-negative integer or null")
    records = indexed(point_records, "recordId")
    approved = planned = Decimal(0)
    for record in records.values():
        value = number(record.get("points"), "points")
        enum_value(record.get("status"), {"approved", "planned", "rejected", "needs_review"}, "points status")
        if record["status"] == "approved":
            approved += value
        elif record["status"] == "planned":
            planned += value
    target = number(target_points, "targetPoints") if target_points is not None else None
    remaining = max(Decimal(0), target - approved) if target is not None else None
    average = None
    status = "needs_review"
    if remaining is not None and remaining == 0:
        average, status = 0, "target_met"
    elif remaining is not None and remaining_terms == 0:
        status = "no_remaining_terms"
    elif remaining is not None and remaining_terms is not None:
        average = int((remaining / remaining_terms).to_integral_value(rounding=ROUND_CEILING))
        status = "in_progress"
    return {"targetPoints": float(target) if target is not None else None,
            "approvedPoints": float(approved), "remainingPoints": float(remaining) if remaining is not None else None,
            "plannedPoints": float(planned), "projectedRemainingPoints": float(max(Decimal(0), remaining - planned)) if remaining is not None else None,
            "remainingTerms": remaining_terms, "averagePerTerm": average, "status": status}


def validate_action(event):
    require(isinstance(event, dict), "action must be object")
    identifier(event.get("actionId"), "actionId")
    validate_scope(event)
    enum_value(event.get("kind"), {"deadline", "learning", "prerequisite", "plan_check"}, "action kind")
    require(isinstance(event.get("reason"), str) and bool(event["reason"].strip()), "reason required")
    enum_value(event.get("status", "pending"), {"pending", "completed", "cancelled"}, "action status")
    if event.get("courseId") is not None:
        identifier(event["courseId"], "courseId")
    if event.get("dueAt"):
        instant(event["dueAt"])
    if event.get("availableFrom"):
        start = instant(event["availableFrom"])
        require(not event.get("dueAt") or start <= instant(event["dueAt"]), "reversed action dates")


def rank_actions(*, now, actions):
    now = instant(now)
    candidates, later, excluded = [], [], []
    for original in indexed(actions, "actionId").values():
        validate_action(original)
        action = deepcopy(original)
        due = instant(action["dueAt"]) if action.get("dueAt") else None
        # Closed recruitment must disappear; overdue learning remains actionable.
        if action.get("status", "pending") != "pending" or (action["kind"] == "deadline" and due and due < now):
            excluded.append(action["actionId"])
            continue
        action.setdefault("dueAt", None)
        action.setdefault("sourceUrl", None)
        action["status"] = "needs_review" if action["sourceStatus"] == "needs_review" else "pending"
        if action["status"] == "needs_review" or (action.get("availableFrom") and instant(action["availableFrom"]) > now) or (due and due > now + timedelta(days=7)):
            action["priority"] = "later"
            later.append(action)
            continue
        priority = 0 if due else (1 if action["kind"] in {"prerequisite", "plan_check"} else 2)
        action["priority"] = "deadline" if due else "preparation" if priority == 1 else "learning"
        candidates.append(((priority, due or datetime.max.replace(tzinfo=KST), action["actionId"]), action))
    ordered = [a for _, a in sorted(candidates, key=lambda pair: pair[0])]
    return {"asOf": now.isoformat(), "timezone": "Asia/Seoul", "topAction": ordered[0] if ordered else None,
            "nextActions": ordered[1:], "laterActions": sorted(later, key=lambda a: (instant(a["dueAt"]) if a["dueAt"] else datetime.max.replace(tzinfo=KST), a["actionId"])),
            "excludedActionIds": sorted(excluded)}


def evaluate_roadmap(profile, plan, data, *, now, max_credits=None,
                     point_records=None, remaining_terms=None, learning_actions=None,
                     target_points=None, requirement_issues=None):
    """Server-facing composition; explicit inputs, no mutation, no inferred consent.

    target_points is the student's own target printed by the school; without it the
    loaded rules decide. requirement_issues are gaps the graduation check already found.
    """
    point_records = [] if point_records is None else point_records
    learning_actions = [] if learning_actions is None else learning_actions
    requirement_issues = [] if requirement_issues is None else deepcopy(requirement_issues)
    require(isinstance(point_records, list), "point_records: array required")
    require(isinstance(learning_actions, list), "learning_actions: array required")
    require(isinstance(requirement_issues, list), "requirement_issues: array required")
    now = instant(now)
    catalog = list_applicable_catalog(profile, data, on=now.date().isoformat())
    checks = check_plan(profile, plan, data, on=now.date().isoformat(), max_credits=max_credits)
    checks["issues"] = [*requirement_issues, *checks["issues"]]
    if any(issue["status"] == "needs_review" for issue in requirement_issues):
        checks["assessmentStatus"] = "needs_review"
    # Catalog already excludes definite mismatches. Any unresolved target can
    # still change this student's requirement, so never declare it met yet.
    targets = [r for r in catalog["rules"] if r["kind"] == "points_target"]
    target = targets[0]["parameters"]["targetPoints"] if len(targets) == 1 and targets[0]["applicabilityStatus"] == "applies" else None
    target = target if target_points is None else target_points
    actions = [e for e in catalog["calendar"] if e["applicabilityStatus"] == "applies"] + deepcopy(learning_actions)
    for issue in checks["issues"]:
        actions.append({"actionId": f"check:{issue['ruleId']}:{issue['code']}:{','.join(issue['itemIds'])}",
                        "kind": "plan_check", "reason": issue["message"], "sourceStatus": issue["sourceStatus"] if issue["status"] != "needs_review" else "needs_review",
                        "sourceUrl": issue.get("sourceUrl") or next((r.get("sourceUrl") for r in catalog["rules"] if r["ruleId"] == issue["ruleId"]), None)})
    return {"studentId": profile["studentId"], "roadmapId": plan["roadmapId"], "version": plan["version"],
            "checks": checks, "progress": calculate_progress(target_points=target, point_records=point_records, remaining_terms=remaining_terms),
            "today": rank_actions(now=now, actions=actions)}
