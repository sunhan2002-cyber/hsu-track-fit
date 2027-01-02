"""운영 현황(OT의 '시스템 관리자 대시보드'). 학생들의 로드맵과 사용 기록을 모아 세고 표로 내려받게 한다.

누구의 기록인지는 내보내지 않는다. 다섯 명이 안 되는 묶음은 한 학생을 알아볼 수 있어 세지 않거나 비운다.
시연에서는 가상 학생의 기록(operations_sample)을 같은 계산에 넣는다.
"""
from collections import Counter, defaultdict
import csv
from datetime import date, datetime, timedelta
from functools import lru_cache
import io
import json
from random import sample
from typing import NamedTuple

from domain.planning.fixes import MISSED
from domain.planning.graduation import load_rules

from . import catalog, operations_sample, plan_results, usage
from .config import KST
from .errors import ApiError

FEW = 5
WEEKS, TOP = 12, 10
STATES = {"planned": "계획", "applied": "신청", "done": "이수", "failed": "실패", "cancelled": "취소"}
FORMULA = tuple("=+-@\t\r")  # 엑셀이 수식으로 읽는 첫 글자


class Records(NamedTuple):
    """세는 데 쓰는 기록. 학생은 이 안에서만 쓰는 번호로 가리킨다."""
    today: date
    people: dict  # {번호: {"cohort", "year", "tracks"(이름), "goal", "transfer", "unmatched"}}
    courses: list  # 대표 계획의 과목 (번호, 학기, 과목코드, 이름, 학점, 상태). 학생이 직접 적은 과목은 과목코드와 학점이 None이다.
    saves: list  # 계획을 저장한 일 (번호, 날짜, 그 학생의 첫 저장인지)
    recent: list  # 최근 30일에 쓴 화면 (번호, 날짜, 화면)
    days: list  # 날짜마다 쓴 사람 수 (날짜, 화면, 사람 수). 화면이 빈 글자면 어느 화면이든 쓴 사람이다.


def role(conn, scope, settings):
    """운영 화면을 볼 수 있는지. 운영자로 정한 계정이면 real, 시연이면 sample, 다른 학생이면 None이다."""
    row = conn.execute("SELECT username FROM accounts WHERE owner_id = ?", (scope.owner_id,)).fetchone()
    return "sample" if row is None else "real" if row["username"] in settings.operators else None


def records(conn, scope, settings, now):
    found = role(conn, scope, settings)
    if found is None:
        raise ApiError(403, "OPERATOR_ONLY", "운영자로 정한 계정만 볼 수 있습니다.")
    return _sample() if found == "sample" else _stored(conn, now.astimezone(KST).date())


@lru_cache(maxsize=1)
def _sample():
    return Records(*operations_sample.rows())


