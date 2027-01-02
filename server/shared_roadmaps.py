"""로드맵 공개, 찾기, 가져오기. 학생이 계획한 것만 공개하고, 누가 공개했는지와 이수한 과목은 어디에도 싣지 않는다.

학교 교육과정으로 만든 트랙 추천 로드맵과 센터가 올린 로드맵(materials.py)을 함께 찾아 준다. 시연 계정이 공개하거나 올린 것은 그 시연 안에서만 보인다. AI를 쓰지 않는다.
"""
from functools import lru_cache
from itertools import count
import json

from domain.planning import pathways
from domain.planning.tracks import check_pair, load_facts, minimums

from . import accounts, catalog, course_facts, db, history, roadmaps, sessions
from .config import FIRST_PLAN_TERM
from .errors import ApiError, not_found

HIDDEN_AFTER = 3  # 서로 다른 계정이 이만큼 신고하면 목록에서 내려간다.
MAX_LISTED, MAX_POPULAR = 60, 3
_REQUIRED = ("major_basic", "major_required", "liberal_required")
SCHOOL_INTRO = ("학교 교육과정표의 전공기초와 전공필수를 적힌 학기에 모두 넣고, 전공선택은 기준 학점을 채울 만큼 학기마다 고르게 골랐습니다. "
                "전공선택은 다른 과목으로 바꾸어도 됩니다. 교양은 들어 있지 않습니다.")


def _standing(student):
    """지금 학기와 학년."""
    if not (student.get("term") and student.get("year")):
        raise ApiError(409, "SCHOOL_YEAR_NEEDED", "지금 학년을 몰라 학년과 학기를 맞출 수 없습니다.")
    return student["term"], student["year"]


def _tracks(student):
    return [code for code, _ in sorted(catalog.slots(student).items(), key=lambda pair: pair[1])]


# --- 학교 교육과정으로 만든 추천 로드맵 ---

@lru_cache(maxsize=512)
def school(codes):
    """트랙 하나나 둘의 추천 로드맵. 과목 표가 없는 트랙이거나 함께 고를 수 없는 두 트랙이면 None이다."""
    facts = load_facts()["byCode"]
    if any(code not in facts for code in codes) or len(codes) == 2 and check_pair(*codes)["status"] == "blocked":
        return None
    terms = [pathways.pathway([facts[code]], minimums()) for code in codes]
    if not all(terms):
        return None
    jobs = [facts[code]["jobs"] for code in codes]
    both = [job for job in jobs[0] if job in jobs[-1]]
    return {"title": f"{' + '.join(facts[code]['name'] for code in codes)} 추천 로드맵", "intro": SCHOOL_INTRO, "tracks": list(codes), "after": [],
            "job": ", ".join(dict.fromkeys([*both, *jobs[0], *jobs[-1]])),
            "terms": [{"level": term["level"], "activities": [], "courses": [{"courseId": c["code"], **{key: c[key] for key in ("title", "credits", "category", "trackCode")}}
                                                                             for c in term["courses"]]}
                      for term in pathways.pathway([facts[code] for code in codes], minimums())]}


def _school_ids(held, primary, secondary):
    """보여 줄 추천 로드맵. 고른 트랙이 있으면 그 조합 하나이고, 없으면 내 조합, 내 트랙, 나머지 트랙의 순서다."""
    if primary or secondary:
        return [tuple(code for code in (primary, secondary) if code)]
    others = sorted(load_facts()["tracks"], key=lambda track: track["name"])
    return list(dict.fromkeys([*([tuple(held)] if len(held) == 2 else []), *((code,) for code in held), *((track["code"],) for track in others)]))


# --- 학생이 공개한 로드맵 ---

_SORTS = {"imports": lambda row: (row["imports"], row["views"], row["published_at"]), "views": lambda row: (row["views"], row["imports"], row["published_at"]),
          "new": lambda row: row["published_at"]}


def _visible(conn, scope):
    """이 사람에게 보이는 공개 로드맵. 많이 가져간 순서다. 내가 신고한 것과 신고가 모인 것은 빠지고, 내가 공개한 것은 언제나 보인다."""
    rows = [{**row, "kind": "student", "mine": row["owner_id"] == scope.owner_id, "hidden": row["reports"] >= HIDDEN_AFTER, "record": json.loads(row["record_json"])} for row in conn.execute(
        "SELECT s.*, EXISTS (SELECT 1 FROM accounts a WHERE a.owner_id = s.owner_id) AS by_account, count(u.owner_id) AS views, "
        "coalesce(sum(u.imported), 0) AS imports, coalesce(sum(u.reported), 0) AS reports, coalesce(max(u.owner_id = ? AND u.reported), 0) AS declined "
        "FROM shared_roadmaps s LEFT JOIN shared_roadmap_uses u USING (share_id) GROUP BY s.share_id", (scope.owner_id,))]
    seen = sorted((row for row in rows if row["mine"] or row["by_account"] and not row["declined"] and not row["hidden"]), key=_SORTS["imports"], reverse=True)
    return [{**row, "popular": n < MAX_POPULAR and row["imports"] > 0} for n, row in enumerate(seen)]


