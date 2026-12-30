"""문항 생성 요청·검수·버전·승인과 풀이용 조회."""
import hashlib
import json
import os

from trackfit_pdf import validate_question

from . import db, documents, engine_tasks, ledger
from .errors import ApiError, not_found

PROMPT_VERSION = "w1"


def ai_ready(settings, factory):
    if not os.environ.get("OPENAI_API_KEY"):
        return "AI_NOT_CONFIGURED"
    if not engine_tasks.adapter_supports_policy(factory, settings.policy["openai"]):
        return "AI_ADAPTER_NOT_READY"
    return None


def request_generation(conn, settings, factory, scope, document_id, page_numbers, now):
    policy = settings.policy["openai"]
    numbers = sorted(set(page_numbers))
    document = documents.find(conn, scope, document_id)
    if document["status"] != "ready":
        raise ApiError(409, "DOCUMENT_NOT_READY", "본문 추출이 끝난 자료만 문항을 만들 수 있습니다.")
    available = {r["page_number"] for r in conn.execute(
        "SELECT page_number FROM document_pages WHERE document_id = ?", (document_id,))}
    if not numbers or len(numbers) > policy["maxSelectedPages"] or not set(numbers) <= available:
        raise ApiError(400, "INVALID_PAGES", "이 자료의 쪽을 1개 이상, 허용 개수 이하로 고르세요.",
                       {"maxSelectedPages": policy["maxSelectedPages"]})
    if problem := ai_ready(settings, factory):
        raise ApiError(503, problem, "서버의 문항 생성 연결이 아직 준비되지 않았습니다.")
    dedupe = hashlib.sha256(json.dumps(
        [scope.owner_id, document_id, document["sha256"], numbers, policy["model"], PROMPT_VERSION]).encode()).hexdigest()
    with db.transaction(conn):
        documents.find(conn, scope, document_id)
        running = conn.execute("SELECT job_id, status FROM jobs WHERE dedupe_key = ? AND status IN ('queued', 'running')",
                               (dedupe,)).fetchone()
        if running:
            return {"documentId": document_id, "jobId": running["job_id"], "status": running["status"]}
        if conn.execute("SELECT 1 FROM career_cache WHERE status='running'").fetchone():
            raise ApiError(409,'AI_BUSY','진로 AI 작업이 진행 중입니다. 완료 후 시도하세요.')
        job_id = db.new_id()
        ledger.reserve(conn, settings.policy, job_id, scope.owner_id, now)
        conn.execute("INSERT INTO jobs (job_id, owner_id, student_id, document_id, stage, status, page_numbers_json, "
                     "dedupe_key, created_at) VALUES (?, ?, ?, ?, 'generate', 'queued', ?, ?, ?)",
                     (job_id, scope.owner_id, scope.student_id, document_id, json.dumps(numbers), dedupe, db.iso(now)))
    return {"documentId": document_id, "jobId": job_id, "status": "queued"}


def job(conn, scope, job_id):
    row = conn.execute("SELECT * FROM jobs WHERE job_id = ? AND owner_id = ? AND student_id = ?",
                       (job_id, scope.owner_id, scope.student_id)).fetchone()
    if row is None:
        raise not_found("JOB")
    ids = [r["quest_id"] for r in conn.execute("SELECT quest_id FROM quests WHERE job_id = ? ORDER BY rowid", (job_id,))]
    return {"jobId": job_id, "documentId": row["document_id"], "stage": row["stage"], "status": row["status"],
            "errorCode": row["error_code"], "questIds": ids, "createdAt": row["created_at"],
            "finishedAt": row["finished_at"]}


def errors_of(question, document, options_per_question):
    """엔진 검증에 첫 주 정책(선지 정확히 3개)을 더한다. 통과해도 정답이 맞다는 보장은 아니다."""
    errors = validate_question(question, document)
    if len(question["options"]) != options_per_question and "OPTION_COUNT" not in errors:
        errors.append("OPTION_COUNT")
    return errors


