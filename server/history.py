"""학생 이력(W2-JG-02). 직접 입력과 CSV에서 고른 행이 같은 경로로 들어오며 항상 전체를 한 번에 바꾼다.

CSV는 브라우저가 읽는다. 원본 파일과 쓰지 않는 열은 서버로 오지 않는다. 인정 여부는 서버만 정한다.
"""
import json

from . import db, sessions
from .errors import ApiError

RECOGNIZED_FIELDS = ("term", "credits", "category", "trackSlot", "status")


def ledger(conn, student_id):
    row = conn.execute("SELECT record_json FROM academic_ledgers WHERE student_id = ?", (student_id,)).fetchone()
    return json.loads(row["record_json"]) if row else {"courses": [], "evidence": [], "complete": []}


def _key(course):
    # 같은 과목이라도 학기가 다르면 재수강일 수 있어 다른 기록이다.
    return course["term"], course["courseCode"].upper()


def _stored(conn, scope):
    row = conn.execute("SELECT version, record_json FROM histories WHERE owner_id = ? AND student_id = ?",
                       (scope.owner_id, scope.student_id)).fetchone()
    if row is None:
        return {"version": 0, "goal": None, "interests": [], "courses": [], "activities": []}
    return {"version": row["version"], **json.loads(row["record_json"])}


def get(conn, scope):
    """인정 여부는 저장하지 않고 볼 때마다 서버 원장과 대조한다. 원장과 모든 값이 같을 때만 approved다."""
    official = {_key(c): c for c in ledger(conn, scope.student_id)["courses"]}
    stored = _stored(conn, scope)
    school = {_key(c):c for c in stored.get("_school",{}).get("grades",{}).get("courses",[])}

    def status(course):
        same = school.get(_key(course)) or official.get(_key(course))
        return "approved" if same and all(same[f] == course[f] for f in RECOGNIZED_FIELDS) else "needs_review"
    return {"studentId": scope.student_id, **{k:v for k,v in stored.items() if k!='_school'},
            "courses": [{**c, "recognitionStatus": status(c)} for c in stored["courses"]]}


def _with_ids(field, rows, current):
    known, used = {r["recordId"] for r in current}, set()
    for n, row in enumerate(rows):
        if row["recordId"] is None:
            row["recordId"] = db.new_id()
        elif row["recordId"] not in known or row["recordId"] in used:
            raise ApiError(400, "UNKNOWN_RECORD", "저장된 이력에 없거나 두 번 보낸 recordId입니다. 새 기록은 recordId 없이 보내세요.",
                           {"field": field, "rows": [n]})
        used.add(row["recordId"])
    return rows


def replace(conn, scope, change, now):
    sessions.expect_student(scope, change["studentId"])
    seen = {}
    for n, course in enumerate(change["courses"]):
        if (first := seen.setdefault(_key(course), n)) != n:
            raise ApiError(400, "DUPLICATE_RECORD", "같은 학기에 같은 과목이 두 번 있습니다.",
                           {"field": "courses", "rows": [first, n]})
    with db.transaction(conn):
        current = _stored(conn, scope)
        if current["version"] != change["expectedVersion"]:
            raise ApiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 수정됐습니다. 다시 불러온 뒤 수정하세요.",
                           {"currentVersion": current["version"]})
        record = {"goal": change["goal"], "interests": change["interests"],
                  "courses": _with_ids("courses", change["courses"], current["courses"]),
                  "activities": _with_ids("activities", change["activities"], current["activities"])}
        if "_school" in change or "_school" in current:
            record["_school"] = change.get("_school", current.get("_school"))
        conn.execute("INSERT INTO histories VALUES (?, ?, ?, ?, ?) ON CONFLICT (owner_id, student_id) DO UPDATE SET "
                     "version = excluded.version, record_json = excluded.record_json, updated_at = excluded.updated_at",
                     (scope.owner_id, scope.student_id, current["version"] + 1, json.dumps(record, ensure_ascii=False), db.iso(now)))
    return get(conn, scope)