# --- 센터가 올린 로드맵 ---

def center(conn, scope, share_id=None):
    """센터가 올린 로드맵. 많이 가져간 순서다. share_id를 주면 그 로드맵만 찾는다."""
    return [{**row, "kind": "center", "mine": row["owner_id"] == scope.owner_id, "record": json.loads(row["record_json"])} for row in conn.execute(
        "SELECT c.*, count(u.owner_id) AS views, coalesce(sum(u.imported), 0) AS imports FROM center_roadmaps c LEFT JOIN center_roadmap_uses u USING (share_id) "
        "WHERE (c.owner_id = ? OR c.owner_id IN (SELECT owner_id FROM accounts)) AND c.share_id = coalesce(?, c.share_id) "
        "GROUP BY c.share_id ORDER BY imports DESC, c.published_at DESC", (scope.owner_id, share_id))]


_SCHOOL = {"kind": "school", "label": None, "mine": False, "hidden": False, "popular": False, "views": 0, "imports": 0, "published_at": None, "roadmap_id": None}


def card(share_id, record, row=None):
    """row가 없으면 학교 교육과정으로 만든 로드맵이다."""
    courses, about = [course for term in record["terms"] for course in term["courses"]], {**_SCHOOL, **(row or {})}
    return {"shareId": share_id, "publishedAt": about["published_at"], "roadmapId": about["roadmap_id"] if about["mine"] else None,
            **{key: about[key] for key in ("kind", "label", "mine", "hidden", "popular", "views", "imports")}, **{key: record[key] for key in ("title", "job", "intro")},
            "tracks": [course_facts.track_names().get(code, code) for code in record["tracks"]], "courseCount": len(courses),
            "credits": sum(course["credits"] for course in courses), "activityCount": sum(len(term["activities"]) for term in record["terms"])}


def _fits(record, words, primary=None, secondary=None, label=""):
    """적은 낱말이 제목, 진로, 소개, 트랙, 과목, 활동, 센터가 붙인 구분 어디에든 모두 있는지. 띄어쓰기와 대소문자는 가리지 않는다."""
    first, second = [*record["tracks"], None, None][:2]
    if primary not in (None, first) or secondary not in (None, second):
        return False
    names = [course_facts.track_names().get(code, code) for code in record["tracks"]]
    text = course_facts.plain(" ".join([label, record["title"], record["job"], record["intro"], *names, *(
        row["title"] for term in record["terms"] for row in (*term["courses"], *term["activities"]))]))
    return all(word in text for word in words)


def browse(conn, scope, text="", primary=None, secondary=None, sort="imports"):
    words = [word for part in text.split() if (word := course_facts.plain(part))]
    found = sorted((row for row in _visible(conn, scope) if _fits(row["record"], words, primary, secondary)), key=_SORTS[sort], reverse=True)
    held = _tracks(sessions.student(conn, scope.student_id))
    uploaded = sorted((row for row in center(conn, scope) if _fits(row["record"], words, primary, secondary, row["label"])),
                      key=lambda row: len(set(row["record"]["tracks"]) & set(held)), reverse=True)  # 내 트랙의 로드맵부터
    made = [("-".join(codes), record) for codes in _school_ids(held, primary, secondary) if (record := school(codes)) and _fits(record, words)]
    return {"total": len(found), "shared": [card(row["share_id"], row["record"], row) for row in found[:MAX_LISTED]], "centerTotal": len(uploaded),
            "center": [card(row["share_id"], row["record"], row) for row in uploaded[:MAX_LISTED]], "school": [card(share_id, record) for share_id, record in made]}


def _find(conn, scope, share_id):
    """(내용, 공개하거나 올린 행). 학교 교육과정으로 만든 것이면 행이 없다."""
    codes = tuple(share_id.split("-"))
    if len(codes) <= 2 and (record := school(codes)):
        return record, None
    row = next((row for row in (*center(conn, scope, share_id), *_visible(conn, scope)) if row["share_id"] == share_id), None)
    if row is None:
        raise not_found("SHARED_ROADMAP")
    return row["record"], row


