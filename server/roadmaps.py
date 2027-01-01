"""로드맵 저장과 선한 도메인(domain.planning) 호출. 학사 규칙은 여기서 계산하지 않는다."""
import json

from domain.planning import calculate_credits, list_applicable_catalog

from . import catalog as course_catalog, db, history, sessions
from .config import FIRST_PLAN_TERM
from .errors import ApiError, not_found
from .seed import write_items

KEPT_VERSIONS = 30


def dataset(conn, scope=None):
    """scope를 주면 그 학생이 직접 적은 과목까지 넣는다. 주지 않으면 누구의 직접 입력 과목도 넣지 않는다."""
    def rows(table):
        return [json.loads(r["record_json"]) for r in conn.execute(f"SELECT record_json FROM {table} ORDER BY rowid")]
    courses = [json.loads(r["record_json"]) for r in conn.execute(
        "SELECT c.record_json FROM courses c LEFT JOIN custom_courses x USING (course_id) "
        "WHERE x.course_id IS NULL OR (x.owner_id = ? AND x.student_id = ?) ORDER BY c.rowid",
        (scope and scope.owner_id, scope and scope.student_id))]
    return {"students": rows("students"), "courses": courses, "roadmaps": [],
            "rules": rows("rules"), "calendar": rows("calendar")}


def own_rules(student, data):
    """실제 교과를 쓰는 학생에게는 시연용 규칙과 일정을 적용하지 않는다."""
    if student.get("catalogMode") != "school_reference":
        return data
    return {**data, **{key: [r for r in data[key] if r["sourceStatus"] != "synthetic"] for key in ("rules", "calendar")}}


def catalog(conn, scope, on):
    student = sessions.student(conn, scope.student_id)
    described = course_catalog.describe(conn, student)
    data = own_rules(student, dataset(conn, scope))
    if student.get("catalogMode") == "school_reference":
        data["courses"] = [c for c in data["courses"] if c["sourceStatus"] != "synthetic" or c.get("custom")]
    else:  # 시연용 학생에게는 시간표에 없는 공식 교육과정 과목을 섞지 않는다.
        data["courses"] = [c for c in data["courses"] if c.get("custom") or described.get(c["courseId"], {}).get("offerings") or c["sourceStatus"] == "synthetic"]
    result = list_applicable_catalog(student, data, on=on)
    result["courses"] = [{**c, **describe_custom(c)} if c.get("custom") else
                         {**c, **described.get(c["courseId"], course_catalog.UNDESCRIBED)} for c in result["courses"]]
    result["tracks"] = course_catalog.track_refs(student, result["courses"])
    return result


def describe_custom(course):
    """직접 적은 과목의 이수구분·트랙은 학생이 고른 값이다. 개설 학기와 졸업 인정은 확인되지 않은 채로 둔다."""
    slot = course["custom"]["trackSlot"]
    return {**course_catalog.UNDESCRIBED, "category": course["custom"]["category"], "trackSlot": slot, "trackSlots": [slot] if slot else []}


def _load(conn, row):
    items = conn.execute("SELECT * FROM roadmap_items WHERE roadmap_id = ? ORDER BY position", (row["roadmap_id"],))
    activities = conn.execute("SELECT * FROM roadmap_activities WHERE roadmap_id = ? ORDER BY position", (row["roadmap_id"],))
    settings = conn.execute("SELECT max_credits FROM roadmap_settings WHERE roadmap_id = ?", (row["roadmap_id"],)).fetchone()
    return {"roadmapId": row["roadmap_id"], "studentId": row["student_id"], "version": row["version"],
            "sourceRoadmapId": row["source_roadmap_id"], "updatedAt": row["updated_at"], "maxCredits": settings and settings["max_credits"],
            "items": [{"itemId": i["item_id"], "courseId": i["course_id"], "term": i["term"], "kind": i["kind"],
                       "status": i["status"], "recognitionStatus": i["recognition_status"]} for i in items],
            "activities": [{"activityId": a["activity_id"], "kind": a["kind"], "title": a["title"], "term": a["term"]}
                           for a in activities]}


