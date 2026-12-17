"""OpenAI 비용 원장(ADR-001 §2). 호출 전에 예약하고, 결과를 모르면 예약금을 돌려주지 않는다."""
from . import db
from .config import KST, WEEK1
from .errors import ApiError

NANO = 1_000_000_000


def usd(value):
    return round(value * NANO)


def reserve(conn, policy, job_id, owner_id, now):
    """반드시 쓰기 transaction 안에서 부른다. 한도를 넘으면 작업을 만들지 않고 거부한다."""
    budget = policy["budget"]
    today = now.astimezone(KST).date()
    if conn.execute("SELECT 1 FROM ai_ledger WHERE status = 'review'").fetchone():
        raise ApiError(503, "AI_LEDGER_REVIEW_REQUIRED", "비용을 확인할 수 없는 호출이 있어 생성을 멈췄습니다.")

    def total(where, *args):
        return conn.execute("SELECT count(*) AS n, coalesce(sum(charged_nano), 0) AS nano FROM ai_ledger "
                            f"WHERE status != 'released' AND {where}", args).fetchone()

    day = total("kst_date = ?", today.isoformat())
    mine = total("kst_date = ? AND owner_id = ?", today.isoformat(), owner_id)
    if day["n"] >= budget["requestsPerDayGlobal"] or mine["n"] >= budget["requestsPerDayOwner"]:
        raise ApiError(429, "AI_DAILY_LIMIT", "오늘 문항 생성 횟수를 모두 썼습니다.")
    amount = usd(budget["reservationPerRequestUsd"])
    caps = [(day["nano"], budget["dailyUsd"]), (total("1 = 1")["nano"], budget["projectTotalUsd"])]
    if WEEK1[0] <= today <= WEEK1[1]:
        caps.append((total("kst_date BETWEEN ? AND ?", *(d.isoformat() for d in WEEK1))["nano"], budget["week1Usd"]))
    if any(spent + amount > usd(cap) for spent, cap in caps):
        raise ApiError(429, "AI_BUDGET_EXCEEDED", "문항 생성 예산 한도에 도달했습니다.")
    conn.execute("INSERT INTO ai_ledger (job_id, owner_id, kst_date, status, charged_nano, created_at) "
                 "VALUES (?, ?, ?, 'reserved', ?, ?)", (job_id, owner_id, today.isoformat(), amount, db.iso(now)))


def release(conn, job_id):
    """OpenAI에 요청을 보내지 않은 것이 확실할 때만 쓴다."""
    conn.execute("UPDATE ai_ledger SET status = 'released', charged_nano = 0 WHERE job_id = ? AND status = 'reserved'",
                 (job_id,))


def retain(conn, job_id):
    conn.execute("UPDATE ai_ledger SET status = 'retained' WHERE job_id = ? AND status = 'reserved'", (job_id,))


def settle(conn, policy, job_id, reply):
    """응답이 온 호출을 실비용으로 정산한다. 비용·모델이 정책과 맞지 않으면 review로 남겨 새 호출을 막는다."""
    budget, limits = policy["budget"], policy["openai"]
    usage = reply.get("usage") if isinstance(reply.get("usage"), dict) else {}
    tokens = [usage.get("inputTokens"), usage.get("outputTokens")]
    known = all(type(t) is int and t >= 0 for t in tokens)
    # 100만 토큰당 USD 단가 → 토큰당 nano-USD
    cost = sum(t * usd(price) // 1_000_000 for t, price in
               zip(tokens, (budget["inputUsdPerMillion"], budget["outputUsdPerMillion"]))) if known else 0
    trusted = (known and tokens[0] <= limits["maxInputTokens"] and tokens[1] <= limits["maxOutputTokens"]
               and reply.get("model") == limits["model"])
    reserved = usd(budget["reservationPerRequestUsd"])
    conn.execute("UPDATE ai_ledger SET status = ?, charged_nano = ?, input_tokens = ?, output_tokens = ?, "
                 "request_id = ?, model = ? WHERE job_id = ? AND status = 'reserved'",
                 ("settled" if trusted else "review", cost if trusted else max(cost, reserved),
                  *(tokens if known else (None, None)), _text(reply.get("requestId")), _text(reply.get("model")), job_id))


def _text(value):
    return value[:200] if isinstance(value, str) else None
