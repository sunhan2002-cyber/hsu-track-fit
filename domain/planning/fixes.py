"""계획의 학기·학점 확인과 수정안.

공식 교육과정의 학기와 학교의 신청 학점 상한으로 계획을 확인하고, 문제마다 고치는 방법을 두 가지까지 만든다.
수정안은 과목을 넣고 옮기고 빼는 목록이며, 적용한 계획을 다시 점검하는 일은 부르는 쪽이 한다. 입력을 바꾸지 않는 순수 함수다.
"""
from functools import lru_cache
from itertools import combinations
import json
from pathlib import Path
import re

_DATA = Path(__file__).resolve().parents[2] / "data" / "academic" / "course-load-2026.json"
PLANNED = ("planned", "registered")
LABELS = {"major_basic": "전공기초", "major_required": "전공필수", "major_elective": "전공선택", "liberal_required": "필수교양",
          "liberal_distribution": "선택필수교양", "liberal_elective": "일반교양", "free_elective": "일반선택", None: "이수구분 확인 필요"}
# 다른 과목의 자리를 만들려고 옮길 수 있는 순서. 그 뒤의 구분은 그 과목 때문에 학점이 넘칠 때만 옮긴다.
FLEXIBLE = ("major_elective", "free_elective", "liberal_elective", "liberal_distribution", None)
FIXED = ("liberal_required", "major_basic", "major_required")
REMOVABLE = ("free_elective", "liberal_elective", None, "liberal_distribution", "major_elective")
MAX_MOVES = 3
MAX_CANDIDATES = 12  # 한 학기에 이보다 많이 담았으면 앞 구분의 과목부터 이만큼만 견준다.


@lru_cache(maxsize=1)
def load_limits():
    with _DATA.open(encoding="utf-8") as stream:
        return json.load(stream)


def school_limit(cohort=None):
    """이 학번의 학기당 신청 학점 {"maximum", "extra"}. 학번을 모르면 지금 다니는 학생 대부분인 16학번 이후 기준이다."""
    rows = load_limits()["limits"]
    return next((row for row in rows if row["cohortYear"][0] <= (cohort or 0) <= row["cohortYear"][1]), rows[0])


def term_name(term):
    return f"{term[:4]}년 {term[-1]}학기"


def josa(name, closed, opened):
    """이름 뒤에 조사를 붙인다. 괄호 같은 기호를 빼고 마지막 글자의 받침을 보며, 숫자와 영문자는 읽는 소리로 정한다."""
    last = re.sub(r"[\W_]", "", name)[-1:]
    batchim = (ord(last) - 0xAC00) % 28 if "가" <= last <= "힣" else last.upper() in tuple("013678LMNR")
    return name + (closed if batchim else opened)


def _index(term):
    return int(term[:4]) * 2 + int(term[-1]) - 1