def list_all(conn, scope):
    return [_load(conn, r) for r in conn.execute(
        "SELECT * FROM roadmaps WHERE owner_id = ? AND student_id = ? ORDER BY updated_at DESC, roadmap_id",
        (scope.owner_id, scope.student_id)).fetchall()]


def get(conn, scope, roadmap_id):
    row = conn.execute("SELECT * FROM roadmaps WHERE roadmap_id = ? AND owner_id = ? AND student_id = ?",
                       (roadmap_id, scope.owner_id, scope.student_id)).fetchone()
    if row is None:
        raise not_found("ROADMAP")
    return _load(conn, row)


def _plannable(term):
    if term < FIRST_PLAN_TERM:
        raise ApiError(400, "PLAN_TERM_PAST", f"{FIRST_PLAN_TERM}부터 계획할 수 있습니다. 지난 학기는 이력에 적으세요.",
                       {"firstPlanTerm": FIRST_PLAN_TERM})


def _merge(current, incoming):
    """클라이언트 항목에 서버 값을 채운다. 인정 상태는 서버만 정하며, 내용이 바뀐 항목은 다시 확인 대상이 된다."""
    known = {i["itemId"]: i for i in current}
    result = []
    for item in incoming:
        old = known.get(item["itemId"]) if item.get("itemId") else None
        if item.get("itemId") and old is None:
            raise ApiError(400, "UNKNOWN_ITEM", "이 로드맵에 없는 itemId입니다. 새 항목은 itemId 없이 보내세요.")
        unchanged = old and all(old[k] == item[k] for k in ("courseId", "term", "kind", "status"))
        if item["status"] == "planned" and not unchanged:  # 예전에 저장한 지난 학기 계획은 다른 수정을 막지 않는다.
            _plannable(item["term"])
        result.append({**item, "itemId": old["itemId"] if old else db.new_id(),
                       "recognitionStatus": old["recognitionStatus"] if unchanged else "needs_review"})
    return result


def _save_activities(conn, roadmap_id, current, incoming):
    known = {a["activityId"]: a for a in current}
    rows = []
    for n, activity in enumerate(incoming):
        old = known.pop(activity["activityId"], None) if activity["activityId"] else None
        if activity["activityId"] and old is None:
            raise ApiError(400, "UNKNOWN_ACTIVITY", "이 로드맵에 없거나 두 번 보낸 activityId입니다. 새 활동은 activityId 없이 보내세요.")
        if activity != old:
            _plannable(activity["term"])
        rows.append((activity["activityId"] or db.new_id(), roadmap_id, n, activity["kind"], activity["title"], activity["term"]))
    conn.execute("DELETE FROM roadmap_activities WHERE roadmap_id = ?", (roadmap_id,))
    conn.executemany("INSERT INTO roadmap_activities VALUES (?, ?, ?, ?, ?, ?)", rows)


def _save(conn, scope, roadmap_id, version, items):
    plan = {"roadmapId": roadmap_id, "studentId": scope.student_id, "version": version, "items": items}
    # 도메인 검증(과목 참조·학기 형식·중복 ID)을 통과한 계획만 저장한다.
    calculate_credits(sessions.student(conn, scope.student_id), plan, dataset(conn, scope)["courses"])
    write_items(conn, roadmap_id, items)


def create(conn, scope, items, now):
    roadmap_id = db.new_id()
    with db.transaction(conn):
        conn.execute("INSERT INTO roadmaps VALUES (?, ?, ?, 1, NULL, ?)",
                     (roadmap_id, scope.owner_id, scope.student_id, db.iso(now)))
        _save(conn, scope, roadmap_id, 1, _merge([], items))
    return get(conn, scope, roadmap_id)


def _expect(current, expected):
    if current["version"] != expected:
        raise ApiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 수정됐습니다. 다시 불러온 뒤 수정하세요.",
                       {"currentVersion": current["version"]})


def _keep(conn, roadmap, reason=None):
    """저장본 하나를 이력에 남긴다. 이미 남긴 저장본은 고치지 않는다."""
    record = {"items": roadmap["items"], "activities": roadmap["activities"]}
    conn.execute("INSERT INTO roadmap_versions VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
                 (roadmap["roadmapId"], roadmap["version"], roadmap["updatedAt"], reason, json.dumps(record, ensure_ascii=False)))


