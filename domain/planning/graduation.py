"""Evaluate adopted graduation rules against normalized, student-scoped records."""

from collections import defaultdict
from copy import deepcopy
from functools import lru_cache
import json
from pathlib import Path

from .engine import identifier, indexed, number, require


_DATA = Path(__file__).resolve().parents[2] / "data" / "academic" / "graduation-w2.json"
_METRICS = {"credits", "course", "points", "evidence"}
_STATES = {"completed", "registered", "planned", "failed", "cancelled"}
_CSE_TRACKS = {"V021", "V022", "V023", "V024"}


@lru_cache(maxsize=1)
def _bundles():
    """한 번만 읽어 함께 쓰는 원본. 계획을 바꿔 가며 여러 번 점검하므로 파일을 다시 읽지 않는다. 고치지 않는다."""
    with _DATA.open(encoding="utf-8") as stream:
        return json.load(stream)


def load_rules(key):
    return deepcopy(_bundles()[key])


@lru_cache(maxsize=1)
def _programs():
    with _DATA.with_name("programs-2026.json").open(encoding="utf-8") as stream:
        return {row["code"]: row for row in json.load(stream) if row["code"]}


def _dual_scope(primary, secondary, programs, cohort):
    if primary == "Y011" and (type(cohort) is not int or cohort < 2025):
        return False
    # The timetable identifies programs. It cannot approve an individual pairing.
    return (isinstance(primary, str) and isinstance(secondary, str)
            and primary != secondary and primary in programs and secondary in programs
            and not primary.startswith(("W", "O")) and not secondary.startswith(("W", "O"))
            and primary != "Y070" and secondary != "Y011")


def _program_review(code, program):
    if code == "Y011":
        note = "승인 교육과정의 인정 범위와 운영위원회 이수 심의 결과를 확인하세요."
    elif code == "Y070":
        note = "컨소시엄 일반선택과 MD 이수분의 전공 인정 여부를 확인하세요."
    else:
        note = program["review"] or "해당 학생의 학번과 예외 적용을 학과에 확인하세요."
    return _unresolved(
        f"program_{code}", program["name"] + " 세부 이수 기준",
        f'{program["scope"]} {program["exceptions"]} {note}',
        [{"ruleId": program["ruleId"], "sourceUrl": program["source"]}],
    )


def evaluate_student_graduation(profile, *, courses, plans=(), points=None, evidence=None,
                                ledger_complete=(), synthetic=False):
    """Select supported rule bundles from a server-confirmed academic profile."""
    primary = profile.get("primaryTrackCode")
    secondary = profile.get("secondaryTrackCode")
    path = profile.get("programPath")
    programs = {} if synthetic else _programs()
    bundles = []
    if synthetic:
        require(path == "demo_dual", "synthetic evaluation requires a demo profile")
        bundles.append("demo")
    elif path == "regular_dual" and _dual_scope(primary, secondary, programs, profile.get("cohortYear")):
        bundles.append("regular-dual")
        if _CSE_TRACKS.intersection((primary, secondary)):
            bundles.extend(("cse-industry", "cse-capstone"))
        if "Y030" in (primary, secondary):
            bundles.append("ai-applied")
        if "Y040" in (primary, secondary):
            bundles.append("security-certification")
    elif path == "futureplus" and primary == "W020" and not secondary:
        bundles.append("hotel-capstone")

    selected = [_bundles()[key] for key in bundles]
    ruleset = {
        "version": "+".join(bundle["version"] for bundle in selected) or "unresolved-w2",
        "rules": [rule for bundle in selected for rule in bundle["rules"]],
    }
    result = evaluate_graduation(profile, ruleset, courses=courses, plans=plans, points=points,
                                 evidence=evidence, ledger_complete=ledger_complete)
    if programs:
        for code in dict.fromkeys(c for c in (primary, secondary) if isinstance(c, str)):
            if code in programs:
                result["areas"].append(_program_review(code, programs[code]))
                result["status"] = "needs_review"
    if not selected:
        result["areas"].append(_unresolved(
            "academic_scope", "학번·소속·트랙 적용 기준",
            "제1·제2트랙 코드와 이수 유형을 확인하세요. 자기설계전공은 제1트랙, 창업트랙은 제2트랙에만 적용합니다.",
        ))
    return result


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
        elif type(current) is not int or (field == "graduationMonth" and not 1 <= current % 100 <= 12):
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


