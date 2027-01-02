"""계획의 학기·학점 확인과 수정안.

공식 교육과정의 학기와 학교의 신청 학점 상한으로 계획을 확인하고, 문제마다 고치는 방법을 두 가지까지(듣지 못한 과목은 세 가지까지) 만든다.
수정안은 과목을 넣고 옮기고 빼는 목록이며, 적용한 계획을 다시 점검하는 일은 부르는 쪽이 한다. 입력을 바꾸지 않는 순수 함수다.
"""
from functools import lru_cache
from itertools import combinations
import json
from pathlib import Path
import re

_DATA = Path(__file__).resolve().parents[2] / "data" / "academic" / "course-load-2026.json"
PLANNED = ("planned", "registered")
MISSED = ("failed", "cancelled")  # 듣지 못한 과목. 계획에 남아 있어도 학점에 세지 않는다.
LABELS = {"major_basic": "전공기초", "major_required": "전공필수", "major_elective": "전공선택", "liberal_required": "필수교양",
          "liberal_distribution": "선택필수교양", "liberal_elective": "일반교양", "free_elective": "일반선택", None: "이수구분 확인 필요"}
# 다른 과목의 자리를 만들려고 옮길 수 있는 순서. 그 뒤의 구분은 그 과목 때문에 학점이 넘칠 때만 옮긴다.
FLEXIBLE = ("major_elective", "free_elective", "liberal_elective", "liberal_distribution", None)
FIXED = ("liberal_required", "major_basic", "major_required")
REMOVABLE = ("free_elective", "liberal_elective", None, "liberal_distribution", "major_elective")
MAX_MOVES = 3
MAX_OPTIONS = 3  # 듣지 못한 과목의 대안 수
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
        """과목이 열리는 학기 목록. 학년을 알면 교육과정의 학년보다 이른 학기는 뺀다. 개설 자료가 없는 과목은 모든 학기다.

        신청하지 못했다고 표시한 학기(missed)는 다시 권하지 않게 뺀다.
        """
        terms = [term for term in self.terms if term not in fact.get("missed", ())]
        if not fact["opens"]:
            return terms
        found = [term for term in terms if int(term[-1]) in fact["opens"]]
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


_NUMBERED = re.compile(r"(.+?)\(?(III|II|I|[1-3ⅠⅡⅢ])\)?")
_PRACTICE = re.compile(r"IPP|인턴십|현장\s*실습")  # 신청하는 절차가 따로 있어 빈자리에 권하지 않는다.
_NUMBERS = {"1": 1, "I": 1, "Ⅰ": 1, "2": 2, "II": 2, "Ⅱ": 2, "3": 3, "III": 3, "Ⅲ": 3}


def _numbered(title):
    """'웹프레임워크1'을 ("웹프레임워크", 1)로 읽는다. 번호가 없으면 None이다."""
    found = _NUMBERED.fullmatch(re.sub(r"\s", "", title))
    return found and (found[1], _NUMBERS[found[2]])


def sequel(items, facts, item):
    """이 과목 다음에 들으려고 더 뒤의 학기에 계획한 과목. 이름의 번호가 이어지는 것으로 찾는다. 먼저 들어야만 하는지는 학교 자료에 없어 판단하지 않는다."""
    mine = _numbered(facts[item["courseId"]]["title"])
    return next((i for i in items if i["status"] == "planned" and i["term"] > item["term"]
                 and _numbered(facts[i["courseId"]]["title"]) == (mine[0], mine[1] + 1)), None) if mine else None


