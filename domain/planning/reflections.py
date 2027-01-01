"""학기를 마치고 남긴 과목 소감을 다음 과목을 고르는 근거로 바꾸는 규칙.

학생이 고르거나 적은 것만 쓴다: 잘 맞았는지, 잘 맞은 방식과 힘들었던 방식, 더 배우고 싶은 주제. 성적으로 능력을 추측하지 않는다.
근거마다 무게(+는 앞으로, -는 뒤로)와 화면에 그대로 보여 줄 말을 준다. 입력을 바꾸지 않는 순수 함수다.
"""
import re

from .fixes import josa
from .mentions import mention

WAYS = {"presentation": "발표", "collaboration": "팀 활동", "writing": "글쓰기", "research": "자료 조사", "portfolio": "포트폴리오",
        "assignment": "과제", "exam": "시험"}
# 2026-2 강의계획서 777과목에서 각각 위에서 3분의 1쯤 되는 비율이다. 시험은 모든 과목에 있어 '있다'가 아니라 '많다'로 나눈다.
SHARES = {"exam": (("midterm", "final"), 70), "assignment": (("assignment",), 20), "presentation": (("presentation",), 10)}
_PARTICLE = re.compile(r"(?:으로|에서|과|와|의|을|를|은|는|로)$")
# 분야를 알려 주지 않는 꼬리말과 낱말. 이름이 이것만 같은 과목을 비슷한 과목이라고 하지 않는다.
_TAIL = re.compile(r"(?:기초|기본|개론|원론|원리|입문|실습|실기|실험|설계|응용|심화|고급|중급|초급|특강|종합|프로젝트|이론|연구|세미나|방법론|활용|구현"
                   r"|총론|각론|이해|분석|개발|관리|기획|제작|실무|론|학)+$")
_COMMON = frozenset((
    "ai sw it ipp 이해 기초 기본 개론 원론 원리 입문 실습 실기 실험 설계 응용 심화 고급 중급 초급 특강 종합 종합설계 프로젝트 이론 연구 세미나 방법 방법론 활용 "
    "구현 분석 개발 관리 기획 제작 실무 현장 현장실습 산학협력 산학협력교육 일학습병행 캡스톤 캡스톤디자인 프리캡스톤 프리인턴십 인턴십 산학공동 상상 한성 글로벌 시대 "
    "시스템 프로세스 실제 시연 위한 통한 활용한 읽는 읽기 보는 보기 만들기 이야기 탐구 사고 학습 평가 전략 융합 창작 기반 디자인 스튜디오 콘텐츠 비즈니스 서비스 디지털 "
    "진로 사회 세계 한국 현대 생활 인간 미래 미래사회 세상 문화 역사 커뮤니케이션").split())


def stems(title):
    """과목 이름에서 분야를 알려 주는 낱말. '데이터베이스설계'와 '데이터베이스 실습'은 둘 다 '데이터베이스'다."""
    found = []
    for word in re.findall(r"[가-힣]{2,}|[A-Za-z]{2,}", re.sub(r"\(.*?\)|\[.*?\]", " ", title)):
        word = _PARTICLE.sub("", word) if len(word) > 2 else word
        stem = _TAIL.sub("", word)
        stem = (stem if len(stem) > 1 else word).casefold()
        if stem not in _COMMON:
            found.append(stem)
    return list(dict.fromkeys(found))


def course_ways(tags, evaluation):
    """이 과목의 수업 방식과 근거 {방식: "20%"}. 강의계획서의 평가 비율과 수업목표에 적힌 것만 보고, 자료가 없으면 비운다."""
    found = {tag: "수업목표" for tag in tags}
    for way, (parts, least) in SHARES.items():
        share = sum(evaluation[part] for part in parts) if evaluation else 0
        if share >= least:
            found[way] = f"{share}%"
    return found


def gather(reflections):
    """소감을 수업 방식, 과목 이름, 주제로 모은다. 과목마다 다르게 적어 서로 맞서는 것은 쓰지 않는다.

    reflections는 [{"title", "feeling", "liked", "disliked", "words"}]이고 words는 더 배우고 싶은 주제에서 나온 {찾을 낱말: 학생이 적은 낱말}이다.
    """
    ways, names, words = {}, {}, {}
    for row in reflections:
        for weight, key in ((1, "liked"), (-1, "disliked")):
            for way in row[key]:
                ways.setdefault(way, []).append((weight, row["title"]))
        if row["feeling"] != "neutral":
            for stem in stems(row["title"]):
                names.setdefault(stem, []).append((1 if row["feeling"] == "good" else -1, row["title"]))
        words.update({word: said for word, said in row["words"].items() if word == said or word not in words})

    def settled(found):
        """한쪽으로 기운 것만 남긴다 {이름: (무게, [과목])}."""
        result = {}
        for key, votes in found.items():
            total = sum(weight for weight, _ in votes)
            if total:
                weight = 1 if total > 0 else -1
                result[key] = weight, list(dict.fromkeys(title for vote, title in votes if vote == weight))
        return result
    return {"ways": settled(ways), "names": settled(names), "words": words}


def _topic(title, objective, words):
    """더 배우고 싶은 주제에 맞는 근거 하나. 적은 낱말은 과목 이름과 수업목표에서, 비슷한 낱말은 뜻이 넓어 과목 이름에서만 찾는다."""
    own = [word for word, said in words.items() if word == said]
    for weight, text, where in ((2, title, "과목 이름"), (1, objective or "", "수업목표")):
        if found := next(filter(None, (mention(text, word) for word in own)), None):
            return [{"weight": weight, "text": f"더 배우고 싶은 '{found}'({where})"}]
    near = next(((found, said) for word, said in words.items() if word != said and (found := mention(title, word))), None)
    return [{"weight": 1, "text": f"더 배우고 싶은 {josa(_quoted([near[1]]), '과', '와')} 가까운 '{near[0]}'(과목 이름)"}] if near else []


def _quoted(titles):
    return f"'{titles[0]}'" + (f" 외 {len(titles) - 1}과목" if len(titles) > 1 else "")


def notes(course, felt):
    """이 과목의 자리를 바꾸는 소감 [{"weight", "text"}]. course는 {"title", "objective", "tags", "evaluation"}, felt는 gather의 결과다."""
    title = course["title"]
    found = _topic(title, course["objective"], felt["words"])
    for way, share in course_ways(course["tags"], course["evaluation"]).items():
        weight, titles = felt["ways"].get(way, (0, ()))
        if weight:
            found.append({"weight": weight, "text": f"{_quoted(titles)}에서 {'잘 맞은' if weight > 0 else '힘들었던'} {WAYS[way]}({share})"})
    mine = stems(title)
    for stem, (weight, titles) in felt["names"].items():
        if any(name.startswith(stem) for name in mine) or (len(stem) > 2 and mention(title, stem)):
            other = josa(_quoted(titles), "과", "와")
            found.append({"weight": weight, "text": f"잘 맞은 {other} 이어지는 과목" if weight > 0 else f"맞지 않았던 {other} 비슷한 과목"})
            break  # 이름이 여러 낱말로 같아도 한 번만 센다.
    return found