def _used(conn, scope, row, **marks):
    """가입한 계정이 남의 공개 로드맵이나 센터가 올린 로드맵을 열거나 가져간 일을 한 번만 센다."""
    if row is None or row["mine"] or not accounts.is_account(conn, scope):
        return
    uses = "center_roadmap_uses" if row["kind"] == "center" else "shared_roadmap_uses"
    conn.execute(f"INSERT INTO {uses} (share_id, owner_id) VALUES (?, ?) ON CONFLICT DO NOTHING", (row["share_id"], scope.owner_id))
    for mark, value in marks.items():
        conn.execute(f"UPDATE {uses} SET {mark} = ? WHERE share_id = ? AND owner_id = ?", (value, row["share_id"], scope.owner_id))


def full(share_id, record, row=None):
    names = course_facts.track_names()
    return {**card(share_id, record, row), "after": record["after"], "terms": [
        {**term, "courses": [{**{key: value for key, value in course.items() if key != "trackCode"}, "track": names.get(course["trackCode"], course["trackCode"])}
                             for course in term["courses"]]} for term in record["terms"]]}


def view(conn, scope, share_id):
    with db.transaction(conn):
        _used(conn, scope, _find(conn, scope, share_id)[1])
        return full(share_id, *_find(conn, scope, share_id))


def report(conn, scope, share_id):
    if not accounts.is_account(conn, scope):
        raise ApiError(403, "ACCOUNT_ONLY", "가입한 계정에서만 신고할 수 있습니다.")
    with db.transaction(conn):
        row = _find(conn, scope, share_id)[1]
        if row and row["kind"] == "student":  # 학교 자료로 만든 것과 센터가 올린 것은 신고로 내려가지 않는다.
            _used(conn, scope, row, reported=1)


def _name(title, taken):
    """가져온 계획의 이름. 같은 이름이 있으면 뒤에 번호를 붙인다."""
    names = (title[:30].rstrip() if n == 1 else f"{title[:27].rstrip()} {n}" for n in count(1))
    return next(name for name in names if name not in taken)


def bring(conn, scope, share_id, on, now):
    """공개 로드맵으로 내 계획안을 새로 만든다. 이미 들은 과목과 내 과목 목록에 없는 과목은 뺀다.

    내게는 지난 학기인 것 가운데 필수 과목과 활동은 가장 가까운 같은 학기로 옮기고, 나머지 과목은 한 학기에 몰리지 않게 뺀다.
    """
    record, row = _find(conn, scope, share_id)
    term, year = _standing(sessions.student(conn, scope.student_id))
    known = {course["courseId"] for course in roadmaps.catalog(conn, scope, on)["courses"]}
    taken = {course["courseCode"].upper() for course in history.get(conn, scope)["courses"] if course["status"] in ("completed", "registered")}
    items, activities, left, moved = {}, [], [], []
    for part in record["terms"]:
        mine = pathways.term_at(part["level"], term, year, FIRST_PLAN_TERM)
        late = pathways.level_of(mine, term, year) != part["level"]
        for course in part["courses"]:
            code = course["courseId"]
            reason = (("앱의 과목 목록에 없는 과목" if row["kind"] == "center" else "공개한 학생이 직접 적은 과목") if code is None else "이미 들었거나 듣고 있는 과목" if code.upper() in taken
                      else "내 과목 목록에 없는 과목" if code not in known
                      else "지난 학기의 과목이고 필수로 표시되지 않음" if late and course["category"] not in _REQUIRED else None)
            if reason:
                left.append({"title": course["title"], "reason": reason})
            elif code not in items:
                items[code] = {"courseId": code, "term": mine, "kind": "course", "status": "planned"}
                if late:
                    moved.append(course["title"])
        activities += [{"activityId": None, "term": mine, **activity} for activity in part["activities"]]
        moved += [activity["title"] for activity in part["activities"] if late]
    activities += [{"activityId": None, "kind": "after", "points": None, **plan} for plan in record["after"]]
    if not items and not activities:
        raise ApiError(409, "NOTHING_TO_BRING", "가져올 과목이 없습니다. 모두 이미 들었거나, 내 과목 목록에 없거나, 지난 학기의 선택 과목입니다.")
    made = roadmaps.create(conn, scope, {"copyFrom": None, "items": list(items.values()), "activities": activities, "reason": f"'{record['title']}'에서 가져옴",
                                         "name": _name(record["title"], {plan["name"] for plan in roadmaps.list_all(conn, scope)})}, now)
    _used(conn, scope, row, imported=1)
    return {"roadmap": made, "moved": moved, "left": left}


