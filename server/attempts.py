"""서버 채점과 시도 기록. 정답 여부는 저장된 문항 version으로만 판단한다."""
import json

from . import db, documents
from .errors import ApiError, not_found

SELECT = """SELECT a.*, q.course_id, q.document_id, v.prompt, v.options_json, v.correct_option_id, v.explanation,
                   v.sources_json,
                   row_number() OVER (PARTITION BY a.quest_id ORDER BY a.rowid) AS attempt_number,
                   row_number() OVER (PARTITION BY a.quest_id ORDER BY a.rowid DESC) AS recency, a.rowid AS seq
            FROM attempts a JOIN quests q ON q.quest_id = a.quest_id
            JOIN quest_versions v ON v.quest_id = a.quest_id AND v.version = a.quest_version
            WHERE a.owner_id = ? AND a.student_id = ?"""


def _public(row):
    return {"attemptId": row["attempt_id"], "studentId": row["student_id"], "courseId": row["course_id"],
            "documentId": row["document_id"], "questId": row["quest_id"], "questVersion": row["quest_version"],
            "attemptNumber": row["attempt_number"], "isLatest": row["recency"] == 1, "prompt": row["prompt"],
            "options": json.loads(row["options_json"]), "selectedOptionId": row["selected_option_id"],
            "correctOptionId": row["correct_option_id"], "isCorrect": bool(row["is_correct"]),
            "feedback": row["explanation"], "sources": json.loads(row["sources_json"]),
            "submittedAt": row["submitted_at"]}


def get(conn, scope, attempt_id):
    row = conn.execute(f"SELECT * FROM ({SELECT}) WHERE attempt_id = ?",
                       (scope.owner_id, scope.student_id, attempt_id)).fetchone()
    if row is None:
        raise not_found("ATTEMPT")
    return _public(row)


def list_all(conn, scope, course_id=None):
    if course_id is not None:
        documents.require_course(conn, scope, course_id)
    return [_public(r) for r in conn.execute(
        f"SELECT * FROM ({SELECT}) WHERE course_id = coalesce(?, course_id) ORDER BY seq DESC",
        (scope.owner_id, scope.student_id, course_id))]


def submit(conn, scope, quest_id, version, option_id, request_id, now):
    """반환: (시도, 새로 만들었는지). 같은 clientRequestId는 처음 저장한 시도를 그대로 돌려준다."""
    with db.transaction(conn):
        seen = conn.execute("SELECT * FROM attempts WHERE owner_id = ? AND client_request_id = ?",
                            (scope.owner_id, request_id)).fetchone()
        if seen:
            if (seen["student_id"], seen["quest_id"], seen["quest_version"], seen["selected_option_id"]) != (
                    scope.student_id, quest_id, version, option_id):
                raise ApiError(409, "REQUEST_ID_REUSED", "같은 clientRequestId로 다른 답안을 보낼 수 없습니다.")
            return get(conn, scope, seen["attempt_id"]), False
        quest = conn.execute("""SELECT q.current_version, v.status, v.options_json, v.correct_option_id FROM quests q
                                JOIN quest_versions v ON v.quest_id = q.quest_id AND v.version = q.current_version
                                WHERE q.quest_id = ? AND q.owner_id = ? AND q.student_id = ?""",
                             (quest_id, scope.owner_id, scope.student_id)).fetchone()
        if quest is None:
            raise not_found("QUEST")
        if quest["current_version"] != version:
            raise ApiError(409, "VERSION_CONFLICT", "문항이 수정됐습니다. 새 문항을 불러오세요.",
                           {"currentVersion": quest["current_version"]})
        if quest["status"] != "approved":
            raise ApiError(409, "QUEST_NOT_APPROVED", "승인된 문항만 풀 수 있습니다.")
        if option_id not in {o["optionId"] for o in json.loads(quest["options_json"])}:
            raise ApiError(400, "UNKNOWN_OPTION", "이 문항에 없는 선지입니다.")
        attempt_id = db.new_id()
        conn.execute("INSERT INTO attempts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                     (attempt_id, scope.owner_id, scope.student_id, quest_id, version, option_id,
                      int(option_id == quest["correct_option_id"]), request_id, db.iso(now)))
        return get(conn, scope, attempt_id), True
