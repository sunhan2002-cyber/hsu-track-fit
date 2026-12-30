"""짧은 AI 질문 하나: 같은 입력이면 저장한 답을 쓰고, 아니면 비용을 예약한 뒤 한 번만 부른다.

한도·예산·원장은 문항 생성, 진로 추천과 같이 쓴다. 실패하면 ApiError를 내고, 부르는 쪽이 AI 없이 가능한 결과로 바꾼다.
"""
from datetime import timedelta
import hashlib
import json

from . import db, ledger, openai_json
from .config import KST
from .errors import ApiError

RETRY_AFTER = timedelta(seconds=60)


def remaining(conn, policy, scope, now):
    """오늘 이 학생이 더 부를 수 있는 AI 횟수."""
    used = conn.execute("SELECT count(*) FROM ai_ledger WHERE status != 'released' AND kst_date = ? AND owner_id = ?",
                        (now.astimezone(KST).date().isoformat(), scope.owner_id)).fetchone()[0]
    return max(0, policy["budget"]["requestsPerDayOwner"] - used)


def recover(conn, now):
    """서버가 꺼지면서 끝을 모르게 된 호출은 예약금을 돌려주지 않는다."""
    with db.transaction(conn):
        for row in conn.execute("SELECT ledger_id FROM ai_cache WHERE status = 'running'").fetchall():
            ledger.retain(conn, row["ledger_id"])
        conn.execute("UPDATE ai_cache SET status = 'failed', error_code = 'INTERRUPTED', updated_at = ? WHERE status = 'running'",
                     (db.iso(now),))


def _usage(conn, ledger_id):
    row = conn.execute("SELECT input_tokens, output_tokens FROM ai_ledger WHERE job_id = ?", (ledger_id,)).fetchone()
    return {"inputTokens": row["input_tokens"], "outputTokens": row["output_tokens"]} if row else None


def ask(path, scope, policy, clock, task, payload, validate, model_call=None):
    """task: {name, version, schema, instructions, max_tokens}. validate(text)가 돌려준 값을 저장하고 그대로 쓴다."""
    key = hashlib.sha256(json.dumps([task["version"], policy["openai"]["model"], payload], ensure_ascii=False,
                                    sort_keys=True).encode()).hexdigest()
    where = (scope.owner_id, scope.student_id, task["name"], key)
    match = "owner_id = ? AND student_id = ? AND kind = ? AND input_hash = ?"
    with db.opened(path) as conn:
        with db.transaction(conn):
            row = conn.execute(f"SELECT * FROM ai_cache WHERE {match}", where).fetchone()
            if row and row["status"] == "ready":
                return {"result": json.loads(row["result_json"]), "cached": True, "usage": _usage(conn, row["ledger_id"])}
            if row and row["status"] == "running":
                raise ApiError(409, "AI_RUNNING", "같은 내용을 AI가 이미 처리하고 있습니다.")
            if row and row["updated_at"] > db.iso(clock() - RETRY_AFTER):
                raise ApiError(429, "AI_RETRY_LATER", "실패한 뒤에는 1분 후에 다시 시도할 수 있습니다.")
            if conn.execute("SELECT 1 FROM ai_ledger WHERE status = 'reserved'").fetchone():
                raise ApiError(409, "AI_BUSY", "다른 AI 작업이 진행 중입니다. 잠시 뒤 다시 시도하세요.")
            job = db.new_id()
            ledger.reserve(conn, policy, job, scope.owner_id, clock())
            conn.execute("INSERT INTO ai_cache VALUES (?, ?, ?, ?, 'running', ?, NULL, NULL, ?) "
                         "ON CONFLICT (owner_id, student_id, kind, input_hash) DO UPDATE SET status = 'running', "
                         "ledger_id = excluded.ledger_id, result_json = NULL, error_code = NULL, updated_at = excluded.updated_at",
                         (*where, job, db.iso(clock())))
        reply = None
        try:
            if model_call is not None:
                reply = model_call(task["name"], payload)
            else:
                reply = openai_json.request(policy, name=task["name"], schema=task["schema"], instructions=task["instructions"],
                                            payload=payload, max_tokens=task["max_tokens"])
            with db.transaction(conn):
                ledger.settle(conn, policy, job, reply)
            if conn.execute("SELECT status FROM ai_ledger WHERE job_id = ?", (job,)).fetchone()["status"] != "settled":
                raise ApiError(503, "AI_LEDGER_REVIEW_REQUIRED", "AI 사용량을 확인할 수 없어 결과를 쓰지 않았습니다.")
            result = validate(reply["text"])
            with db.transaction(conn):
                conn.execute(f"UPDATE ai_cache SET status = 'ready', result_json = ?, updated_at = ? WHERE {match}",
                             (json.dumps(result, ensure_ascii=False), db.iso(clock()), *where))
            return {"result": result, "cached": False, "usage": _usage(conn, job)}
        except Exception as error:
            code = error.code if isinstance(error, ApiError) else "AI_FAILED"
            with db.transaction(conn):
                if reply is None:  # 요청을 보내지 않은 것이 확실할 때만 예약금을 돌려준다.
                    (ledger.release if code in ("API_KEY_MISSING", "AI_INPUT_TOO_LARGE") else ledger.retain)(conn, job)
                conn.execute(f"UPDATE ai_cache SET status = 'failed', error_code = ?, updated_at = ? WHERE {match}",
                             (code, db.iso(clock()), *where))
            if isinstance(error, ApiError):
                raise
            raise ApiError(503, "AI_FAILED", "AI 답을 쓸 수 없습니다. 자동으로 다시 호출하지 않습니다.") from None
