"""가짜 OpenAI 어댑터. spawn 프로세스가 이름으로 다시 불러오므로 모듈 최상위 함수여야 한다."""
import json
import time

from server.config import POLICY
from trackfit_pdf import EngineError

def questions(pages, count, options=3, quote=None):
    line = pages[0]["text"].splitlines()[3]  # 0~2줄은 모든 쪽에 같은 머리글이라 근거로 쓰지 않는다.
    return json.dumps({"questions": [{
        "objective": f"목표 {n}", "prompt": f"문항 {n}", "correctOptionId": "a", "explanation": f"비밀해설 {n}",
        "options": [{"optionId": c, "text": f"선지 {c}"} for c in "abcd"[:options]],
        "sources": [{"pageNumber": pages[0]["pageNumber"], "quote": quote or line}]} for n in range(count)]})


def reply(text, **overrides):
    return {"text": text, "usage": {"inputTokens": 1000, "outputTokens": 1000}, "requestId": "resp_fake",
            "model": POLICY["openai"]["model"], **overrides}


def fake_ok(*, model, timeout_seconds, max_output_tokens, max_input_tokens, reasoning_effort, store):
    return lambda pages, count: reply(questions(pages, count))


def fake_old_signature(*, model, timeout_seconds, max_output_tokens):
    """PR #1(202277a) 어댑터와 같은 모양. store·reasoning·입력 상한을 받지 못한다."""
    raise AssertionError("정책을 지킬 수 없는 어댑터는 호출되면 안 된다")


def fake_two_options(**options):
    return lambda pages, count: reply(questions(pages, count, options=2))


def fake_bad_quote(**options):
    return lambda pages, count: reply(questions(pages, count, quote="본문에 없는 인용"))


def fake_no_usage(**options):
    return lambda pages, count: reply(questions(pages, count), usage=None)


def fake_rate_limit(**options):
    def call(pages, count):
        raise EngineError("MODEL_RATE_LIMIT", "429")
    return call


def fake_too_long(**options):
    def call(pages, count):
        raise EngineError("INPUT_TOO_LARGE", "over 20000")
    return call


def fake_hang(**options):
    return lambda pages, count: time.sleep(60)