def _stored(conn, today):
    """가입한 계정의 기록. 표마다 한 번씩만 읽어, 학생이 많아도 학생마다 저장소를 다시 묻지 않는다."""
    people, taken, numbers = {}, {}, {}
    for row in conn.execute("SELECT a.owner_id, s.record_json, h.record_json AS history FROM accounts a JOIN students s USING (student_id) "
                            "LEFT JOIN histories h USING (owner_id, student_id)"):
        student, mine = json.loads(row["record_json"]), json.loads(row["history"] or "{}")
        number = numbers[row["owner_id"]] = len(numbers)
        people[number] = {"cohort": student.get("cohortYear"), "year": student.get("year"), "tracks": student.get("trackNames") or [], "goal": mine.get("goal") or student.get("goal"),
                          "transfer": student.get("admissionType") == "transfer", "unmatched": student.get("trackMappingStatus") == "needs_review"}
        taken[number] = mine.get("courses") or []

    mains, plans, marks = {}, defaultdict(list), defaultdict(dict)
    for row in conn.execute("SELECT r.owner_id, r.roadmap_id FROM accounts a JOIN roadmaps r USING (owner_id, student_id) LEFT JOIN roadmap_settings s USING (roadmap_id) "
                            "ORDER BY coalesce(s.is_main, 0) DESC, r.updated_at DESC, r.roadmap_id"):
        mains.setdefault(numbers[row["owner_id"]], row["roadmap_id"])
    for row in conn.execute("SELECT i.* FROM roadmap_items i JOIN roadmaps r USING (roadmap_id) JOIN accounts a USING (owner_id)"):
        plans[row["roadmap_id"]].append({"courseId": row["course_id"], "term": row["term"], "status": row["status"]})
    for row in conn.execute("SELECT m.* FROM plan_marks m JOIN accounts a USING (owner_id)"):
        marks[numbers[row["owner_id"]]][row["term"], row["kind"], row["subject"]] = row["state"]
    known, courses = {course["courseId"]: course for course in catalog.shared(conn)["data"]["courses"]}, []
    for number, roadmap_id in mains.items():
        results = plan_results.Results(marks[number], taken[number])
        for item in plans[roadmap_id]:
            course = known.get(item["courseId"]) or {"courseId": None, "title": "직접 적은 과목", "credits": None}
            courses.append((number, item["term"], course["courseId"], course["title"], course["credits"], results.course(item, course["title"])["state"]))

    saves, seen = [], set()
    for row in conn.execute("SELECT r.owner_id, v.version, v.saved_at FROM roadmap_versions v JOIN roadmaps r USING (roadmap_id) JOIN accounts a USING (owner_id) ORDER BY v.saved_at"):
        number = numbers[row["owner_id"]]
        saves.append((number, datetime.fromisoformat(row["saved_at"]).astimezone(KST).date(), row["version"] == 1 and number not in seen))
        seen.add(number)
    return Records(today, people, courses, saves,
                   [(numbers[row["owner_id"]], date.fromisoformat(row["day"]), row["page"]) for row in conn.execute("SELECT * FROM usage_recent WHERE page != ''")],
                   [(date.fromisoformat(row["day"]), row["page"], row["people"]) for row in conn.execute("SELECT * FROM usage_days ORDER BY day, page")])


# --- 모아 세기 ---

@lru_cache(maxsize=1)
def cohorts():
    """졸업 기준이 있는 첫 입학 연도와 마지막 입학 연도."""
    ranges = [rule["scope"]["ranges"]["cohortYear"] for rule in load_rules("regular-dual")["rules"] if rule.get("scope")]
    return min(first for first, _ in ranges), max(last for _, last in ranges)


def _gap(person):
    """졸업 기준이 아직 없어 졸업 점검이 '확인 필요'로만 나오는 까닭. 기준이 있으면 None이다."""
    (first, last), cohort = cohorts(), person["cohort"]
    return ("편입생" if person["transfer"] else f"{first - 1}학번 이전" if cohort and cohort < first else f"{last + 1}학번 이후" if cohort and cohort > last
            else "학교 목록에서 찾지 못한 트랙" if person["unmatched"] else None)


def _goal(person):
    return (person["goal"] or "").strip()


def _ranked(names):
    return [{"name": name, "people": people} for name, people in sorted(Counter(names).items(), key=lambda pair: (-pair[1], pair[0]))]


def _groups(names):
    """많은 것부터 앞의 몇 개. 다섯 명이 안 되는 것은 뺀다."""
    return [row for row in _ranked(names) if row["people"] >= FEW][:TOP]


def _often(days):
    return "하루" if days == 1 else "2~4일" if days < 5 else "5~9일" if days < 10 else "10일 이상"


def _term(term, rows):
    """한 학기에 담은 과목. 어떤 과목을 많이 담았는지는 다섯 명이 넘는 것만 적는다."""
    states = Counter(state for *_, state in rows)
    return {"term": term, "people": len({number for number, *_ in rows}), "courses": len(rows), "taken": states["applied"] + states["done"],
            "missed": sum(states[state] for state in MISSED), "top": _groups(title for _, title in {(number, title) for number, _, code, title, *_ in rows if code})}


