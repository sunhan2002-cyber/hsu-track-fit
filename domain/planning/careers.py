"""직업 카드의 규칙. 직무에 필요한 역량이 지금 어떤 상태인지 정하고, 그 직무를 공식 진로로 적은 트랙을 찾는다.

역량과 과목을 잇는 일은 AI가 한다. 여기서는 이어진 과목과 활동이 이 학생에게 어떤 상태인지만 본다. 마친 기록은 경험일 뿐 역량을 갖췄다는 증명이 아니다.
"""
import re

def standing(links):
    """역량 하나의 상태와, 그 상태를 설명하는 것. 마친 것이 있으면 준비한 역량, 듣는 중이거나 계획한 것뿐이면 계획한 역량이다.

    둘 다 없으면 부족한 경험이고, 이어진 것은 그 경험을 채울 수 있는 것이다.
    """
    for state, stages in (("ready", ("completed",)), ("planned", ("registered", "planned"))):
        if found := [link for link in links if link["state"] in stages]:
            return state, found
    return "missing", links


def _plain(name):
    return re.sub(r"[\W_]+", "", name).casefold()


def _closeness(asked, listed):
    """같은 직무면 이름이 얼마나 같은지(1이면 똑같다), 아니면 0. 띄어쓰기는 보지 않고, 앞뒤에 말이 조금 더 붙은 이름도 같은 직무로 본다.

    '연구원'이나 '디자이너'처럼 짧은 말은 '편사연구원' 같은 다른 직무에도 들어 있어 똑같을 때만 센다.
    """
    short, long = sorted((_plain(asked), _plain(listed)), key=len)
    share = len(short) / len(long)
    return share if short == long or (len(short) >= 5 and share >= 0.6 and short in long) else 0


def tracks_for(job, tracks, mine=()):
    """이 직무를 공식 진로로 적은 트랙 [(코드, [거기 적힌 이름])]. 내 트랙을 먼저, 그다음은 이름이 더 비슷한 트랙을 먼저 둔다."""
    found = [(track["code"], {name: close for name in track["jobs"] if (close := _closeness(job, name))}) for track in tracks]
    found = sorted(((code, names) for code, names in found if names), key=lambda item: (item[0] not in mine, -max(item[1].values())))
    return [(code, list(names)) for code, names in found]
