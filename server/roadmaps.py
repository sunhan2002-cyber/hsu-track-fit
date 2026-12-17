"""로드맵 저장과 선한 도메인(domain.planning) 호출. 학사 규칙은 여기서 계산하지 않는다."""
import json

from domain.planning import calculate_credits, evaluate_roadmap, list_applicable_catalog

from . import db, sessions
from .errors import ApiError, not_found
from .seed import write_items


def dataset(conn):
    def rows(table):
        return [json.loads(r["record_json"]) for r in conn.execute(f"SELECT record_json FROM {table} ORDER BY rowid")]
    return {"students": rows("students"), "courses": rows("courses"), "roadmaps": [],
            "rules": rows("rules"), "calendar": rows("calendar")}


def catalog(conn, scope, on):
    return list_applicable_catalog(sessions.student(conn, scope.student_id), dataset(conn), on=on)


def _load(conn, row):
    items = conn.execute("SELECT * FROM roadmap_items WHERE roadmap_id = ? ORDER BY position", (row["roadmap_id"],))
    return {"roadmapId": row["roadmap_id"], "studentId": row["student_id"], "version": row["version"],
            "sourceRoadmapId": row["source_roadmap_id"], "updatedAt": row["updated_at"],
            "items": [{"itemId": i["item_id"], "courseId": i["course_id"], "term": i["term"], "kind": i["kind"],
                       "status": i["status"], "recognitionStatus": i["recognition_status"]} for i in items]}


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


def _merge(current, incoming):
    """클라이언트 항목에 서버 값을 채운다. 인정 상태는 서버만 정하며, 내용이 바뀐 항목은 다시 확인 대상이 된다."""
    known = {i["itemId"]: i for i in current}
    result = []
    for item in incoming:
        old = known.get(item["itemId"]) if item.get("itemId") else None
        if item.get("itemId") and old is None:
            raise ApiError(400, "UNKNOWN_ITEM", "이 로드맵에 없는 itemId입니다. 새 항목은 itemId 없이 보내세요.")
        unchanged = old and all(old[k] == item[k] for k in ("courseId", "term", "kind", "status"))
        result.append({**item, "itemId": old["itemId"] if old else db.new_id(),
                       "recognitionStatus": old["recognitionStatus"] if unchanged else "needs_review"})
    return result


def _save(conn, scope, roadmap_id, version, items):
    plan = {"roadmapId": roadmap_id, "studentId": scope.student_id, "version": version, "items": items}
    # 도메인 검증(과목 참조·학기 형식·중복 ID)을 통과한 계획만 저장한다.
    calculate_credits(sessions.student(conn, scope.student_id), plan, dataset(conn)["courses"])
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


def update(conn, scope, roadmap_id, expected, items, now):
    with db.transaction(conn):
        current = get(conn, scope, roadmap_id)
        _expect(current, expected)
        _save(conn, scope, roadmap_id, expected + 1, _merge(current["items"], items))
        conn.execute("UPDATE roadmaps SET version = ?, updated_at = ? WHERE roadmap_id = ?",
                     (expected + 1, db.iso(now), roadmap_id))
    return get(conn, scope, roadmap_id)


def delete(conn, scope, roadmap_id, expected):
    with db.transaction(conn):
        _expect(get(conn, scope, roadmap_id), expected)
        conn.execute("DELETE FROM roadmaps WHERE roadmap_id = ?", (roadmap_id,))


def _learning_actions(conn, scope):
    """승인됐지만 아직 풀지 않은 문항을 과목별 학습 행동으로 도메인에 넘긴다."""
    rows = conn.execute("""
        SELECT q.course_id, count(*) AS n FROM quests q
        JOIN quest_versions v ON v.quest_id = q.quest_id AND v.version = q.current_version AND v.status = 'approved'
        WHERE q.owner_id = ? AND q.student_id = ? AND NOT EXISTS (
          SELECT 1 FROM attempts a WHERE a.quest_id = q.quest_id AND a.quest_version = q.current_version)
        GROUP BY q.course_id""", (scope.owner_id, scope.student_id))
    return [{"actionId": f"learning:{r['course_id']}", "courseId": r["course_id"], "kind": "learning",
             "reason": f"승인한 문항 {r['n']}개를 아직 풀지 않았습니다.", "sourceStatus": "verified"} for r in rows]


def evaluate(conn, scope, roadmap_id, now, max_credits=None, remaining_terms=None):
    plan = get(conn, scope, roadmap_id)
    points = [{"recordId": r["record_id"], "points": r["points"], "status": r["status"]} for r in conn.execute(
        "SELECT * FROM point_records WHERE owner_id = ? AND student_id = ?", (scope.owner_id, scope.student_id))]
    return evaluate_roadmap(sessions.student(conn, scope.student_id), plan, dataset(conn), now=now,
                            max_credits=max_credits, point_records=points, remaining_terms=remaining_terms,
                            learning_actions=_learning_actions(conn, scope))