def overview(found, is_sample):
    today, people, month = found.today, found.people, found.today - timedelta(days=usage.KEPT_DAYS - 1)
    planned, lately = {number for number, *_ in found.courses}, {number for number, day, _ in found.saves if day >= month}
    years = defaultdict(Counter)
    for number, person in people.items():
        years[person["year"]].update(people=1, fresh=number in planned & lately, stale=number in planned - lately)
    starts = [today - timedelta(days=today.weekday(), weeks=n) for n in reversed(range(WEEKS))]
    weeks = {start: (set(), set()) for start in starts}
    for number, day, first in found.saves:
        if (start := day - timedelta(days=day.weekday())) in weeks:
            weeks[start][0 if first else 1].add(number)
    terms, used = defaultdict(list), defaultdict(set)
    for row in found.courses:
        terms[row[1]].append(row)
    for number, day, _ in found.recent:
        used[number].add(day)
    daily = {day: count for day, page, count in found.days if not page}
    often = Counter(_often(len(days)) for days in used.values())
    return {
        "sample": is_sample, "asOf": today, "people": len(people), "planned": len(planned), "lately": len(planned & lately), "used": len(used),
        "years": [{"year": year, **{key: years[year][key] for key in ("people", "fresh", "stale")}} for year in sorted(years, key=lambda year: year or 9)],
        "weeks": [{"start": start, "made": len(made), "edited": len(edited)} for start, (made, edited) in weeks.items()],
        "terms": [term for term in (_term(term, rows) for term, rows in sorted(terms.items())) if term["people"] >= FEW],
        "combos": _groups(" + ".join(sorted(person["tracks"])) for person in people.values() if len(person["tracks"]) == 2),
        "goals": _groups(goal for goal in map(_goal, people.values()) if goal),
        "gaps": _ranked(gap for person in people.values() if (gap := _gap(person))),
        "days": [{"day": day, "people": daily.get(day, 0)} for day in (month + timedelta(days=n) for n in range(usage.KEPT_DAYS))],
        "pages": _ranked(usage.PAGES[page] for _, page in {(number, page) for number, _, page in found.recent}),
        "often": [{"name": name, "people": often[name]} for name in ("하루", "2~4일", "5~9일", "10일 이상")],
    }


# --- 표로 내려받기 ---

def table_csv(header, rows):
    """엑셀이 한글로 읽게 BOM을 붙인다. 적은 글이 수식으로 읽히지 않게 막고, 3.0학점은 3으로 적는다."""
    def shown(cell):
        return "'" + cell if isinstance(cell, str) and cell[:1] in FORMULA else int(cell) if isinstance(cell, float) and cell.is_integer() else cell

    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(header)
    writer.writerows(map(shown, row) for row in rows)
    return "\ufeff" + out.getvalue()


def roadmaps_csv(found):
    """대표 계획에 담은 과목을 한 줄씩. 학생 번호는 내려받을 때마다 새로 매긴다.

    입학 연도, 학년, 트랙이 모두 같은 학생이 다섯 명이 안 되면 학생 번호까지 비워 과목끼리 이어지지 않게 한다. 다섯 명이 적지 않은 희망 진로도 비운다.
    """
    def kind(person):
        return person["cohort"], person["year"], *[*person["tracks"], None, None][:2]

    kinds, goals = Counter(map(kind, found.people.values())), Counter(map(_goal, found.people.values()))
    about = {number: [new, *kind(person), _goal(person) if goals[_goal(person)] >= FEW else None] if kinds[kind(person)] >= FEW else [None] * 6
             for (number, person), new in zip(found.people.items(), sample(range(1, len(found.people) + 1), len(found.people)))}
    return table_csv(["학생", "입학 연도", "학년", "제1트랙", "제2트랙", "희망 진로", "학기", "과목코드", "과목", "학점", "현황"],
                sorted(([*about[number], term, code, title, credits, STATES[state]] for number, term, code, title, credits, state in found.courses),
                       key=lambda row: (row[0] is None, row[0], row[6], row[7] or "")))


def usage_csv(found):
    return table_csv(["날짜", "화면", "쓴 학생"], ([day, usage.PAGES[page] if page else "전체", people] for day, page, people in found.days))
