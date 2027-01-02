"""로드맵 저장과 선한 도메인(domain.planning) 호출. 학사 규칙은 여기서 계산하지 않는다."""
from itertools import count
import json

from domain.planning import applicable_records, calculate_credits

from . import catalog as course_catalog, db, history, sessions
from .config import FIRST_PLAN_TERM
from .errors import ApiError, not_found
from .seed import write_items

KEPT_VERSIONS = 30
MAX_PLANS = 10


def dataset(conn, scope=None):
    """scope를 주면 그 학생과 그 학생이 직접 적은 과목까지 넣는다. 주지 않으면 고를 수 있는 가상 학생만 있고 누구의 직접 입력 과목도 넣지 않는다."""
    def rows(table, *args):
        return [json.loads(r["record_json"]) for r in conn.execute(f"SELECT record_json FROM {table} ORDER BY rowid", args)]
    data = course_catalog.shared(conn)["data"]
    if not scope:
        return {**data, "students": rows("students WHERE is_synthetic = 1 AND json_extract(record_json, '$.demo.id') IS NULL")}
    own = rows("courses WHERE course_id IN (SELECT course_id FROM custom_courses WHERE owner_id = ? AND student_id = ?)", scope.owner_id, scope.student_id)
    return {**data, "students": [sessions.student(conn, scope.student_id)], "courses": [*data["courses"], *own]}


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
    result = applicable_records(student, data, on=on)
    result["courses"] = [{**c, **describe_custom(c)} if c.get("custom") else
                         {**c, **described.get(c["courseId"], course_catalog.UNDESCRIBED)} for c in result["courses"]]
    result["tracks"] = course_catalog.track_refs(student, result["courses"])
    result["schoolSystems"] = course_catalog.school_systems()
    return result


def describe_custom(course):
    """직접 적은 과목의 이수구분·트랙은 학생이 고른 값이다. 개설 학기와 졸업 인정은 확인되지 않은 채로 둔다."""
    slot = course["custom"]["trackSlot"]
    return {**course_catalog.UNDESCRIBED, "category": course["custom"]["category"], "trackSlot": slot, "trackSlots": [slot] if slot else []}


def _rows(conn, scope):
    """이 학생의 계획. 대표가 맨 앞이고 나머지는 최근에 고친 순서다."""
    return conn.execute(
        "SELECT r.*, s.max_credits, s.name FROM roadmaps r LEFT JOIN roadmap_settings s USING (roadmap_id) WHERE r.owner_id = ? AND r.student_id = ? "
        "ORDER BY coalesce(s.is_main, 0) DESC, r.updated_at DESC, r.roadmap_id", (scope.owner_id, scope.student_id)).fetchall()


def _load(conn, row, is_main):
    items = conn.execute("SELECT * FROM roadmap_items WHERE roadmap_id = ? ORDER BY position", (row["roadmap_id"],))
    activities = conn.execute("SELECT * FROM roadmap_activities WHERE roadmap_id = ? ORDER BY position", (row["roadmap_id"],))
    return {"roadmapId": row["roadmap_id"], "studentId": row["student_id"], "version": row["version"], "name": row["name"] or "1안", "isMain": is_main,
            "sourceRoadmapId": row["source_roadmap_id"], "updatedAt": row["updated_at"], "maxCredits": row["max_credits"],
            "items": [{"itemId": i["item_id"], "courseId": i["course_id"], "term": i["term"], "kind": i["kind"],
                       "status": i["status"], "recognitionStatus": i["recognition_status"]} for i in items],
            "activities": [{"activityId": a["activity_id"], "kind": a["kind"], "title": a["title"], "term": a["term"], "points": a["points"]}
                           for a in activities]}


def list_all(conn, scope):
    """첫 번째가 대표 계획이다."""
    return [_load(conn, row, n == 0) for n, row in enumerate(_rows(conn, scope))]


def main(conn, scope):
    """졸업 점검, 이번 주 할 일, 추천이 쓰는 대표 계획. 계획이 없으면 None이다."""
    rows = _rows(conn, scope)
    return _load(conn, rows[0], True) if rows else None


def get(conn, scope, roadmap_id):
    found = next(((n, row) for n, row in enumerate(_rows(conn, scope)) if row["roadmap_id"] == roadmap_id), None)
    if found is None:
        raise not_found("ROADMAP")
    return _load(conn, found[1], found[0] == 0)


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


def _merge_activities(current, incoming):
    known, result = {a["activityId"]: a for a in current}, []
    for activity in incoming:
        old = known.pop(activity["activityId"], None) if activity["activityId"] else None
        if activity["activityId"] and old is None:
            raise ApiError(400, "UNKNOWN_ACTIVITY", "이 로드맵에 없거나 두 번 보낸 activityId입니다. 새 활동은 activityId 없이 보내세요.")
        if activity != old:
            _plannable(activity["term"])
        result.append({**activity, "activityId": activity["activityId"] or db.new_id()})
    return result


def _save_activities(conn, roadmap_id, activities):
    conn.execute("DELETE FROM roadmap_activities WHERE roadmap_id = ?", (roadmap_id,))
    conn.executemany("INSERT INTO roadmap_activities VALUES (?, ?, ?, ?, ?, ?, ?)", [
        (a["activityId"], roadmap_id, n, a["kind"], a["title"], a["term"], a["points"]) for n, a in enumerate(activities)])


def _save(conn, scope, roadmap_id, version, items):
    plan = {"roadmapId": roadmap_id, "studentId": scope.student_id, "version": version, "items": items}
    # 도메인 검증(과목 참조·학기 형식·중복 ID)을 통과한 계획만 저장한다.
    used = {item["courseId"] for item in items}
    calculate_credits(sessions.student(conn, scope.student_id), plan, [course for course in dataset(conn, scope)["courses"] if course["courseId"] in used])
    write_items(conn, roadmap_id, items)