# --- 내 로드맵 공개 ---

def _content(conn, scope, roadmap, on, with_activities=True, with_after=True):
    """공개할 내용. 계획한 과목과 활동만 담고 학기는 학년과 학기로 바꾼다. 이수했거나 신청한 과목은 뺀다."""
    student = sessions.student(conn, scope.student_id)
    term, year = _standing(student)
    courses = {course["courseId"]: course for course in roadmaps.catalog(conn, scope, on)["courses"]}
    codes, terms = {slot: code for code, slot in catalog.slots(student).items()}, {}

    def at(when):
        level = pathways.level_of(when, term, year)
        return terms.setdefault(level, {"level": level, "courses": [], "activities": []})

    def kind(course):
        """이수구분과 그 트랙. 두 트랙에서 구분이 다른 과목은 전공필수인 쪽을 적는다."""
        mine = [(course["tracks"][code], code) for code in codes.values() if code in course["tracks"]]
        return max(mine, key=lambda found: found[0] == "major_required") if mine and course["category"] is None else (course["category"], codes.get(course["trackSlot"]))

    for item in roadmap["items"]:
        course = courses.get(item["courseId"])
        if item["status"] == "planned" and course:
            at(item["term"])["courses"].append({"courseId": None if course.get("custom") else item["courseId"], "title": course["title"], "credits": course["credits"],
                                                **dict(zip(("category", "trackCode"), kind(course)))})
    for activity in roadmap["activities"] if with_activities else ():
        if activity["kind"] != "after":
            at(activity["term"])["activities"].append({key: activity[key] for key in ("kind", "title", "points")})
    after = sorted(({"term": a["term"], "title": a["title"]} for a in roadmap["activities"] if a["kind"] == "after" and with_after), key=lambda a: a["term"])
    return {"tracks": _tracks(student), "terms": sorted(terms.values(), key=lambda t: pathways.order(t["level"])), "after": after}


def _published(conn, scope, roadmap_id):
    """이 계획을 공개한 것. 공개하지 않았으면 None이다."""
    row = next((row for row in _visible(conn, scope) if row["roadmap_id"] == roadmap_id), None)
    return row and full(row["share_id"], row["record"], row)


def draft(conn, scope, roadmap_id, on):
    """공개하기 전에 보여 줄 내용과, 이미 공개한 것이 있으면 그 내용."""
    roadmap = roadmaps.get(conn, scope, roadmap_id)
    goal = history.get(conn, scope)["goal"] or sessions.student(conn, scope.student_id).get("goal") or ""
    record = {"title": "", "intro": "", "job": goal if len(goal) <= 40 else "", **_content(conn, scope, roadmap, on)}
    return {"roadmapId": roadmap_id, "version": roadmap["version"], "preview": {**full("", record), "kind": "student"}, "published": _published(conn, scope, roadmap_id)}


def publish(conn, scope, roadmap_id, change, on, now):
    """본 내용 그대로 공개한다. 이미 공개한 계획이면 그 내용을 바꾸고, 쌓인 신고를 지운다."""
    sessions.expect_student(scope, change["studentId"])
    with db.transaction(conn):
        roadmap = roadmaps.get(conn, scope, roadmap_id)
        roadmaps.expect_version(roadmap, change["expectedVersion"])
        record = {**{key: change[key] for key in ("title", "job", "intro")}, **_content(conn, scope, roadmap, on, change["activities"], change["after"])}
        if not record["terms"]:
            raise ApiError(409, "NOTHING_TO_SHARE", "공개할 계획이 없습니다. 과목을 담아 저장한 뒤 공개하세요.")
        conn.execute("INSERT INTO shared_roadmaps VALUES (?, ?, ?, ?, ?) ON CONFLICT (roadmap_id) DO UPDATE SET "
                     "published_at = excluded.published_at, record_json = excluded.record_json",
                     (db.new_id(), roadmap_id, scope.owner_id, db.iso(now), json.dumps(record, ensure_ascii=False)))
        conn.execute("UPDATE shared_roadmap_uses SET reported = 0 WHERE share_id = (SELECT share_id FROM shared_roadmaps WHERE roadmap_id = ?)", (roadmap_id,))
        return _published(conn, scope, roadmap_id)


def withdraw(conn, scope, roadmap_id):
    """공개를 거둔다. 다른 학생이 이미 가져간 계획안은 그 학생의 것이라 그대로 남는다."""
    roadmaps.get(conn, scope, roadmap_id)
    conn.execute("DELETE FROM shared_roadmaps WHERE roadmap_id = ?", (roadmap_id,))
