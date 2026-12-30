"""정해진 JSON 모양의 답 하나만 받는 OpenAI Responses 호출. 자동 재시도하지 않고 제공자에 입력을 남기지 않는다(store=false)."""
import json
import os
from urllib.error import URLError
from urllib.request import Request, urlopen

from .errors import ApiError


def request(policy, *, name, schema, instructions, payload, max_tokens,
            unavailable="AI_MODEL_UNAVAILABLE", too_large="AI_INPUT_TOO_LARGE"):
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise ApiError(503, "API_KEY_MISSING", "서버 AI 연결이 준비되지 않았습니다.")
    body = {"model": policy["openai"]["model"], "instructions": instructions,
            "input": json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
            "max_output_tokens": max_tokens, "reasoning": {"effort": "none"}, "store": False,
            "text": {"format": {"type": "json_schema", "name": name, "strict": True, "schema": schema}}}
    raw = json.dumps(body, ensure_ascii=False).encode()
    if len(raw) + 1024 > policy["openai"]["maxInputTokens"]:
        raise ApiError(400, too_large, "AI에 보낼 입력이 너무 큽니다.")
    try:
        sent = Request("https://api.openai.com/v1/responses", data=raw, method="POST",
                       headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
        with urlopen(sent, timeout=policy["openai"]["requestTimeoutSeconds"]) as response:
            result = json.load(response)
    except (URLError, OSError, ValueError):  # HTTPError는 URLError다.
        raise ApiError(503, unavailable, "AI가 응답하지 못했습니다. 자동으로 다시 호출하지 않습니다.") from None
    usage = result.get("usage") or {}
    # 답이 끊기거나 거절돼도 쓴 토큰은 정산해야 하므로 사용량은 늘 함께 돌려준다.
    text = "".join(part.get("text", "") for item in result.get("output", []) if item.get("type") == "message"
                   for part in item.get("content", []) if part.get("type") == "output_text")
    return {"text": text if result.get("status") == "completed" else "",
            "usage": {"inputTokens": usage.get("input_tokens"), "outputTokens": usage.get("output_tokens")},
            "requestId": result.get("id"), "model": result.get("model")}
