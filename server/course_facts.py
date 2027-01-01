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
    """공식 교육과정 표의 과목을 코드로 찾는 표와 이름으로 찾는 표. 값은 {"title", "credits", "tracks": {트랙: 이수구분}, "terms": {트랙: ["2-2"]}}다."""
    by_code, by_title = {}, {}
    for track in load_facts()["tracks"]:
        for code, title, credits, kind, terms in track["courses"]:
            for table, key in ((by_code, code), (by_title, plain(title))):
                if key:
                    row = table.setdefault(key, {"title": title, "credits": credits, "tracks": {}, "terms": {}})
                    row["credits"] = row["credits"] or credits
                    row["terms"].setdefault(track["code"], terms)
                    if kind:
                        row["tracks"].setdefault(track["code"], kind)
    return by_code, by_title


def curriculum():
    """공식 교육과정에 과목코드와 학점이 모두 적힌 과목 {과목코드: 내용}. 1학기 과목까지 있다."""
    return {code: row for code, row in _curriculum()[0].items() if row["credits"]}


def curriculum_tracks(course_id, title=None):
    """공식 교육과정 표에서 이 과목이 속한 {트랙: 이수구분}. 코드가 어느 표에도 없을 때만 이름이 같은 과목을 찾는다."""
    by_code, by_title = _curriculum()
    found = by_code.get(course_id.upper(), {}).get("tracks")
    return found or (by_title.get(plain(title), {}).get("tracks", {}) if title else {})


def curriculum_terms(course_id, title, tracks=()):
    """공식 교육과정에 적힌 학년과 학기 ["2-2"]. 내 트랙의 표에 있으면 그 값만, 없으면 모든 트랙의 값을 모은다. 표에 없으면 비어 있다."""
    by_code, by_title = _curriculum()
    terms = (by_code.get(course_id.upper()) or by_title.get(plain(title)) or {"terms": {}})["terms"]
    rows = [terms[track] for track in tracks if track in terms] or terms.values()
    return sorted({term for row in rows for term in row})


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