class Timeline:
    """계획할 수 있는 학기와 그때의 학년.

    졸업 예정 연월(YYYYMM)이 있으면 그 학기까지, 없으면 지금 학년에서 4학년 2학기까지 본다. 둘 다 모르면 여덟 학기를 보고
    학년은 None이다. 학년은 두 자료 가운데 높은 쪽으로 읽어 들을 수 있는 과목을 미루지 않는다.
    """

    def __init__(self, first, *, year=None, term=None, graduation=None, planned=()):
        start, ends = _index(first), []
        if graduation:
            ends.append(_index(f"{graduation // 100 - 1}-2" if graduation % 100 == 2 else f"{graduation // 100}-1"))
        if year and term:
            ends.append(_index(term) + 8 - 2 * year + (term[-1] == "1"))
        self._eighth = min(ends, default=None)
        last = max(ends[0] if ends else start + 7, start + 1, *(_index(t) for t in planned))
        self.terms = [f"{n // 2}-{n % 2 + 1}" for n in range(start, min(last, start + 15) + 1)]

    def year(self, term):
        return None if self._eighth is None else max(1, min(4, (9 - self._eighth + _index(term)) // 2))

    def opens(self, fact):
        """과목이 열리는 학기 목록. 학년을 알면 교육과정의 학년보다 이른 학기는 뺀다. 개설 자료가 없는 과목은 모든 학기다."""
        if not fact["opens"]:
            return self.terms
        found = [term for term in self.terms if int(term[-1]) in fact["opens"]]
        ready = [term for term in found if (self.year(term) or 9) >= (fact["opens"][int(term[-1])] or 0)]
        return ready or found


def openings(curriculum, offered=()):
    """과목이 열리는 학기와 그 학년 {학기: 학년}. 교육과정에 적힌 학기에 시간표에 있던 학기를 더한다. 자료가 없으면 비어 있다."""
    found = {}
    for value in sorted(curriculum):
        found.setdefault(int(value[-1]), int(value[0]))
    for term in offered:
        found.setdefault(int(term[-1]), min(found.values(), default=None))
    return found


def curriculum_name(curriculum):
    """["3-1"]을 '3학년 1학기'로 적는다."""
    return ", ".join(f"{value[0]}학년 {value[-1]}학기" for value in curriculum)


def term_issues(items, facts, cohort=None):
    """교육과정과 다른 학기에 담은 과목과, 학교의 신청 학점 상한을 넘은 학기. 다음 학기 시간표가 아니므로 학기 문제는 확인할 일로 남긴다."""
    issues, totals, limits = [], {}, load_limits()

    def add(code, rule_id, item_ids, status, message, url):
        issues.append({"code": code, "ruleId": rule_id, "sourceStatus": "verified", "itemIds": item_ids, "status": status,
                       "severity": "warning", "message": message, "sourceUrl": url})

    for item in items:
        fact = facts[item["courseId"]]
        if item["status"] in PLANNED:
            totals.setdefault(item["term"], {}).setdefault(item["courseId"], item["itemId"])
        if item["status"] == "planned" and fact["curriculum"] and int(item["term"][-1]) not in fact["opens"]:
            add("OFFERING_MISMATCH", "HSU-CURRICULUM-TERM", [item["itemId"]], "needs_review",
                f"{josa(fact['title'], '은', '는')} 공식 교육과정에 {curriculum_name(fact['curriculum'])} 과목으로 올라 있는데 {term_name(item['term'])}에 담았습니다. "
                "그 학기에 열리지 않을 수 있습니다.", fact["sourceUrl"])
    rule = school_limit(cohort)
    for term, courses in sorted(totals.items()):
        total = sum(facts[course]["credits"] for course in courses)
        if total > rule["maximum"]:
            most = rule["maximum"] + rule["extra"]
            over = total > most
            add("SCHOOL_LOAD_EXCEEDED", "HSU-CREDIT-LIMIT", list(courses.values()), "action_required" if over else "needs_review",
                f"{term_name(term)}에 {total:g}학점을 담았습니다. 학교의 학기당 신청 상한은 {rule['maximum']}학점이고, "
                f"{limits['extraCondition']}만 {most}학점까지 신청할 수 있습니다.", limits["sourceUrl"])
    return issues


class _Board:
    """수정안을 만들면서 바뀌는 계획. 원래 계획은 그대로 둔다."""

    def __init__(self, items, facts, limit, changes=()):
        self.items, self.facts, self.limit, self.changes = [dict(item) for item in items], facts, limit, list(changes)

    def copy(self):
        return _Board(self.items, self.facts, self.limit, self.changes)

    def credits(self, term):
        return sum(self.facts[course]["credits"] for course in {i["courseId"] for i in self.items if i["term"] == term and i["status"] in PLANNED})

    def room(self, term):
        return float("inf") if self.limit is None else self.limit - self.credits(term)

    def free(self, course_id, terms):
        """자리가 있고 같은 과목이 아직 없는 학기."""
        return [t for t in terms if self.room(t) >= self.facts[course_id]["credits"]
                and not any(i["courseId"] == course_id and i["term"] == t for i in self.items)]

    def _record(self, op, course_id, item_id, before, after, text):
        fact = self.facts[course_id]
        note = " · ".join(filter(None, [
            f"{fact['trackName']} {LABELS[fact['kind']]}" if fact["trackName"] else LABELS[fact["kind"]],
            f"교육과정 {curriculum_name(fact['curriculum'])}" if fact["curriculum"] else None]))
        self.changes.append({"op": op, "courseId": course_id, "itemId": item_id, "title": fact["title"], "credits": fact["credits"],
                             "from": before, "to": after, "text": text, "note": note, "sourceUrl": fact["sourceUrl"]})

    def add(self, course_id, term):
        item_id = f"fix:{course_id}:{term}"
        self.items.append({"itemId": item_id, "courseId": course_id, "term": term, "kind": "course", "status": "planned", "recognitionStatus": "needs_review"})
        self._record("add", course_id, None, None, term, f"{term_name(term)}에 {self.facts[course_id]['title']} 넣기")

    def move(self, item_id, term):
        item = next(i for i in self.items if i["itemId"] == item_id)
        before, item["term"] = item["term"], term
        self._record("move", item["courseId"], item_id, before, term,
                     f"{josa(self.facts[item['courseId']]['title'], '을', '를')} {term_name(before)}에서 {term_name(term)}로 옮기기")

    def remove(self, item_id):
        item = next(i for i in self.items if i["itemId"] == item_id)
        self.items.remove(item)
        self._record("remove", item["courseId"], item_id, item["term"], None,
                     f"{term_name(item['term'])}에서 {self.facts[item['courseId']]['title']} 빼기")


def _elsewhere(board, item, timeline):
    """옮길 학기. 다음에 열리는 학기를 먼저, 없으면 바로 앞에 열리는 학기를 쓴다."""
    terms = board.free(item["courseId"], timeline.opens(board.facts[item["courseId"]]))
    later = [term for term in terms if term > item["term"]]
    return later[0] if later else terms[-1] if terms else None


def _relieve(board, term, room, kinds, act):
    """term에 room 학점이 비도록 act(계획, 항목)로 과목을 옮기거나 뺀다. 적은 과목, kinds의 앞 구분, 가까운 학기, 나중에 넣은 과목의 순서로 고른다."""
    movable = [i for i in board.items if i["term"] == term and i["status"] == "planned" and board.facts[i["courseId"]]["kind"] in kinds]
    movable = sorted(movable, key=lambda i: kinds.index(board.facts[i["courseId"]]["kind"]))[:MAX_CANDIDATES]
    for size in range(1, min(MAX_MOVES, len(movable)) + 1):
        found = []
        for group in combinations(movable, size):
            trial = board.copy()
            if all(act(trial, item) for item in group) and trial.room(term) >= room:
                distance = sum(abs(_index(c["to"]) - _index(c["from"])) for c in trial.changes[len(board.changes):] if c["to"])
                found.append(((sum(kinds.index(board.facts[i["courseId"]]["kind"]) for i in group), distance, trial.room(term),
                               [-board.items.index(i) for i in group[::-1]]), trial))
        if found:
            return min(found, key=lambda row: row[0])[1]
    return None


def _mover(timeline):
    def act(board, item):
        term = _elsewhere(board, item, timeline)
        if term:
            board.move(item["itemId"], term)
        return term is not None
    return act


def _remover(board, item):
    board.remove(item["itemId"])
    return True


def _picks(need, facts, timeline):
    """부족한 학점만큼 교육과정 순서로 고른다. 남은 학기에 열리지 않는 과목과 장기 현장실습(IPP) 과목은 뒤로 미루고, 학점을 모르면 한 과목만 고른다."""
    def order(course_id):
        fact = facts[course_id]
        opens = timeline.opens(fact)
        return (not opens, fact["last"], min(((year or 9, half) for half, year in fact["opens"].items()), default=(9, 9)), course_id)
    picked, total = [], 0
    for course_id in sorted(need["courses"], key=order):
        if total >= (need["credits"] or 1):
            break
        picked.append(course_id)
        total += facts[course_id]["credits"]
    return picked


def _filled(board, picks, timeline, make_room):
    """필수과목을 차례로 넣는다. make_room이면 제 학기의 선택과목을 옮겨 자리를 만들고, 아니면 자리가 있는 학기를 찾는다."""
    left = []
    for course_id in picks:
        terms = timeline.opens(board.facts[course_id])
        free = board.free(course_id, terms)
        made = None
        if make_room and terms and free[:1] != terms[:1]:
            made = _relieve(board, terms[0], board.facts[course_id]["credits"], FLEXIBLE, _mover(timeline))
        if made:
            board = made
            board.add(course_id, terms[0])
        elif free:
            board.add(course_id, free[0])
        else:
            left.append(course_id)
    return board, left


def _required_title(board, moved):
    added = [c for c in board.changes if c["op"] == "add"]
    if len(added) == 1:
        what = f"{term_name(added[0]['to'])}에 {board.facts[added[0]['courseId']]['title']} 넣"
    else:
        fact = board.facts[added[0]["courseId"]]
        what = f"{fact['trackName'] + ' ' if fact.get('trackName') else ''}{LABELS[fact['kind']]} {len(added)}과목을 학기별로 넣"
    moves = [c for c in board.changes if c["op"] == "move"]
    if moves:
        return what + f"고 {moves[0]['title'] if len(moves) == 1 else f'다른 {len(moves)}과목'} 옮기기"
    return f"담은 과목은 그대로 두고 {what}기" if moved else what + "기"


def _required(need, board, timeline):
    picks = _picks(need, board.facts, timeline)
    options = [_filled(board.copy(), picks, timeline, make_room) for make_room in (True, False)]
    moved = any(change["op"] == "move" for change in options[0][0].changes)
    return [(_required_title(made, moved), made, left) for made, left in options if made.changes]


def _overloaded(need, board, timeline):
    term, board = need["term"], board.copy()
    board.limit = need["limit"] if board.limit is None else min(board.limit, need["limit"])
    moved, removed = _relieve(board, term, 0, FLEXIBLE + FIXED, _mover(timeline)), _relieve(board, term, 0, REMOVABLE, _remover)
    options = []
    if moved:
        moves = moved.changes
        options.append((f"{josa(moves[0]['title'], '을', '를')} {term_name(moves[0]['to'])}로 옮기기" if len(moves) == 1 else f"{len(moves)}과목을 다른 학기로 옮기기", moved, []))
    if removed:
        names = [change["title"] for change in removed.changes]
        options.append((f"{names[0]} 빼기" if len(names) == 1 else f"{len(names)}과목 빼기", removed, []))
    return options


def _mismatched(need, board, timeline):
    item = next(i for i in board.items if i["itemId"] == need["itemId"])
    terms, options = board.free(item["courseId"], timeline.opens(board.facts[item["courseId"]])), []
    later, earlier = [t for t in terms if t > item["term"]], [t for t in terms if t < item["term"]]
    for term, verb in ((later[0] if later else None, "미루기"), (earlier[-1] if earlier else None, "당기기")):
        if term:
            made = board.copy()
            made.move(item["itemId"], term)
            options.append((f"{term_name(term)}로 {verb}", made, []))
    return options


def _repeated(need, board, timeline):
    made = board.copy()
    item = next(i for i in made.items if i["itemId"] == need["itemId"])
    same = [i for i in made.items if (i["courseId"], i["term"]) == (item["courseId"], item["term"])]
    kept = next((i for i in same if i["status"] != "planned"), same[0])  # 이미 신청했거나 들은 쪽을 남긴다.
    for other in same:
        if other is not kept and other["status"] == "planned":
            made.remove(other["itemId"])
    return [("하나만 남기기", made, [])]


def propose(need, items, facts, timeline, limit=None):
    """문제 하나의 수정안 [{"title", "changes", "items", "left"}]. 고칠 방법을 찾지 못하면 비어 있다.

    need는 {"kind": "required", "courses", "credits"(모르면 None)}, {"kind": "load", "term", "limit"}, {"kind": "term", "itemId"},
    {"kind": "repeat", "itemId"} 가운데 하나다. facts에는 계획과 need에 나온 모든 과목이 있어야 한다. limit은 학기마다 채울 수 있는 학점이다.
    """
    make = {"required": _required, "load": _overloaded, "term": _mismatched, "repeat": _repeated}[need["kind"]]
    found, seen = [], []
    for title, board, left in make(need, _Board(items, facts, limit), timeline):
        same = {(c["op"], c["courseId"], c["from"], c["to"]) for c in board.changes}
        if same not in seen:
            seen.append(same)
            found.append({"title": title, "changes": board.changes, "items": board.items, "left": left})
    return found
