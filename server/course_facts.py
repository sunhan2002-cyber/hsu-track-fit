"""과목 목록 파일에 없는 사실: 선택필수교양·일반선택 구분, 강의계획서의 평가 비율, 트랙별 공식 교육과정(data/academic/README.md)."""
from functools import lru_cache
import json
import re

from domain.planning.tracks import load_facts

from .config import ROOT

EVALUATION = {"attendance": "출석", "midterm": "중간", "final": "기말", "assignment": "과제", "presentation": "발표", "attitude": "태도"}


@lru_cache(maxsize=1)
def _facts():
    data = json.loads((ROOT / "data/academic/course-facts-2026-2.json").read_text(encoding="utf-8"))
    return {**data, "categoryOf": {code: category for category, codes in data["categories"].items() for code in codes},
            "varies": frozenset(data["evaluationVaries"])}


@lru_cache(maxsize=1)
def track_names():
    rows = json.loads((ROOT / "data/academic/programs-2026.json").read_text(encoding="utf-8"))
    return {row["code"]: row["name"] for row in rows if row["code"]}


def plain(title):
    return re.sub(r"[\W_]+", "", title).casefold()


@lru_cache(maxsize=1)
def _curriculum():
    by_code, by_title = {}, {}
    for track in load_facts()["tracks"]:
        for code, title, _, kind, _ in track["courses"]:
            if kind and code:
                by_code.setdefault(code, {})[track["code"]] = kind
            if kind:
                by_title.setdefault(plain(title), {})[track["code"]] = kind
    return by_code, by_title


def curriculum_tracks(course_id, title=None):
    """공식 교육과정 표에서 이 과목이 속한 {트랙: 이수구분}. 코드가 어느 표에도 없을 때만 이름이 같은 과목을 찾는다."""
    by_code, by_title = _curriculum()
    return by_code.get(course_id.upper()) or (by_title.get(plain(title), {}) if title else {})


def category(course_id, term):
    facts = _facts()
    return facts["categoryOf"].get(course_id) if term == facts["term"] else None


def evaluation(course_id):
    """평가 비율(%). 분반마다 다르면 평균이고 varies가 true다. 자료가 없으면 null이며 0%가 아니다."""
    facts = _facts()
    values = facts["evaluation"].get(course_id)
    if values is None:
        return None
    return {**dict(zip(facts["evaluationOrder"], values)), "varies": course_id in facts["varies"], "term": facts["term"]}
