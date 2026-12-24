"""Evaluate adopted graduation rules against normalized, student-scoped records."""

from collections import defaultdict
import json
from pathlib import Path

from .engine import identifier, indexed, number, require


_DATA = Path(__file__).resolve().parents[2] / "data" / "academic" / "graduation-w2.json"
_METRICS = {"credits", "course", "points", "evidence"}
_STATES = {"completed", "registered", "planned", "failed", "cancelled"}


def load_rules(key):
    with _DATA.open(encoding="utf-8") as stream:
        return json.load(stream)[key]


def _scope_match(scope, profile):
    """None signals an applicability question that can affect this requirement."""
    unknown = False
    for field, allowed in scope.get("equals", {}).items():
        current = profile.get(field)
        if current is None:
            unknown = True
        elif current not in allowed:
            return False
    for field, (start, end) in scope.get("ranges", {}).items():
        current = profile.get(field)
        if current is None:
            unknown = True
        elif not start <= current <= end:
            return False
    return None if unknown else True


def _course_candidates(rows, states):
    candidates = defaultdict(set)
    for row in rows:
        if row["status"] in states and row["recognitionStatus"] == "approved":
            candidates[row["courseCode"]].add((
                number(row["credits"], "credits"), row.get("category"), row.get("trackSlot")
            ))
    return candidates


def _course_check(rule, candidates):
    def matches(code, allocation):
        _, category, slot = allocation
        return (("courseCode" not in rule or code == rule["courseCode"])
                and ("trackSlot" not in rule or slot == rule["trackSlot"])
                and ("categories" not in rule or category in rule["categories"]))

    contributions = []
    for code, allocations in candidates.items():
        values = {
            (1 if rule["metric"] == "course" else entry[0]) if matches(code, entry) else 0
            for entry in allocations
        }
        if len(values) > 1:
            return None
        contributions.append(values.pop())
    return sum(contributions)


def _credits_summary(rule, completed, future):
    # Completed records take precedence over future appearances of the same course.
    all_courses = {**future, **completed}
    return _course_check(rule, completed), _course_check(rule, all_courses)


def _amounts(rule, completed, future, points, evidence):
    if rule["metric"] in {"course", "credits"}:
        return _credits_summary(rule, completed, future)
    if rule["metric"] == "points":
        value = sum(number(row["points"], "points") for row in points.values()
                    if row["status"] == "approved")
    else:
        value = int(any(row.get("evidenceCode") == rule["evidenceCode"]
                        and row["status"] == "approved" for row in evidence.values()))
    return value, value


def _unresolved(area, label, reason, rules=()):
    return {
        "areaId": area, "label": label, "status": "needs_review", "reason": reason,
        "ruleId": rules[0]["ruleId"] if len(rules) == 1 else None,
        "sources": [r["sourceUrl"] for r in rules if r.get("sourceUrl")],
        "sourceStatus": rules[0]["sourceStatus"] if len(rules) == 1 else "needs_review",
        "confirmed": None, "projected": None, "remaining": None, "projectedRemaining": None,
    }