def insert_version(conn, quest_id, version, question, now):
    conn.execute("INSERT INTO quest_versions (quest_id, version, objective, prompt, options_json, correct_option_id, "
                 "explanation, sources_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)",
                 (quest_id, version, question["objective"], question["prompt"],
                  json.dumps(question["options"], ensure_ascii=False), question["correctOptionId"],
                  question["explanation"], json.dumps(question["sources"], ensure_ascii=False), db.iso(now)))


SELECT = """SELECT q.*, v.* FROM quests q
            JOIN quest_versions v ON v.quest_id = q.quest_id AND v.version = q.current_version
            WHERE q.owner_id = ? AND q.student_id = ?"""


def _content(row):
    return {"objective": row["objective"], "prompt": row["prompt"], "options": json.loads(row["options_json"]),
            "correctOptionId": row["correct_option_id"], "explanation": row["explanation"],
            "sources": json.loads(row["sources_json"])}


def _review(conn, settings, row):
    content = _content(row)
    ids = {"documentId": row["document_id"], "courseId": row["course_id"], "ownerId": row["owner_id"]}
    errors = errors_of({**content, **ids}, {**ids, "pages": documents.pages(conn, row["document_id"])},
                       settings.policy["openai"]["optionsPerQuestion"])
    return {"questId": row["quest_id"], "version": row["version"], "studentId": row["student_id"],
            "courseId": row["course_id"], "documentId": row["document_id"], "objectiveId": row["objective_id"],
            **content, "status": row["status"], "validationErrors": errors}


def _find(conn, scope, quest_id):
    row = conn.execute(SELECT + " AND q.quest_id = ?", (scope.owner_id, scope.student_id, quest_id)).fetchone()
    if row is None:
        raise not_found("QUEST")
    return row


def get_review(conn, settings, scope, quest_id):
    return _review(conn, settings, _find(conn, scope, quest_id))


def list_review(conn, settings, scope, document_id):
    documents.find(conn, scope, document_id)
    return [_review(conn, settings, r) for r in conn.execute(
        SELECT + " AND q.document_id = ? ORDER BY q.rowid", (scope.owner_id, scope.student_id, document_id)).fetchall()]


def _expect(row, expected):
    if row["version"] != expected:
        raise ApiError(409, "VERSION_CONFLICT", "문항이 먼저 수정됐습니다. 다시 불러오세요.",
                       {"currentVersion": row["version"]})


def edit(conn, settings, scope, quest_id, expected, changes, now):
    """수정은 항상 새 draft version이 된다. 잘못된 근거도 저장은 되지만 승인할 수 없다."""
    with db.transaction(conn):
        row = _find(conn, scope, quest_id)
        _expect(row, expected)
        insert_version(conn, quest_id, expected + 1, {**_content(row), **changes}, now)
        conn.execute("UPDATE quests SET current_version = ? WHERE quest_id = ?", (expected + 1, quest_id))
    return get_review(conn, settings, scope, quest_id)


def approve(conn, settings, scope, quest_id, expected, now):
    with db.transaction(conn):
        row = _find(conn, scope, quest_id)
        _expect(row, expected)
        if errors := _review(conn, settings, row)["validationErrors"]:
            raise ApiError(422, "QUEST_INVALID", "근거·선지 검증을 통과하지 못해 승인할 수 없습니다.", {"errors": errors})
        conn.execute("UPDATE quest_versions SET status = 'approved', approved_at = ? "
                     "WHERE quest_id = ? AND version = ? AND status = 'draft'", (db.iso(now), quest_id, expected))
    return get_review(conn, settings, scope, quest_id)


def playable(conn, scope, course_id):
    """현재 version이 승인된 문항만. 정답·해설·인용문은 답을 드러내므로 쪽 번호만 준다."""
    documents.require_course(conn, scope, course_id)
    rows = conn.execute(SELECT + " AND q.course_id = ? AND v.status = 'approved' ORDER BY q.rowid",
                        (scope.owner_id, scope.student_id, course_id))
    return [{"questId": r["quest_id"], "version": r["version"], "courseId": r["course_id"],
             "documentId": r["document_id"], "prompt": r["prompt"], "options": json.loads(r["options_json"]),
             "sources": [{"pageNumber": s["pageNumber"]} for s in json.loads(r["sources_json"])]} for r in rows]
