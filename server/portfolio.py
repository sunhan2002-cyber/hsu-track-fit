"""포트폴리오. 이수 결과와 활동을 모으고, 학생이 쓴 소개와 대표 경험을 저장한다.

이름과 연락처는 받지도 저장하지도 않고, 성적은 학생이 넣겠다고 했을 때만 보낸다. 미이수와 수강 중인 과목은 싣지 않는다. AI를 쓰지 않는다.
"""
import json

from domain.planning import portfolio as rules
from domain.planning.tracks import load_facts
from trackfit_courses.engine import ObjectiveIndex

from . import catalog, course_facts, db, graduation, history, school_records, sessions
from .errors import ApiError

EMPTY = {"intro": "", "entries": []}
_TERM_ENDS = {"1": "06", "S": "08", "2": "12", "W": "13"}


def _stored(conn, scope):
    row = conn.execute("SELECT version, record_json FROM portfolios WHERE owner_id = ? AND student_id = ?", (scope.owner_id, scope.student_id)).fetchone()
    return (row["version"], json.loads(row["record_json"])) if row else (0, EMPTY)


def _course_key(course):
    return f"course:{course['term']}:{course['courseCode'].upper()}"


def _activity_key(activity):
    return f"activity:{activity['recordId']}"


def _written(scope, version, record):
    return {"studentId": scope.student_id, "version": version, **record}


def save(conn, scope, change, now):
    """소개와 경험을 통째로 바꾼다. 경험의 이름과 학기는 이력의 값을 쓰고, 이력에서 없어진 기록의 글은 학생이 지울 때까지 그대로 둔다."""
    sessions.expect_student(scope, change["studentId"])
    with db.transaction(conn):
        version, saved = _stored(conn, scope)
        if version != change["expectedVersion"]:
            raise ApiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 수정됐습니다. 다시 불러온 뒤 수정하세요.", {"currentVersion": version})
        mine = history.get(conn, scope)
        known = {entry["key"]: entry for entry in saved["entries"]}
        known.update({_course_key(c): c for c in rules.finished(mine["courses"])}, **{_activity_key(a): a for a in mine["activities"]})
        if any(entry["key"] not in known for entry in change["entries"]):
            raise ApiError(400, "UNKNOWN_RECORD", "지금 내 이력에 없는 기록입니다. 화면을 새로 고친 뒤 다시 고르세요.")
        record = {"intro": change["intro"], "entries": [
            {"key": entry["key"], "title": known[entry["key"]]["title"], "term": known[entry["key"]]["term"], "text": entry["text"]} for entry in change["entries"]]}
        conn.execute("INSERT INTO portfolios VALUES (?, ?, ?, ?, ?) ON CONFLICT (owner_id, student_id) DO UPDATE SET "
                     "version = excluded.version, record_json = excluded.record_json, updated_at = excluded.updated_at",
                     (scope.owner_id, scope.student_id, version + 1, json.dumps(record, ensure_ascii=False), db.iso(now)))
    return _written(scope, version + 1, record)


def _averages(courses, printed):
    """정규학기의 평균평점. 학교 화면에 적힌 값을 먼저 쓰고, 성적이 덜 나온 학기는 뺀다."""
    found = {}
    for term in {c["term"] for c in courses if c["term"][5] in "12"}:
        mine = [c for c in courses if c["term"] == term]
        gpa = printed.get(term, {}).get("gpa") or (None if any(c["status"] == "registered" for c in mine) else school_records.average(mine))
        if gpa:
            found[term] = gpa
    return found


def _when(row):
    """최근 것이 앞에 오게 하는 값. 날짜가 없으면 학기의 끝 무렵으로 보고, 둘 다 없으면 맨 뒤다."""
    if row["date"]:
        return row["date"][:7]
    return f"{row['term'][:4]}-{_TERM_ENDS[row['term'][5]]}" if row["term"] else ""


def _activities(mine, points):
    """활동을 최근 것부터. 학교 비교과 기록에서 온 것은 학교가 적은 날짜와 포인트를 붙이고, 앱이 붙여 둔 안내문은 싣지 않는다."""
    notes = {a["url"]: a.get("summary") for a in points.get("activities") or ()}
    awards = {a["url"]: a for a in points.get("awards") or ()}
    rows = []
    for activity in mine["activities"]:
        url, award = activity["url"], awards.get(activity["url"], {})
        listed = url is not None and (url in notes or url in awards)
        rows.append({"key": _activity_key(activity), **{key: activity[key] for key in ("type", "title", "term", "url")}, "fromSchool": listed,
                     "date": award.get("date"), "points": award.get("points"),
                     "summary": None if listed and activity["summary"] == notes.get(url) else activity["summary"]})
    return sorted(rows, key=_when, reverse=True)


def _points(points):
    """학교 비교과 포털의 졸업 인정 포인트와 해마다 받은 포인트. 불러온 적이 없으면 None이다."""
    if not points:
        return None
    years = {}
    for award in points.get("awards") or ():
        if award["date"]:
            year = years.setdefault(award["date"][:4], {"year": award["date"][:4], "points": 0, "count": 0})
            year["points"] += award["points"]
            year["count"] += 1
    return {"recognized": points["recognizedPoints"], "years": [years[year] for year in sorted(years)]}


def _skills(conn, courses, mine):
    objectives, index, rows = catalog.objectives(conn), ObjectiveIndex(), []
    for course in courses:
        objective = objectives.get(course["courseCode"])
        tags = {row["tag"] for row in index.index({"courseId": course["courseCode"], "objectives": objective})["evidence"]}
        rows.append({"title": course["title"], "tags": sorted(tags), "evaluation": course_facts.evaluation(course["courseCode"])})
    return rules.skills(rows, mine["activities"])


def view(conn, scope, now, with_grades=False):
    """한 장에 실을 것 모두. 졸업 점검처럼 이력의 빠진 이수구분을 채워서 센다."""
    case, (version, written) = graduation.Case(conn, scope), _stored(conn, scope)
    student, mine, points = case.student, case.mine, case.school.get("points") or {}
    school = case.school["grades"] if case.school["status"] == "ready" else None
    total = school and (school.get("combined") or school["summary"])
    grades = {(c["term"], c["courseCode"].upper()): c["grade"] for c in school["courses"]} if school and with_grades else {}
    averages = _averages(school["courses"], school.get("termSummaries") or {}) if grades else {}
    done, facts = rules.finished(case.taken), load_facts()["byCode"]
    return {**_written(scope, version, written), "asOf": db.iso(now), "goal": mine["goal"] or student.get("goal"), "interests": mine["interests"],
            "student": {"isSynthetic": case.synthetic, "year": student.get("year"), "graduationMonth": student.get("graduationMonth"),
                        "tracks": [{"name": facts[code]["name"], "skills": facts[code]["skills"]}
                                   for code, _ in sorted(catalog.slots(student).items(), key=lambda pair: pair[1]) if code in facts]},
            "fromSchool": bool(school), "gpa": total["gpa"] if grades else None,
            "earnedCredits": total["earnedCredits"] if school else sum(c["credits"] for c in done),
            "terms": [{**row, "gpa": averages.get(row["term"])} for row in rules.terms(case.taken)],
            "courses": [{"key": _course_key(c), **{key: c[key] for key in ("term", "title", "credits", "category")}, "group": rules.group(c["category"]),
                         "fromSchool": c["recognitionStatus"] == "approved", "grade": grades.get((c["term"], c["courseCode"].upper()))}
                        for c in done],
            "activities": _activities(mine, points), "points": _points(points), "skills": _skills(conn, done, mine),
            "checkedAt": case.school["checkedAt"]}
