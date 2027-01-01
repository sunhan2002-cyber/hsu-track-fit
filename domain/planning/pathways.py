"""공개 로드맵에 쓰는 학년과 학기, 그리고 학교 교육과정으로 만드는 트랙 추천 로드맵. 입력을 바꾸지 않는 순수 함수다.

공개한 계획의 학기는 만든 학생의 달력이 아니라 학년과 학기("2-1"은 2학년 1학기)로 적고, 가져오는 학생의 학기로 바꾼다.
"""
from collections import Counter

from .fixes import _index
from .tracks import AREAS

_FIXED = ("major_basic", "major_required")
_FULL = 15  # 한 학기의 전공이 이만큼 찼으면 전공선택을 더 넣지 않는다. 교양을 들을 자리를 남긴다.


def _term(index):
    return f"{index // 2}-{index % 2 + 1}"


def level_of(term, now, year):
    """지금(now)이 year학년인 학생에게 그 학기가 몇 학년 몇 학기인지."""
    return f"{year + _index(term) // 2 - _index(now) // 2}-{term[-1]}"


def term_at(level, now, year, first):
    """그 학년과 학기가 이 학생에게는 언제인지. first보다 앞이면 1학기는 가장 가까운 1학기, 2학기는 가장 가까운 2학기로 미룬다."""
    grade, half = level.split("-")
    index = (_index(now) // 2 + int(grade) - year) * 2 + int(half) - 1
    return _term(max(index, _index(first) + (_index(first) + index) % 2))


def order(level):
    """학년과 학기의 순서."""
    grade, half = level.split("-")
    return int(grade), int(half)


def pathway(tracks, needed):
    """트랙 하나나 둘의 추천 로드맵 [{"level", "courses": [{"code", "title", "credits", "category", "trackCode"}]}].

    전공기초와 전공필수는 교육과정에 적힌 학기에 모두 담는다. 전공선택은 기준 학점이 될 때까지 2학년부터, 담은 학점이 적은 학기의 과목부터 고른다.
    두 트랙에 함께 있는 과목은 한 번만 담고 먼저 담은 트랙의 과목으로 센다. 과목코드나 이수구분이 없는 과목은 담지 않는다.
    """
    load, chosen = Counter(), {}

    def best(row):
        """이 과목을 넣을 학기. 여러 학기에 적혀 있으면 담은 학점이 적은 쪽이고, 전공선택은 1학년과 이미 많이 담은 학기를 나중에 본다."""
        return min((row[3] not in _FIXED and (level < "2" or load[level] >= _FULL), load[level], level) for level in row[4])

    def add(track, row):
        code, title, credits, category, _ = row
        level = best(row)[-1]
        load[level] += credits
        chosen[code] = {"level": level, "code": code, "title": title, "credits": credits, "category": category, "trackCode": track["code"]}

    rows = {track["code"]: [row for row in track["courses"] if row[0] and row[2] and row[3] in AREAS] for track in tracks}
    for track in tracks:
        for row in rows[track["code"]]:
            if row[3] in _FIXED and row[0] not in chosen:
                add(track, row)
    short = {track["code"]: needed["elective"] for track in tracks}
    while any(amount > 0 for amount in short.values()):
        for track in tracks:
            code = track["code"]
            left = [row for row in rows[code] if row[3] == "major_elective" and row[0] not in chosen]
            if short[code] > 0 and left:
                row = min(left, key=best)
                add(track, row)
                short[code] -= row[2]
            else:
                short[code] = 0
    return [{"level": level, "courses": [{key: value for key, value in course.items() if key != "level"} for course in chosen.values() if course["level"] == level]}
            for level in sorted({course["level"] for course in chosen.values()}, key=order)]