def versions(conn, scope, roadmap_id):
    """저장본 이력, 최근 것부터. 이 기능이 생기기 전의 저장본은 지금 것만 있다."""
    current = get(conn, scope, roadmap_id)
    rows = [{"version": r["version"], "savedAt": r["saved_at"], "reason": r["reason"], **json.loads(r["record_json"])} for r in conn.execute(
        "SELECT * FROM roadmap_versions WHERE roadmap_id = ? ORDER BY version DESC", (roadmap_id,))]
    if not rows or rows[0]["version"] != current["version"]:
        rows.insert(0, {"version": current["version"], "savedAt": current["updatedAt"], "reason": None,
                        "items": current["items"], "activities": current["activities"]})
    return rows


def set_limit(conn, scope, roadmap_id, max_credits):
    """학생이 정한 학기당 최대 학점. 계획의 내용이 아니므로 version은 그대로다."""
    with db.transaction(conn):
        get(conn, scope, roadmap_id)
        conn.execute("INSERT INTO roadmap_settings (roadmap_id, max_credits) VALUES (?, ?) ON CONFLICT (roadmap_id) DO UPDATE SET "
                     "max_credits = excluded.max_credits", (roadmap_id, max_credits))
    return get(conn, scope, roadmap_id)


def update(conn, scope, roadmap_id, change, now):
    """과목과 활동을 한 transaction, 한 version으로 저장한다. 추천을 승인할 때도 이 경로만 쓴다. 바꾸기 전 저장본은 이력에 남는다."""
    expected = change["expectedVersion"]
    with db.transaction(conn):
        current = get(conn, scope, roadmap_id)
        _expect(current, expected)
        if change["expectedHistoryVersion"] is not None:
            version = history.get(conn, scope)["version"]
            if version != change["expectedHistoryVersion"]:
                raise ApiError(409, "HISTORY_CHANGED", "추천을 받은 뒤 이력이 바뀌었습니다. 추천을 다시 불러오세요.",
                               {"currentHistoryVersion": version})
        _keep(conn, current)
        _save(conn, scope, roadmap_id, expected + 1, _merge(current["items"], change["items"]))
        if change["activities"] is not None:
            _save_activities(conn, roadmap_id, current["activities"], change["activities"])
        conn.execute("UPDATE roadmaps SET version = ?, updated_at = ? WHERE roadmap_id = ?",
                     (expected + 1, db.iso(now), roadmap_id))
        saved = get(conn, scope, roadmap_id)
        _keep(conn, saved, change["reason"])
        conn.execute("DELETE FROM roadmap_versions WHERE roadmap_id = ? AND version <= ?", (roadmap_id, saved["version"] - KEPT_VERSIONS))
    return saved


def delete(conn, scope, roadmap_id, expected):
    with db.transaction(conn):
        _expect(get(conn, scope, roadmap_id), expected)
        conn.execute("DELETE FROM roadmaps WHERE roadmap_id = ?", (roadmap_id,))


def learning_actions(conn, scope):
    """승인됐지만 아직 풀지 않은 문항을 과목별 학습 행동으로 도메인에 넘긴다."""
    rows = conn.execute("""
        SELECT q.course_id, count(*) AS n FROM quests q
        JOIN quest_versions v ON v.quest_id = q.quest_id AND v.version = q.current_version AND v.status = 'approved'
        WHERE q.owner_id = ? AND q.student_id = ? AND NOT EXISTS (
          SELECT 1 FROM attempts a WHERE a.quest_id = q.quest_id AND a.quest_version = q.current_version)
        GROUP BY q.course_id""", (scope.owner_id, scope.student_id))
    return [{"actionId": f"learning:{r['course_id']}", "courseId": r["course_id"], "kind": "learning",
             "reason": f"승인한 문항 {r['n']}개를 아직 풀지 않았습니다.", "sourceStatus": "verified"} for r in rows]


def point_records(conn, scope):
    return [{"recordId": r["record_id"], "points": r["points"], "status": r["status"]} for r in conn.execute(
        "SELECT * FROM point_records WHERE owner_id = ? AND student_id = ?", (scope.owner_id, scope.student_id))]
