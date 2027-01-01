"""과목 소감. 학생이 남긴 소감을 저장하고 과목마다의 추천 근거로 바꾼다. 무엇이 근거가 되는지는 domain.planning.reflections가 정한다.

소감은 학기와 과목코드로 찾는다. 학교 자료를 다시 불러와 이력의 recordId가 바뀌어도 남아 있어야 하기 때문이다. AI에는 보내지 않는다.
"""
import json

from domain.planning import reflections as rules
from trackfit_courses.engine import ObjectiveIndex

from . import catalog, course_facts, db, history, sessions
from .errors import ApiError
from .topics import words

COURSE = ("term", "courseCode", "title", "credits", "category", "trackSlot", "status")


def _stored(conn, scope):
    row = conn.execute("SELECT version, record_json FROM course_reflections WHERE owner_id = ? AND student_id = ?",
                       (scope.owner_id, scope.student_id)).fetchone()
    return (row["version"], json.loads(row["record_json"])) if row else (0, [])


def _key(row):
    return row["term"], row["courseCode"].upper()


def _told(mine):
    """소감을 남길 수 있는 과목. 취소한 과목만 뺀다."""
    return [course for course in mine["courses"] if course["status"] != "cancelled"]


def view(conn, scope):
    """이력의 과목마다 남긴 소감. 이력에서 없어진 과목의 소감은 추천에 쓰지 않고, 학생이 보고 지울 수 있게 status 없이 준다."""
    version, saved = _stored(conn, scope)
    left = {_key(row): row for row in saved}
    courses = [{**{key: course[key] for key in COURSE}, "reflection": left.pop(_key(course), {}).get("reflection")} for course in _told(history.get(conn, scope))]
    courses += [{**{key: row.get(key) for key in COURSE}, "reflection": row["reflection"]} for row in left.values()]
    return {"studentId": scope.student_id, "version": version, "courses": courses}


def rows(conn, scope, mine):
    """추천에 쓰는 소감 [{"term", "courseCode", "title", "feeling", "liked", "disliked", "topic"}]."""
    titles = {_key(course): course["title"] for course in _told(mine)}
    return [{"term": row["term"], "courseCode": row["courseCode"], "title": titles[_key(row)], **row["reflection"]}
            for row in _stored(conn, scope)[1] if _key(row) in titles]


def save(conn, scope, change, now):
    """과목 하나의 소감만 바꾸고 나머지는 그대로 둔다. reflection이 null이면 지운다."""
    sessions.expect_student(scope, change["studentId"])
    with db.transaction(conn):
        version, saved = _stored(conn, scope)
        course = next((c for c in _told(history.get(conn, scope)) if _key(c) == _key(change)), None)
        if change["reflection"] and course is None:
            raise ApiError(400, "UNKNOWN_COURSE", "지금 내 이력에 없는 과목입니다. 화면을 새로 고친 뒤 다시 남겨 주세요.")
        saved = [row for row in saved if _key(row) != _key(change)]
        if change["reflection"]:
            saved.append({"term": course["term"], "courseCode": course["courseCode"], "title": course["title"], "reflection": change["reflection"]})
        conn.execute("INSERT INTO course_reflections VALUES (?, ?, ?, ?, ?) ON CONFLICT (owner_id, student_id) DO UPDATE SET "
                     "version = excluded.version, record_json = excluded.record_json, updated_at = excluded.updated_at",
                     (scope.owner_id, scope.student_id, version + 1, json.dumps(saved, ensure_ascii=False), db.iso(now)))
    return view(conn, scope)


def notes(conn, told, courses):
    """과목마다 소감에서 나온 근거 {과목코드: [{"weight", "text"}]}. courses는 courseId와 title이 있는 과목이다."""
    felt = rules.gather([{**row, "words": words(row["topic"])} for row in told])
    if not any(felt.values()):
        return {}
    objectives, index, found = catalog.objectives(conn), ObjectiveIndex(), {}
    for course in courses:
        code, objective = course["courseId"], objectives.get(course["courseId"])
        tags = {row["tag"] for row in index.index({"courseId": code, "objectives": objective})["evidence"]}
        if reasons := rules.notes({"title": course["title"], "objective": objective, "tags": sorted(tags), "evaluation": course_facts.evaluation(code)}, felt):
            found[code] = reasons
    return found
