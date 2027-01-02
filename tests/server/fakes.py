"""가짜 OpenAI 어댑터. spawn 프로세스가 이름으로 다시 불러오므로 모듈 최상위 함수여야 한다."""
import json
import os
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


def _count_call():
    # 자식 프로세스에서 부르므로 파일에 남겨 호출 횟수를 센다.
    with open(os.environ["TRACKFIT_FAKE_CALLS"], "a", encoding="utf-8") as file:
        file.write("call\n")


def fake_counted(**options):
    def call(pages, count):
        _count_call()
        return reply(questions(pages, count))
    return call


def fake_counted_hang(**options):
    def call(pages, count):
        _count_call()
        time.sleep(60)
    return call


def hanging_extract(path, ids, pdf_policy):
    time.sleep(60)


def fake_careers(payload):
    """Explicit model double; only used by API tests and E2E, never production."""
    from server.config import POLICY
    facts=payload['facts']
    title='정책 분석·연구' if any('정치' in f['text'] for f in facts) else '항해 안전 분석가'
    done=[f['id'] for f in facts if f['kind'] in ('course','activity')]
    offered=[row.split('|')[0] for row in [*payload['courses'][:2],*payload['programs'][:1]]]
    return {'text':json.dumps({'careers':[{'title':title,'description':'검증용 진로 탐색 업무',
       'reason':'입력한 관심과 연결한 검증용 제안입니다.','evidenceIds':[facts[0]['id']],
       'skills':['research'],'needs':[{'ability':'검증용 자료 조사','ids':done[:2]},{'ability':'검증용 현장 경험','ids':offered},{'ability':'검증용 발표','ids':[]}],
       'portfolio':'검증용 조사 보고서 한 편','nextStep':'관련 직무의 업무를 조사해보세요.'}]},ensure_ascii=False),
       'model':POLICY['openai']['model'],'requestId':'career-test-request','usage':{'inputTokens':800,'outputTokens':180}}


def fake_assistant(name, payload):
    """짧은 AI 질문의 가짜 답. API 검사와 E2E에서만 쓴다."""
    from server.config import POLICY
    if name == "custom_courses":
        blank = {"professor": None, "section": None, "credits": None, "category": None, "trackSlot": None, "term": None}
        body = {"courses": [{**blank, "title": "합성 머신러닝 실습", "professor": "김하나", "section": "02", "credits": 3,
                             "category": "major_elective", "trackSlot": 1, "term": "2027-1"}]}  # 적히지 않은 값도 일부러 채운다.
    elif name == "plan_fixes":
        body = {"summary": "두 안은 듣는 학기에서 갈립니다.", "options": [
            {"id": option["id"], "text": f"검증용 설명입니다. {option['credits'][0]}으로 바뀝니다."} for option in payload["options"]]}
    elif name == "consult_questions":
        body = {"questions": ["검증용 질문입니다. 대학원에 가려면 무엇을 준비해야 하나요?", "졸업까지 99학점이 더 필요한가요?"]}  # 자료에 없는 숫자를 일부러 넣는다.
    else:
        body = {"summary": "요청과 가까운 후보를 골랐습니다.", "picks": [
            {"id": row.split("|")[0], "reason": f"검증용 이유: {row.split('|')[1]}"} for row in payload["rows"][:2]] + [{"id": "C999", "reason": "없는 후보"}]}
    return {"text": json.dumps(body, ensure_ascii=False), "model": POLICY["openai"]["model"], "requestId": f"{name}-test-request",
            "usage": {"inputTokens": 900, "outputTokens": 120}}