def missed_issues(items, facts, timeline):
    """계획했지만 듣지 못한 과목. 그 학기에 남는 학점과 다시 열리는 학기, 이어지는 과목을 함께 알린다."""
    issues = []
    for item in items:
        if item["status"] not in MISSED:
            continue
        fact, term = facts[item["courseId"]], item["term"]
        name, later = josa(fact["title"], "을", "를"), [t for t in timeline.opens(fact) if t > term]
        left = sum(facts[course]["credits"] for course in {i["courseId"] for i in items if i["term"] == term and i["status"] in PLANNED})
        parts = [f"{term_name(term)}에 {name} " + ("취소했습니다." if item["status"] == "cancelled" else "이수하지 못했습니다." if item.get("recorded") else "수강신청하지 못했습니다.")]
        if fact["kind"] in FIXED:
            parts.append(f"{fact['trackName'] + ' ' if fact['trackName'] else ''}{LABELS[fact['kind']]} 과목입니다.")
        parts.append(f"이 과목을 빼면 그 학기 계획은 {left:g}학점입니다.")
        parts.append("언제 다시 열리는지는 과목 자료에 없습니다." if not fact["opens"] else
                     f"과목 자료로 보면 다음에는 {term_name(later[0])}에 열립니다." if later else "과목 자료로 보면 남은 학기에는 다시 열리지 않습니다.")
        if following := sequel(items, facts, item):
            parts.append(f"이어지는 {josa(facts[following['courseId']]['title'], '은', '는')} {term_name(following['term'])}에 담겨 있습니다.")
        issues.append({"code": "COURSE_MISSED", "ruleId": "PLAN-RESULT", "sourceStatus": "verified", "itemIds": [item["itemId"]], "status": "action_required",
                       "severity": "warning", "message": " ".join(parts), "sourceUrl": fact["sourceUrl"]})
    return issues


def substitutes(item, order, facts, timeline, known=()):
    """듣지 못한 과목의 빈자리에 넣을 만한 과목. order(추천 순서) 가운데 이수구분과 트랙이 같고 그 학기에 열리는 것만, 학점이 같고 학년이 가까운 것부터 늘어놓는다.

    꼭 들어야 하는 과목은 대신할 수 없으므로 그 빈자리에는 같은 트랙의 선택과목이나 다른 교양도 넣는다. 교양은 교육과정에 학기가 없어 다른 학기에만
    열렸던 과목도 넣고 확인이 필요하다고 적는다. known은 그 전에 들었거나 계획한 과목의 이름이다. '언어2'는 '언어1'이 거기에 있을 때만 권한다.
    """
    lost, term, half, year = facts[item["courseId"]], item["term"], int(item["term"][-1]), timeline.year(item["term"])
    steps = {_numbered(title) for title in known}

    def group(fact):
        return (fact["kind"] or "").split("_")[0] if lost["kind"] in FIXED else fact["kind"]

    def fits(fact):
        mine = _numbered(fact["title"])
        return (lost["kind"] is not None and group(fact) == group(lost) and (None in (fact["trackName"], lost["trackName"]) or fact["trackName"] == lost["trackName"])
                and fact["opens"] and not _PRACTICE.search(fact["title"]) and (mine is None or mine[1] == 1 or (mine[0], mine[1] - 1) in steps)
                and (term in timeline.opens(fact) or half not in fact["opens"] and not fact["curriculum"] and term not in fact.get("missed", ())))

    def order_of(code):
        fact = facts[code]
        opened = fact["opens"].get(half)
        return half not in fact["opens"], fact["credits"] != lost["credits"], abs(year - opened) if year and opened else 0
    return sorted((code for code in order if fits(facts[code])), key=order_of)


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
            f"교육과정 {curriculum_name(fact['curriculum'])}" if fact["curriculum"] else None,
            f"{after[-1]}학기에 열리는지 확인 필요" if after and fact["opens"] and int(after[-1]) not in fact["opens"] else None]))
        self.changes.append({"op": op, "courseId": course_id, "itemId": item_id, "title": fact["title"], "credits": fact["credits"],
                             "from": before, "to": after, "text": text, "note": note, "sourceUrl": fact["sourceUrl"]})

    def add(self, course_id, term):
        item_id = f"fix:{course_id}:{term}"
        self.items.append({"itemId": item_id, "courseId": course_id, "term": term, "kind": "course", "status": "planned", "recognitionStatus": "needs_review"})
        self._record("add", course_id, None, None, term, f"{term_name(term)}에 {self.facts[course_id]['title']} 넣기")

    def move(self, item_id, term):
        item = next(i for i in self.items if i["itemId"] == item_id)
        before, item["term"], item["status"] = item["term"], term, "planned"  # 듣지 못한 과목도 옮기면 다시 계획이다.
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


