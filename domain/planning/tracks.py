"""트랙 조합: 선택 조건 확인과 학점 나누기.

공식 안내에서 옮긴 자료(data/academic/track-facts-2026.json)로만 계산한다. 선발 합격, 학점 인정, 졸업 가능을 판정하지 않고
확인할 조건은 조건으로 남긴다. 입력을 바꾸지 않는 순수 함수다.
"""
from functools import lru_cache
import json
from pathlib import Path

from .engine import number, require
from .graduation import load_rules

_DATA = Path(__file__).resolve().parents[2] / "data" / "academic" / "track-facts-2026.json"
AREAS = {"major_basic": "basic", "major_required": "required", "major_elective": "elective"}
PASSED = ("A+", "A0", "B+", "B0")
TIMES = {"day": "주간", "evening": "야간"}
_ORDER = ("completed", "registered", "planned")


@lru_cache(maxsize=1)
def load_facts():
    with _DATA.open(encoding="utf-8") as stream:
        facts = json.load(stream)
    return {**facts, "byCode": {track["code"]: track for track in facts["tracks"]}}


def topic(name):
    """이름 뒤에 은/는을 붙인다."""
    return name + ("은" if "가" <= name[-1] <= "힣" and (ord(name[-1]) - 0xAC00) % 28 else "는")


def minimums(cohort=None):
    """트랙 하나의 전공기초·전공필수·전공선택 기준 학점. 졸업 점검과 같은 규칙 파일에서 읽는다.

    학번을 모르면 지금 학생에게 쓰는 17학번 이후 기준이고, 구분별 기준이 없던 16학번은 합계만 준다.
    """
    found = {}
    for rule in load_rules("regular-dual")["rules"]:
        if rule.get("trackSlot") != 1:
            continue
        start, end = rule["scope"]["ranges"]["cohortYear"]
        if start <= (cohort or end) <= end:
            key = AREAS[rule["categories"][0]] if len(rule["categories"]) == 1 else "total"
            found[key] = float(rule["minimum"])
    return found


def home_of(held, facts=None):
    """지금 제1트랙의 모집단위. 트랙이 없거나 자료에 없는 트랙이면 모른다."""
    track = (facts or load_facts())["byCode"].get(held[0]) if held else None
    return track and track["unit"]


def check_pair(primary, secondary, *, held=(), college=None, cohort=None, grades=None, facts=None):
    """두 트랙을 이 순서로 고를 수 있는지. blocked는 안내에 안 된다고 적힌 조합, conditional은 확인할 조건이 있는 조합이다."""
    facts = facts or load_facts()
    tracks, sources, checks = facts["byCode"], facts["sources"], []
    require(primary in tracks and secondary in tracks, "unknown track", "UNKNOWN_TRACK")

    def add(rule, message=None, code=None, level=None, rule_id=None):
        source, message = sources[rule["source"]], message or rule["message"]
        if message not in [check["message"] for check in checks]:  # 두 트랙에 같은 조건이 걸리면 한 번만 알린다.
            checks.append({"id": rule_id or rule["id"], "level": level or rule["level"], "trackCode": code,
                           "message": message, "sourceTitle": source["title"], "sourceUrl": source["url"]})

    def listed(rule, slot, code):
        return (code in rule.get("tracks", ()) and rule["slot"] in (None, slot) and code not in held
                and not set(held) & set(rule.get("homeTracks", ()))
                and not (college and college == rule.get("homeCollege"))
                and not (cohort and cohort < rule.get("cohortFrom", 0)))

    if primary == secondary:
        add(next(rule for rule in facts["rules"] if rule["id"] == "SAME_TRACK"))
    for slot, code in ((1, primary), (2, secondary)):
        for rule in facts["rules"]:
            if not listed(rule, slot, code):
                continue
            message, level = rule["message"], None
            if code in rule.get("quota", {}):
                message += f" {topic(tracks[code]['name'])} {rule['quota'][code]}입니다."
            grade = (grades or {}).get(rule["course"]["code"]) if "course" in rule else None
            if grade:
                passed = grade in PASSED
                level = "met" if passed else None
                message += f" 학교 성적표의 {rule['course']['title']} 성적으로는 이 조건에 {'맞습니다' if passed else '맞지 않습니다'}."
            add(rule, message, code, level)
    for first, second in ((primary, secondary), (secondary, primary)):
        if second in facts["motherTracks"].get(first, ()):
            add(facts["motherRule"], code=first, rule_id="MOTHER_TRACK")
    home, first = home_of(held, facts), tracks[primary]
    if primary not in held[:1] and (home not in (None, first["unit"]) or (home is None and college and college != first["college"])):
        add(facts["unitRule"], code=primary, rule_id="PRIMARY_UNIT")
    for code in dict.fromkeys((primary, secondary)):
        if len(tracks[code]["times"]) == 1 and code not in held:
            add(facts["timeRule"], f"{topic(tracks[code]['name'])} {TIMES[tracks[code]['times'][0]]}에만 있습니다. "
                                   f"{facts['timeRule']['message']}", code, rule_id="TIME_OF_DAY")
    if held and {primary, secondary} - set(held):
        add(facts["changeRule"], rule_id="CHANGE_WINDOW")
    levels = {check["level"] for check in checks}
    return {"status": "blocked" if "blocked" in levels else "conditional" if "condition" in levels else "open",
            "kind": "fusion" if first["college"] != tracks[secondary]["college"] else "same_college", "checks": checks}