def _set(conn, roadmap_id, **values):
    conn.execute("INSERT INTO roadmap_settings (roadmap_id) VALUES (?) ON CONFLICT DO NOTHING", (roadmap_id,))
    conn.execute(f"UPDATE roadmap_settings SET {', '.join(f'{column} = ?' for column in values)} WHERE roadmap_id = ?", (*values.values(), roadmap_id))


def _set_main(conn, scope, roadmap_id):
    conn.execute("UPDATE roadmap_settings SET is_main = 0 WHERE roadmap_id IN (SELECT roadmap_id FROM roadmaps WHERE owner_id = ? AND student_id = ?)",
                 (scope.owner_id, scope.student_id))
    _set(conn, roadmap_id, is_main=1)


def _unused(name, others):
    if name in {plan["name"] for plan in others}:
        raise ApiError(409, "PLAN_NAME_TAKEN", "같은 이름의 계획이 이미 있습니다. 다른 이름을 적어 주세요.")
    return name


def create(conn, scope, new, now):
    """새 계획. copyFrom이 있으면 그 계획의 학점 상한과, 보내지 않은 과목·활동을 그대로 가져온다. 대표 계획은 바뀌지 않고, 처음 만든 계획만 대표가 된다."""
    roadmap_id = db.new_id()
    with db.transaction(conn):
        mine = list_all(conn, scope)
        if len(mine) >= MAX_PLANS:
            raise ApiError(409, "PLAN_LIMIT", f"계획은 {MAX_PLANS}개까지 둘 수 있습니다. 쓰지 않는 계획을 지우고 다시 만드세요.", {"maximum": MAX_PLANS})
        source = get(conn, scope, new["copyFrom"]) if new["copyFrom"] else {"items": [], "activities": [], "maxCredits": None}
        names = {plan["name"] for plan in mine}
        name = _unused(new["name"], mine) if new["name"] else next(f"{n}안" for n in count(len(mine) + 1) if f"{n}안" not in names)
        items = source["items"] if new["items"] is None else _merge(source["items"], new["items"])
        activities = source["activities"] if new["activities"] is None else _merge_activities(source["activities"], new["activities"])
        conn.execute("INSERT INTO roadmaps VALUES (?, ?, ?, 1, NULL, ?)",
                     (roadmap_id, scope.owner_id, scope.student_id, db.iso(now)))
        _save(conn, scope, roadmap_id, 1, [{**item, "itemId": db.new_id()} for item in items])
        _save_activities(conn, roadmap_id, [{**activity, "activityId": db.new_id()} for activity in activities])
        _set(conn, roadmap_id, name=name, max_credits=source["maxCredits"])
        _set_main(conn, scope, mine[0]["roadmapId"] if mine else roadmap_id)
        _keep(conn, get(conn, scope, roadmap_id), new["reason"] or (f"{source['name']}에서 복사함" if new["copyFrom"] else None))
    return get(conn, scope, roadmap_id)


def expect_version(current, expected):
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


def set_settings(conn, scope, roadmap_id, change):
    """이름, 학기당 최대 학점, 대표 지정 가운데 보낸 것만 바꾼다. 계획의 내용이 아니므로 version은 그대로다."""
    with db.transaction(conn):
        get(conn, scope, roadmap_id)
        if change.get("name"):
            _set(conn, roadmap_id, name=_unused(change["name"], [plan for plan in list_all(conn, scope) if plan["roadmapId"] != roadmap_id]))
        if "maxCredits" in change:
            _set(conn, roadmap_id, max_credits=change["maxCredits"])
        if change.get("isMain"):
            _set_main(conn, scope, roadmap_id)
    return get(conn, scope, roadmap_id)


def update(conn, scope, roadmap_id, change, now):
    """과목과 활동을 한 transaction, 한 version으로 저장한다. 추천을 승인할 때도 이 경로만 쓴다. 바꾸기 전 저장본은 이력에 남는다."""
    expected = change["expectedVersion"]
    with db.transaction(conn):
        current = get(conn, scope, roadmap_id)
        expect_version(current, expected)
        if change["expectedHistoryVersion"] is not None:
            version = history.get(conn, scope)["version"]
            if version != change["expectedHistoryVersion"]:
                raise ApiError(409, "HISTORY_CHANGED", "추천을 받은 뒤 이력이 바뀌었습니다. 추천을 다시 불러오세요.",
                               {"currentHistoryVersion": version})
        _keep(conn, current)
        _save(conn, scope, roadmap_id, expected + 1, _merge(current["items"], change["items"]))
        if change["activities"] is not None:
            _save_activities(conn, roadmap_id, _merge_activities(current["activities"], change["activities"]))
        conn.execute("UPDATE roadmaps SET version = ?, updated_at = ? WHERE roadmap_id = ?",
                     (expected + 1, db.iso(now), roadmap_id))
        saved = get(conn, scope, roadmap_id)
        _keep(conn, saved, change["reason"])
        conn.execute("DELETE FROM roadmap_versions WHERE roadmap_id = ? AND version <= ?", (roadmap_id, saved["version"] - KEPT_VERSIONS))
    return saved


def delete(conn, scope, roadmap_id, expected):
    """대표 계획을 지우면 남은 것 가운데 가장 최근에 고친 계획이 대표가 된다."""
    with db.transaction(conn):
        expect_version(get(conn, scope, roadmap_id), expected)
        conn.execute("DELETE FROM roadmaps WHERE roadmap_id = ?", (roadmap_id,))
        if rest := _rows(conn, scope):
            _set_main(conn, scope, rest[0]["roadmap_id"])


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