def _matches(rule, code, allocation, *, unknown=False):
    """unknown=True also accepts a missing category or track: the course might belong to this requirement."""
    _, category, slot = allocation
    return (("courseCode" not in rule or code == rule["courseCode"])
            and ("trackSlot" not in rule or slot == rule["trackSlot"] or (unknown and slot is None))
            and ("categories" not in rule or category in rule["categories"] or (unknown and category is None)))


def _course_check(rule, candidates):
    contributions = []
    for code, allocations in candidates.items():
        values = {
            (1 if rule["metric"] == "course" else entry[0]) if _matches(rule, code, entry) else 0
            for entry in allocations
        }
        if len(values) > 1:
            return None
        contributions.append(values.pop())
    return sum(contributions)


def _unplaced(rule, completed):
    """Credits whose category or track is unknown. They are neither zero nor part of this requirement yet."""
    if rule["metric"] not in {"course", "credits"}:
        return 0
    return sum(1 if rule["metric"] == "course" else max(entry[0] for entry in allocations)
               for code, allocations in completed.items()
               if not any(_matches(rule, code, entry) for entry in allocations)
               and any(_matches(rule, code, entry, unknown=True) for entry in allocations))


def _credits_summary(rule, completed, future):
    # Completed records take precedence over future appearances of the same course.
    all_courses = {**future, **completed}
    return _course_check(rule, completed), _course_check(rule, all_courses)


def _amounts(rule, completed, future, points, evidence):
    if rule["metric"] in {"course", "credits"}:
        return _credits_summary(rule, completed, future)
    if rule["metric"] == "points":  # 예정 포인트는 예상치에만 더한다.
        approved, planned = (sum(number(row["points"], "points") for row in points.values() if row["status"] == status)
                             for status in ("approved", "planned"))
        return approved, approved + planned
    value = int(any(row.get("evidenceCode") == rule["evidenceCode"]
                    and row["status"] == "approved" for row in evidence.values()))
    return value, value


def _unresolved(area, label, reason, rules=()):
    rule = rules[0] if len(rules) == 1 else {}
    return {
        "areaId": area, "label": label, "status": "needs_review", "reason": reason,
        "ruleId": rule.get("ruleId"), "metric": rule.get("metric"),
        "sources": list(dict.fromkeys(r["sourceUrl"] for r in rules if r.get("sourceUrl"))),
        "sourceStatus": rule.get("sourceStatus", "needs_review"),
        "minimum": None, "courseCode": rule.get("courseCode"), "courseTitle": rule.get("courseTitle"),
        "confirmed": None, "projected": None, "remaining": None, "projectedRemaining": None,
        "remainingCourseCount": None,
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
    exemption = rule.get("exemptionCode")
    waived = exemption and any(row.get("evidenceCode") == exemption and row["status"] == "approved"
                               for row in evidence.values())
    if waived:
        minimum = 0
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
    elif confirmed < minimum and (unplaced := _unplaced(rule, completed)):
        unit = "과목" if metric == "course" else "학점"
        result["reason"] = (f"이수구분이나 트랙을 정하지 못한 이수 과목이 {float(unplaced):g}{unit} 더 있어 "
                            "남은 양을 정하지 않았습니다.")
    elif minimum == 0 or ledger in ledger_complete:
        remaining = max(0, minimum - confirmed)
        if waived:
            reason = rule["exemptionReason"]
        elif minimum == 0:
            reason = "이 학번 또는 졸업 시점에는 해당 추가 요건이 적용되지 않습니다."
        elif remaining == 0:
            reason = "확정 이수·증빙으로 기준을 충족했습니다."
        else:
            reason = f'{rule.get("courseTitle") or rule["label"]} 요건을 아직 충족하지 못했습니다.'
            # 공식 표가 같은 합계에 넣었지만 사람마다 인정 여부를 확인해야 하는 이수구분. 학점에 더하지 않고 말로만 알린다.
            if rule.get("reviewCategories") and _course_check({**rule, "categories": rule["reviewCategories"]}, completed):
                reason += f' {rule["reviewNote"]}'
        result.update(
            remaining=float(remaining),
            projectedRemaining=None if projected is None else float(max(0, minimum - projected)),
            remainingCourseCount=int(remaining) if metric == "course" else None,
            status="met" if remaining == 0 else "missing",
            reason=reason,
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
        if rule["sourceStatus"] == "verified" and not str(rule.get("sourceUrl", "")).startswith("https://"):
            rule = {**rule, "sourceUrl": None, "sourceStatus": "needs_review",
                    "reason": "공식 근거 링크를 확인해야 합니다."}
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