def _places(row, pair):
    """이 과목을 셀 수 있는 트랙과 이수구분. 학교나 학생이 정한 트랙이 조합에 있으면 그 트랙 하나다.

    정해진 트랙이 없고 이수구분이 적혀 있으면 같은 구분으로 여는 트랙을 먼저 본다.
    """
    listed = row["tracks"]
    if row["trackCode"] in pair:
        category = row["category"] if row["category"] in AREAS else listed.get(row["trackCode"])
        return {row["trackCode"]: category} if category in AREAS else {}
    found = {code: listed[code] for code in pair if listed.get(code) in AREAS}
    return {code: kind for code, kind in found.items() if kind == row["category"]} or found


def combine(rows, pair, needed):
    """과목을 두 트랙에 나누어 센다. 한 과목은 한 트랙에만 세고, 둘 다 되는 과목은 학점이 더 모자란 쪽에 센다.

    rows는 code·title·credits·status·category·trackCode(정해진 트랙)·tracks({트랙: 이수구분})를 담는다. 같은 과목이
    여러 번 있으면 이수한 기록을 먼저 쓴다. needed는 minimums()의 값이다.
    """
    require(len(pair) == 2 and pair[0] != pair[1], "two different tracks required", "SAME_TRACK")
    unique = {}
    for row in sorted((r for r in rows if r["status"] in _ORDER), key=lambda r: _ORDER.index(r["status"])):
        unique.setdefault(row["code"].upper(), row)
    credits = {code: {area: {"completed": 0.0, "planned": 0.0} for area in AREAS.values()} for code in pair}
    placed, shared, outside = {}, [], []

    def count(row, code, category):
        amount = credits[code][AREAS[category]]
        amount["completed" if row["status"] == "completed" else "planned"] += float(number(row["credits"], "credits"))
        placed[row["code"]] = code

    def short(code, category):
        """이 트랙에서 (그 이수구분, 전체)가 얼마나 모자라는지."""
        area, have = AREAS[category], {name: sum(part.values()) for name, part in credits[code].items()}
        total = needed["total"] - sum(have.values())
        return (needed[area] - have[area] if area in needed else total), total

    for row in unique.values():
        places = _places(row, pair)
        if len(places) == 1:
            count(row, *next(iter(places.items())))
        elif places:
            shared.append((row, places))
        elif row["category"] in AREAS:
            outside.append(row)
    for row, places in shared:
        code = max(pair, key=lambda track: (*short(track, places[track]), track == pair[0]))
        count(row, code, places[code])
    return {"tracks": {code: _progress(credits[code], needed) for code in pair}, "placed": placed,
            "shared": [{"code": row["code"], "title": row["title"], "countedFor": placed[row["code"]]} for row, _ in shared],
            "outside": [row["code"] for row in outside]}


def _progress(credits, needed):
    """remaining은 이수한 과목만, afterPlan은 수강 중·계획한 과목까지 뺀 남은 학점이다."""
    done = {area: part["completed"] for area, part in credits.items()}
    planned = {area: part["planned"] for area, part in credits.items()}
    areas = [{"area": area, "minimum": needed.get(area), "completed": done[area], "planned": planned[area]} for area in AREAS.values()]
    if "basic" in needed:
        left = sum(max(0, needed[area] - done[area]) for area in done)
        after = sum(max(0, needed[area] - done[area] - planned[area]) for area in done)
    else:
        left = max(0, needed["total"] - sum(done.values()))
        after = max(0, needed["total"] - sum(done.values()) - sum(planned.values()))
    return {"areas": areas, "minimum": needed["total"], "completed": sum(done.values()), "planned": sum(planned.values()),
            "remaining": float(left), "afterPlan": float(after)}
