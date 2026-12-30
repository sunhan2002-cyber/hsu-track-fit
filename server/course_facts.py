"""과목 목록 파일에 없는 사실: 선택필수교양·일반선택 구분과 강의계획서의 평가 비율(data/academic/README.md)."""
from functools import lru_cache
import json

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
