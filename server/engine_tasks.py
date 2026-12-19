"""원광 엔진(trackfit_pdf)을 별도 spawn 프로세스에서 실행하고, 제한 시간을 넘기면 실제로 종료한다."""
import inspect
import json
import multiprocessing
from pathlib import Path
import time

from trackfit_pdf import EngineError, Limits, extract_pdf
from trackfit_pdf.generation import generate_drafts

# 어댑터가 요청을 보내기 전에 내는 오류. 이때만 예약금을 돌려준다.
NOT_SENT = {"API_KEY_MISSING", "INPUT_TOO_LARGE", "INVALID_CONFIG"}


class ChildFailure(Exception):
    def __init__(self, code, started=True):
        self.code, self.started = code, started
        super().__init__(code)


def _child(conn, target, args):
    try:
        result = target(*args)
    except BaseException as error:  # 예외 메시지에는 PDF 본문이 섞일 수 있어 종류만 넘긴다.
        result = {"error": "WORKER_FAILED", "exceptionType": type(error).__name__}
    conn.send_bytes(json.dumps(result).encode())
    conn.close()


def run_in_child(target, args, timeout, stop):
    if stop.is_set():
        raise ChildFailure("INTERRUPTED", started=False)
    context = multiprocessing.get_context("spawn")
    receiver, sender = context.Pipe(duplex=False)
    process = context.Process(target=_child, args=(sender, target, args), daemon=True)
    deadline = time.monotonic() + timeout
    process.start()
    sender.close()
    try:
        while not receiver.poll(0.1):
            if stop.is_set():
                raise ChildFailure("INTERRUPTED")
            if time.monotonic() >= deadline:
                raise ChildFailure("TIMEOUT")
        return json.loads(receiver.recv_bytes())
    except EOFError:
        raise ChildFailure("WORKER_FAILED") from None
    finally:
        receiver.close()
        process.kill()
        process.join()
        process.close()


def _storable(text):
    # 깨진 PDF 글꼴에서 나오는 단독 surrogate는 UTF-8로 저장할 수 없다.
    return text.encode("utf-8", "replace").decode("utf-8")


def extract(path, ids, pdf_policy):
    limits = Limits(pdf_policy["maxFileBytes"], pdf_policy["maxPages"], pdf_policy["extractTimeoutSeconds"])
    try:
        document = extract_pdf(Path(path).read_bytes(), **ids, limits=limits)
    except EngineError as error:
        return {"error": error.code}
    return {"pages": [{**p, "text": _storable(p["text"])} for p in document["pages"]]}


def adapter_options(openai_policy):
    """ADR-001 §2의 호출 조건. 어댑터가 하나라도 받지 못하면 실호출을 하지 않는다."""
    return {"model": openai_policy["model"], "timeout_seconds": openai_policy["requestTimeoutSeconds"],
            "max_output_tokens": openai_policy["maxOutputTokens"], "max_input_tokens": openai_policy["maxInputTokens"],
            "reasoning_effort": openai_policy["reasoningEffort"], "store": openai_policy["store"]}


def adapter_supports_policy(factory, openai_policy):
    try:
        inspect.signature(factory).bind(**adapter_options(openai_policy))
    except TypeError:
        return False
    return True


def generate(document, openai_policy, factory):
    """반환값의 reply는 모델 응답을 실제로 받았을 때만, sent는 요청이 나갔을 수 있을 때 True다."""
    outcome = {"sent": False, "reply": None}

    def model_call(pages, count):
        outcome["sent"] = True
        reply = call(pages, count)
        outcome["reply"] = {k: reply.get(k) for k in ("usage", "requestId", "model")} if isinstance(reply, dict) else {}
        return reply["text"] if isinstance(reply, dict) else reply

    try:
        call = factory(**adapter_options(openai_policy))
        drafts = generate_drafts(document, count=openai_policy["questionsPerJob"], model_call=model_call)
    except EngineError as error:
        if error.code in NOT_SENT:
            outcome["sent"] = False
        return {**outcome, "error": error.code}
    except Exception as error:
        return {**outcome, "error": "WORKER_FAILED", "exceptionType": type(error).__name__}
    return {**outcome, "drafts": drafts}
