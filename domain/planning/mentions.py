"""학생이 적은 낱말이 과목 이름, 수업목표, 트랙 자료에 나오는지 찾는 규칙. 과목 상담, 소감, 트랙 조합 추천이 함께 쓴다."""
import re

_CAPSTONE = re.compile(r"(?<=캡스톤)[\s·-]*디자인")


def mention(text, word):
    """글에 나온 낱말을 그 글에 적힌 대로 준다. 없으면 None이다. word는 casefold한 낱말이다.

    '캡스톤디자인'은 수업 방식의 이름이라 '디자인' 분야로 보지 않는다. 영문 낱말은 다른 영어 단어의 일부(build의 ui, aims의 ai)를 세지 않는다.
    """
    text = text if "캡스톤" in word else _CAPSTONE.sub("", text)
    plain, at = text.casefold(), -1
    while (at := plain.find(word, at + 1)) >= 0:
        before, after = text[max(0, at - 1):at], text[at + len(word):at + len(word) + 1]
        if not word.isascii() or not (before.isascii() and before.isalpha() or after.isascii() and after.islower()):
            return text[at:at + len(word)]
    return None