def _postponed(board, item, timeline):
    """듣지 못한 과목을 다음에 열리는 학기로 미룬 계획. 자리가 없으면 선택과목을 옮겨 만들고, 이어지는 과목이 그보다 뒤가 아니게 되면 함께 미룬다."""
    course_id, following = item["courseId"], sequel(board.items, board.facts, item)
    later = [term for term in timeline.opens(board.facts[course_id]) if term > item["term"]]
    free = board.free(course_id, later)
    made = board.copy() if free else _relieve(board, later[0], board.facts[course_id]["credits"], FLEXIBLE, _mover(timeline)) if later else None
    if made is None:
        return None
    term = (free or later)[0]
    made.move(item["itemId"], term)
    now = following and next(i for i in made.items if i["itemId"] == following["itemId"])
    if now and now["term"] <= term:
        after = made.free(now["courseId"], [t for t in timeline.opens(board.facts[now["courseId"]]) if t > term])
        if after:
            made.move(now["itemId"], after[0])
    return made


def _missed(need, board, timeline):
    """듣지 못한 과목의 대안. 다음에 열리는 학기로 미루거나 빈자리에 다른 과목을 넣는다. 꼭 들어야 하는 과목은 빼지 않고 미룬 채로 빈자리만 채운다."""
    item = next(i for i in board.items if i["itemId"] == need["itemId"])
    term, dropped = item["term"], board.copy()
    dropped.remove(item["itemId"])
    again = any(i["courseId"] == item["courseId"] and i["status"] in PLANNED for i in board.items)  # 이미 다른 학기에 다시 담았다.
    later, options = None if again else _postponed(board, item, timeline), []
    if later:
        when = term_name(next(i["term"] for i in later.items if i["itemId"] == item["itemId"]))
        options.append((f"{when}로 미루기", later, []))
    elif again:
        options.append(("듣지 못한 학기에서만 빼기", dropped, []))
    base, title = (later, f"{when}로 미루고 ") if later and board.facts[item["courseId"]]["kind"] in FIXED else (dropped, "")
    for course_id in need["courses"]:
        if len(options) < MAX_OPTIONS and base.free(course_id, [term]):
            made = base.copy()
            made.add(course_id, term)
            options.append((f"{title}빈자리에 {board.facts[course_id]['title']} 넣기", made, []))
    if len(options) < MAX_OPTIONS and base is dropped:
        options.append(("계획에서 빼기", dropped, []))
    return options


def propose(need, items, facts, timeline, limit=None):
    """문제 하나의 수정안 [{"title", "changes", "items", "left"}]. 고칠 방법을 찾지 못하면 비어 있다.

    need는 {"kind": "required", "courses", "credits"(모르면 None)}, {"kind": "load", "term", "limit"}, {"kind": "term", "itemId"},
    {"kind": "repeat", "itemId"}, {"kind": "missed", "itemId", "courses"(빈자리에 넣을 만한 과목)} 가운데 하나다.
    facts에는 계획과 need에 나온 모든 과목이 있어야 한다. limit은 학기마다 채울 수 있는 학점이다.
    """
    make = {"required": _required, "load": _overloaded, "term": _mismatched, "repeat": _repeated, "missed": _missed}[need["kind"]]
    found, seen = [], []
    for title, board, left in make(need, _Board(items, facts, limit), timeline):
        same = {(c["op"], c["courseId"], c["from"], c["to"]) for c in board.changes}
        if same not in seen:
            seen.append(same)
            found.append({"title": title, "changes": board.changes, "items": board.items, "left": left})
    return found