def _evaluate_area(area, rules, profile, ledger_complete, completed, future, points, evidence):
    matches, unclear = [], []
    for rule in rules:
        applies = _scope_match(rule.get("scope", {}), profile)
        if applies is True:
            matches.append(rule)
        elif applies is None:
            unclear.append(rule)
    if len(matches) != 1 or unclear:
        reason = "적용 가능한 규칙이 충돌합니다." if len(matches) > 1 else (
            "학번·소속·트랙·졸업시점 또는 예외 적용 여부를 확인해야 합니다."
            if unclear else "이 학생에게 적용할 규칙을 확보하지 못했습니다."
        )
        return _unresolved(area, rules[0]["label"], reason, matches + unclear or rules)
    rule = matches[0]
    if rule["sourceStatus"] == "needs_review":
        return _unresolved(area, rule["label"], rule["reason"], matches)

    minimum = number(rule["minimum"], "minimum")
    confirmed, projected = _amounts(rule, completed, future, points, evidence)
    metric = rule["metric"]
    ledger = {"course": "courses", "credits": "courses", "points": "points", "evidence": "evidence"}[metric]
    result = {
        "areaId": area, "label": rule["label"], "ruleId": rule["ruleId"], "metric": metric,
        "sourceStatus": rule["sourceStatus"], "sources": [rule["sourceUrl"]] if rule.get("sourceUrl") else [],
        "minimum": float(minimum), "courseCode": rule.get("courseCode"), "courseTitle": rule.get("courseTitle"),
        "confirmed": None if confirmed is None else float(confirmed),
        "projected": None if projected is None else float(projected),
        "remaining": None, "projectedRemaining": None, "remainingCourseCount": None,
        "status": "needs_review", "reason": "이수 또는 증빙 기록의 완전성을 확인해야 합니다.",
    }
    if confirmed is None:
        result["reason"] = "같은 과목의 승인 학점 또는 이수구분이 충돌합니다."
    elif minimum == 0 or ledger in ledger_complete:
        remaining = max(0, minimum - confirmed)
        result.update(
            remaining=float(remaining),
            projectedRemaining=None if projected is None else float(max(0, minimum - projected)),
            remainingCourseCount=int(remaining) if metric == "course" else None,
            status="met" if remaining == 0 else "missing",
            reason="확정 이수·증빙으로 기준을 충족했습니다." if remaining == 0 else
                   f'{rule.get("courseTitle") or rule["label"]} 요건을 아직 충족하지 못했습니다.',
        )
    return result


def evaluate_graduation(profile, ruleset, *, courses, plans=(), points=None, evidence=None,
                        ledger_complete=()):
    """Return auditable area results; callers establish session ownership first.

    Recognition is supplied by an authoritative server mapping. Plans never
    contribute to confirmed totals, even if the input contains completed items.
    Ledger completeness is explicit so an empty import is not a zero transcript.
    """
    rules = indexed(ruleset["rules"], "ruleId")
    by_area = defaultdict(list)
    for rule in rules.values():
        require(rule["metric"] in _METRICS, "unknown graduation metric")
        require(rule["sourceStatus"] in {"verified", "synthetic", "needs_review"},
                "unknown graduation source status")
        if rule["sourceStatus"] == "verified":
            require(str(rule.get("sourceUrl", "")).startswith("https://"), "verified rule needs source")
        by_area[identifier(rule.get("areaId"), "areaId")].append(rule)
    for row in (*courses, *plans):
        identifier(row.get("courseCode"), "courseCode")
        require(row.get("status") in _STATES, "unknown course status")
        require(row.get("recognitionStatus") in {"approved", "needs_review", "rejected"},
                "unknown course recognition status")
    completed = _course_candidates(courses, {"completed"})
    future = _course_candidates((*courses, *plans), {"registered", "planned"})
    points = indexed(points if points is not None else [], "recordId")
    evidence = indexed(evidence if evidence is not None else [], "recordId")
    areas = [_evaluate_area(area, rules, profile, ledger_complete, completed, future, points, evidence)
             for area, rules in by_area.items()]
    return {
        "rulesVersion": ruleset["version"],
        "pendingRecognitionCourseCodes": sorted({row["courseCode"] for row in courses
                                                  if row["status"] == "completed"
                                                  and row["recognitionStatus"] == "needs_review"}),
        "status": "needs_review" if not areas or any(row["status"] == "needs_review" for row in areas)
                  else "requirements_pending" if any(row["status"] == "missing" for row in areas)
                  else "modeled_requirements_met",
        "areas": areas,
        "missingRequirements": [
            {"ruleId": row["ruleId"], "areaId": row["areaId"], "courseCode": row["courseCode"],
             "courseTitle": row["courseTitle"],
             "reason": row["reason"], "sourceStatus": row["sourceStatus"], "sources": row["sources"]}
            for row in areas
            if row["status"] == "missing" and row.get("courseCode")
            and row.get("projectedRemaining") is not None and row["projectedRemaining"] > 0
        ],
    }
