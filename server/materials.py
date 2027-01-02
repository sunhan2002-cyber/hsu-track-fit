"""자료 올리기(OT 3순위). 운영자가 추천·졸업생 로드맵과 학기 과목 목록을 표 파일로 올리고, 앱이 쓰는 학사 자료가 어디까지 있는지 본다.

올린 파일은 읽기만 하고 남기지 않는다. 먼저 결과만 보여 주고, 확인한 운영자가 같은 파일을 다시 보내면 저장한다. 고칠 곳이 하나라도 있으면 아무것도 저장하지 않는다.
시연에서 올린 로드맵은 그 시연 안에서만 보이고, 모두가 함께 쓰는 과목 목록은 시연에서 넣지 못한다.
"""
from collections import Counter, defaultdict
import csv
import io
import json
from pathlib import Path
import re
import shutil

from domain.planning import pathways
from domain.planning.graduation import load_rules
from domain.planning.tracks import load_facts

from . import catalog, course_facts, db, documents, history_import, operations, shared_roadmaps
from .config import FIRST_PLAN_TERM, KST, ROOT
from .errors import ApiError, not_found
from .history_import import clean, compact
from .schemas import trackless

MAX_ROADMAPS, MAX_DEMO_ROADMAPS, MAX_LINES = 300, 10, 200
CATEGORY_NAMES = {"major_basic": "전공기초", "major_required": "전공필수", "major_elective": "전공선택", "liberal_required": "필수교양",
                  "liberal_distribution": "선택필수교양", "liberal_elective": "일반교양", "free_elective": "일반선택"}
ACTIVITIES = {"비교과": "program", "교외활동": "external", "대외활동": "external", "자격증": "external", "학사제도": "system", "졸업후": "after"}
# 열마다 쓸 수 있는 이름. 맨 앞의 이름이 양식에 적힌 이름이다.
ROADMAP = {"year": ("학년",), "half": ("학기",), "kind": ("구분", "이수구분"), "title": ("과목·활동", "과목명", "교과목명", "활동명"),
           "code": ("과목코드", "교과코드", "학수번호"), "credits": ("학점",), "points": ("포인트",)}
SECTIONS = {"courseCode": ("과목코드", "교과코드", "교과목코드", "학수번호"), "section": ("분반",), "title": ("과목명", "교과목명", "교과명"), "credits": ("학점",),
            "category": ("이수구분", "구분"), "track": ("트랙", "트랙명", "개설트랙"), "objective": ("수업목표",), "syllabusUrl": ("강의계획서", "강의계획서주소")}


class Problems(ValueError):
    """고칠 곳 [{"line", "message"}]. line이 None이면 파일 전체의 문제다."""

    def __init__(self, *found):
        self.found = [{"line": line, "message": message} for line, message in found]
        super().__init__(len(found))


def _refused(error, unread, **empty):
    return {"problemCount": len(error.found), "problems": error.found[:50], "unread": unread, "saved": False, **empty}


def _operator(conn, scope, settings):
    found = operations.role(conn, scope, settings)
    if found is None:
        raise ApiError(403, "OPERATOR_ONLY", "운영자로 정한 계정만 쓸 수 있습니다.")
    return found


# --- 파일 읽기 ---

def _unreadable():
    return ApiError(422, "FILE_UNREADABLE", "파일을 읽지 못했습니다. 암호를 풀고 표만 남겨 엑셀(.xlsx)이나 CSV로 다시 저장해 주세요.")


def _written(cells):
    """앱이 내려 준 표에서 수식으로 읽히지 않게 붙인 작은따옴표를 뗀다(operations.table_csv)."""
    return [cell[1:] if cell[:1] == "'" and cell[1:2] in operations.FORMULA else cell for cell in cells]


def read(data, filename):
    """올린 파일의 표마다 [(줄 번호, 칸들)]. CSV는 UTF-8이나 한글 윈도의 CP949로 읽는다."""
    suffix = Path(filename or "").suffix.lower()
    if suffix not in (".xlsx", ".xls", ".csv"):
        raise ApiError(415, "FILE_TYPE", "엑셀(.xlsx, .xls)이나 CSV 파일을 올려 주세요.")
    if not data or len(data) > history_import.MAX_BYTES:
        raise ApiError(413, "FILE_SIZE", "비어 있지 않은 10MB 이하의 파일을 올려 주세요.")
    if suffix != ".csv":
        try:
            return [[(line, _written(cells)) for line, cells in enumerate(rows, 1)] for rows in history_import.isolated(data, suffix, "sheets")["sheets"]]
        except ApiError:
            raise _unreadable() from None
    for encoding in ("utf-8-sig", "cp949"):
        try:
            reader, rows, start = csv.reader(io.StringIO(data.decode(encoding), newline=""), strict=True), [], 1
            for cells in reader:
                rows.append((start, _written(cells)))
                start = reader.line_num + 1
            return [rows]
        except UnicodeDecodeError:
            continue
        except csv.Error:
            break
    raise _unreadable()


def _rows(tables, columns, needed, limit):
    """열 이름이 적힌 줄을 표마다 앞의 열 줄에서 찾아, 그 아래를 [(줄 번호, {열: 값})]로 읽는다. 쓰지 않는 열의 이름도 함께 준다."""
    for table in tables:
        for at, (_, header) in enumerate(table[:10]):
            names = [compact(cell) for cell in header]
            places = {key: next((names.index(name) for name in aliases if name in names), None) for key, aliases in columns.items()}
            if any(places[key] is None for key in needed):
                continue
            rows = [(line, cells) for line, cells in table[at + 1:] if any(map(compact, cells))]
            if not rows:
                raise Problems((None, "열 이름 아래에 내용이 없습니다."))
            if len(rows) > limit:
                raise Problems((None, f"한 번에 {limit:,}줄까지 올릴 수 있습니다. 이 파일은 {len(rows):,}줄입니다."))
            if shifted := [line for line, cells in rows if any(map(compact, cells[len(names):]))]:
                raise Problems(*((line, "열이 첫 줄보다 많아 값이 밀렸습니다. 쉼표가 든 값은 큰따옴표로 감싸 주세요.") for line in shifted))
            return ([(line, {key: cells[place] if place is not None and place < len(cells) else "" for key, place in places.items()}) for line, cells in rows],
                    [clean(cell) for place, cell in enumerate(header) if compact(cell) and place not in places.values()])
    raise Problems((None, f"열 이름이 적힌 줄을 찾지 못했습니다. 꼭 있어야 하는 열: {', '.join(columns[key][0] for key in needed)}"))


def _number(text, low, high):
    """'3', '3학년', '20포인트'처럼 적은 수. 범위를 벗어나거나 수가 아니면 None이다."""
    found = re.fullmatch(r"(\d{1,4})(?:학년|학기|년차|포인트|점|P)?", compact(text), re.I)
    return int(found[1]) if found and low <= int(found[1]) <= high else None


def _credits(text):
    found = re.fullmatch(r"(\d{1,2}(?:\.[05])?)(?:학점)?", compact(text))
    return float(found[1]) if found and 0 < float(found[1]) <= 30 else None


# --- 로드맵 올리기 ---

class _Courses:
    """적은 과목을 앱의 과목과 잇는다."""

    def __init__(self, conn, tracks):
        self.tracks, shared = tracks, catalog.shared(conn)
        self.listed, self.known, self.named = shared["listed"], {course["courseId"].upper(): course for course in shared["data"]["courses"]}, defaultdict(list)
        for course in self.known.values():
            if course["sourceStatus"] != "synthetic":  # 시연용 과목은 과목코드로만 찾는다.
                self.named[course_facts.plain(course["title"])].append(course)

    def places(self, code, title):
        """이 과목이 속한 {트랙: 이수구분}. 학교 교육과정표에 없으면 시간표에서 찾는다."""
        return course_facts.curriculum_tracks(code, title) or {track: category for track, category in self.listed.get(code, (None, None, ()))[2] if track}

    def find(self, code, title):
        """과목코드가 있으면 그 과목, 없으면 이름이 같은 과목. 이름이 같은 과목이 여럿이면 이 로드맵의 트랙에 하나뿐일 때만 고른다."""
        if code:
            return self.known.get(code.upper())
        found = self.named[course_facts.plain(title)]
        mine = [course for course in found if set(self.places(course["courseId"], course["title"])) & set(self.tracks)]
        return next((rows[0] for rows in (found, mine) if len(rows) == 1), None)

    def track(self, code, title, category):
        """전공 과목이면 이 로드맵의 어느 트랙 과목인지. 두 트랙에 모두 있으면 이수구분이 같은 쪽이고, 그래도 정해지지 않으면 None이다."""
        if trackless(category):
            return None
        places = self.places(code, title)
        fits = [track for track in self.tracks if track in places]
        fits = [track for track in fits if places[track] == category] or fits or self.tracks
        return fits[0] if len(fits) == 1 else None


def _roadmap(conn, rows, tracks):
    """표를 로드맵의 학기와 졸업 후 계획으로. 앱의 과목과 잇지 못한 과목과, 과목코드를 따라 이름을 바꾼 과목도 알려 준다."""
    courses, terms, after, seen, unmatched, renamed, problems = _Courses(conn, tracks), {}, [], {}, [], [], []
    for line, row in rows:
        kind, title = ACTIVITIES.get(compact(row["kind"])) or history_import.CATEGORIES.get(compact(row["kind"])), clean(row["title"])
        year, half, wrong = _number(row["year"], 1, 6), _number(row["half"], 1, 2), []
        if kind is None:
            wrong.append("구분을 양식에 있는 이름으로 적어 주세요. 예: 전공필수, 비교과, 졸업 후")
        if not 0 < len(title) <= 200:
            wrong.append("과목이나 활동의 이름을 200자 안으로 적어 주세요.")
        if year is None or kind == "after" and year > 5:
            wrong.append("학년은 1부터 6까지, 졸업 후 계획은 몇 년 차인지 1부터 5까지 적어 주세요.")
        if half is None and kind != "after":
            wrong.append("학기는 1이나 2로 적어 주세요.")
        points = _number(row["points"], 1, 1000)
        if clean(row["points"]) and (points is None or kind != "program"):
            wrong.append("포인트는 비교과에만 1부터 1000까지의 수로 적어 주세요.")
        if wrong:
            problems += [(line, message) for message in wrong]
            continue
        if kind == "after":
            after.append({"term": f"G{year}", "title": title})
            continue
        term = terms.setdefault(f"{year}-{half}", {"level": f"{year}-{half}", "activities": [], "courses": []})
        if kind in ("program", "external", "system"):
            term["activities"].append({"kind": kind, "title": title, "points": points})
            continue
        course = courses.find(compact(row["code"]), title)
        code, name, credits = (course["courseId"], course["title"], course["credits"]) if course else (None, title, _credits(row["credits"]))
        if credits is None:
            problems.append((line, "앱의 과목 목록에 없는 과목입니다. 과목코드를 고치거나 학점을 적어 주세요."))
        elif code in seen:
            problems.append((line, f"{seen[code]}번째 줄과 같은 과목입니다."))
        else:
            if course:
                seen[code] = line
            else:
                unmatched.append(title)
            if course_facts.plain(name) != course_facts.plain(title):
                renamed.append({"written": title, "course": name})
            term["courses"].append({"courseId": code, "title": name, "credits": credits, "category": kind, "trackCode": courses.track(code or "", name, kind)})
    if problems:
        raise Problems(*problems)
    if not terms:
        raise Problems((None, "학기마다 들을 과목이나 활동이 없습니다."))
    return ({"terms": sorted(terms.values(), key=lambda term: pathways.order(term["level"])), "after": sorted(after, key=lambda plan: plan["term"])},
            {"unmatched": unmatched, "renamed": renamed})


def upload_roadmap(conn, scope, settings, data, filename, about, save, now):
    """표 하나를 로드맵 하나로 읽는다. save면 학생에게 공개한다."""
    role, tracks = _operator(conn, scope, settings), [code for code in about["tracks"] if code]
    if len(set(tracks)) != len(tracks) or any(code not in course_facts.track_names() for code in tracks) or about["tracks"][1] and not about["tracks"][0]:
        raise ApiError(400, "TRACKS_INVALID", "제1트랙부터 서로 다른 트랙을 골라 주세요.")
    label, unread = about["label"], []
    try:
        rows, unread = _rows(read(data, filename), ROADMAP, ("year", "half", "kind", "title"), MAX_LINES)
        content, notes = _roadmap(conn, rows, tracks)
    except Problems as error:
        return _refused(error, unread, preview=None, unmatched=[], renamed=[])
    record, share_id = {**{key: about[key] for key in ("title", "job", "intro")}, "tracks": tracks, **content}, db.new_id()
    row = {"share_id": share_id, "owner_id": scope.owner_id, "label": label, "published_at": db.iso(now)}
    if save:
        with db.transaction(conn):
            if conn.execute("SELECT count(*) FROM center_roadmaps WHERE owner_id = ?", (scope.owner_id,)).fetchone()[0] >= (MAX_ROADMAPS if role == "real" else MAX_DEMO_ROADMAPS):
                raise ApiError(409, "ROADMAP_LIMIT", "올릴 수 있는 로드맵 수를 넘었습니다. 쓰지 않는 로드맵을 내린 뒤 다시 올려 주세요.")
            conn.execute("INSERT INTO center_roadmaps VALUES (?, ?, ?, ?, ?)", (*row.values(), json.dumps(record, ensure_ascii=False)))
    return {"problemCount": 0, "problems": [], "preview": shared_roadmaps.full(share_id, record, {**row, "kind": "center"}), **notes, "unread": unread, "saved": save}


def _managed(conn, scope, role):
    """이 운영자가 내릴 수 있는 로드맵. 시연에서는 그 시연에서 올린 것만이다."""
    return [row for row in shared_roadmaps.center(conn, scope) if row["mine"] or role == "real"]


def remove_roadmap(conn, scope, settings, share_id):
    """올린 로드맵을 내린다. 학생이 이미 가져간 계획안은 그 학생의 것이라 그대로 남는다."""
    if not any(row["share_id"] == share_id for row in _managed(conn, scope, _operator(conn, scope, settings))):
        raise not_found("SHARED_ROADMAP")
    conn.execute("DELETE FROM center_roadmaps WHERE share_id = ?", (share_id,))


# --- 학기 과목 목록 ---

def _track_codes():
    return {course_facts.plain(name).removesuffix("트랙"): code for code, name in course_facts.track_names().items()}


def _sections(rows):
    """표를 과목 목록 파일의 분반들로. 한 분반을 트랙마다 한 줄씩 적은 표면 하나로 합친다. (분반들, 분반마다의 첫 줄 번호, 읽지 못한 값)"""
    codes, found, meanings, unknown, problems = _track_codes(), {}, {}, {"이수구분": Counter(), "트랙": Counter()}, []
    for line, row in rows:
        code, section, title, credits = compact(row["courseCode"]), compact(row["section"]), clean(row["title"]), compact(row["credits"])
        try:
            credits = float(credits)
        except ValueError:
            problems.append((line, "학점을 수로 적어 주세요."))
            continue
        first = meanings.setdefault(code, (title, credits, line))
        if first[:2] != (title, credits):
            problems.append((line, f"과목코드 {code}의 이름이나 학점이 {first[2]}번째 줄과 다릅니다."))
        entry = found.setdefault((code, section), {"line": line, "row": {"courseCode": code, "section": section, "title": title, "credits": credits, "allocations": [], "objective": None, "syllabusUrl": None}})["row"]
        entry["objective"] = entry["objective"] or (row["objective"] if row["objective"].strip() else None)
        entry["syllabusUrl"] = entry["syllabusUrl"] or compact(row["syllabusUrl"]) or None
        if not compact(row["category"]):
            continue
        category, track = history_import.CATEGORIES.get(compact(row["category"])), compact(row["track"])
        place = codes.get(course_facts.plain(track).removesuffix("트랙")) or (track if re.fullmatch(r"[A-Z]\d{3}", track) else None)
        if category is None:
            unknown["이수구분"][clean(row["category"])] += 1
        elif track and not place and not trackless(category):
            unknown["트랙"][clean(row["track"])] += 1
        elif (allocation := {"trackCode": None if trackless(category) else place, "category": category}) not in entry["allocations"]:
            entry["allocations"].append(allocation)
    if problems:
        raise Problems(*problems)
    return [entry["row"] for entry in found.values()], [entry["line"] for entry in found.values()], [
        {"column": column, "value": value, "rows": count} for column, values in unknown.items() for value, count in values.most_common()]


_CATALOG_PROBLEMS = {"SECTION_IN_OTHER_CATALOG": "이 분반은 다른 목록에 이미 있습니다", "SYNTHETIC_CODE_CONFLICT": "시연용으로 지어낸 과목의 과목코드입니다",
                     "OLDER_THAN_LOADED": "지금 들어 있는 목록보다 먼저 확인한 목록입니다"}


def _catalog_problem(problem, lines):
    """과목 목록 검사(catalog.py)가 알린 문제를 줄 번호와 한국어로."""
    part = re.fullmatch(r"offerings\.(\d+)\.(\w+).*", problem["at"])
    return (lines[int(part[1]) - 1], f"{SECTIONS[part[2]][0]} 칸을 확인해 주세요.") if part else (None, f"{_CATALOG_PROBLEMS[problem['code']]}: {problem['at']}")


def upload_catalog(conn, scope, settings, data, filename, term, source_url, save, now):
    """한 학기의 과목 목록. 먼저 무엇이 바뀌는지 세고, save면 넣는다. 다른 학기의 목록은 건드리지 않는다."""
    if _operator(conn, scope, settings) != "real" and save:
        raise ApiError(403, "DEMO_PREVIEW_ONLY", "시연에서는 과목 목록을 넣지 않습니다. 모든 학생이 함께 쓰는 자료입니다.")
    moment, unread = now.astimezone(KST), []
    try:
        rows, unread = _rows(read(data, filename), SECTIONS, ("courseCode", "section", "title", "credits"), 10000)
        sections, lines, unknown = _sections(rows)
        loaded = conn.execute("SELECT catalog_id FROM catalogs WHERE term = ? AND source_status != 'synthetic'", (term,)).fetchone()
        try:
            file = catalog.parse({"catalogId": loaded["catalog_id"] if loaded else f"HSU-{term}", "term": term, "version": moment.strftime("%Y-%m-%d %H:%M"), "checkedOn": moment.date(),
                                  "sourceStatus": "verified" if source_url else "needs_review", "sourceUrl": source_url or None, "offerings": sections})
            with db.transaction(conn) if save else db.snapshot(conn):
                found = catalog.load(conn, file, now, save=save)
        except catalog.CatalogError as error:
            raise Problems(*(_catalog_problem(problem, lines) for problem in error.problems)) from None
    except Problems as error:
        return _refused(error, unread, changes=None, unknown=[])
    titles = {row["courseCode"]: row["title"] for row in sections}
    return {"problemCount": 0, "problems": [], "unknown": unknown, "unread": unread, "saved": save, "changes": {
        "term": term, "courses": len(titles), "sections": len(sections), **{key: found[key] for key in ("added", "updated", "unchanged", "unlisted", "missingObjective")},
        "renamed": [f"{titles[code]}({code})" for code in found["changedCourses"]]}}


def _catalogs(conn):
    """올려 둔 과목 목록. 시연용으로 지어낸 목록은 뺀다."""
    return [{"catalogId": row["catalog_id"], "term": row["term"], "checkedOn": row["checked_on"], "verified": row["source_status"] == "verified", "sourceUrl": row["source_url"],
             "courses": row["courses"], "sections": row["sections"]} for row in conn.execute(
        "SELECT c.*, count(DISTINCT o.course_id) AS courses, count(o.section) AS sections FROM catalogs c LEFT JOIN offerings o ON o.catalog_id = c.catalog_id AND o.listed = 1 "
        "WHERE c.source_status != 'synthetic' GROUP BY c.catalog_id ORDER BY c.term DESC")]


def catalog_csv(conn, scope, settings, catalog_id):
    """지금 들어 있는 목록을 올릴 때와 같은 표로. 내려받아 고친 뒤 다시 올릴 수 있다."""
    if _operator(conn, scope, settings) != "real":
        raise ApiError(403, "OPERATOR_ONLY", "운영자로 정한 계정만 받을 수 있습니다.")
    if all(row["catalogId"] != catalog_id for row in _catalogs(conn)):
        raise not_found("CATALOG")
    names, rows = course_facts.track_names(), []
    for (text,) in conn.execute("SELECT record_json FROM offerings WHERE catalog_id = ? AND listed = 1 ORDER BY course_id, section", (catalog_id,)):
        record = json.loads(text)
        for n, place in enumerate(record["allocations"] or [{"trackCode": None, "category": None}]):
            rows.append([*(record[key] for key in ("courseCode", "section", "title", "credits")), CATEGORY_NAMES.get(place["category"]), names.get(place["trackCode"], place["trackCode"]),
                         *(record[key] if n == 0 else None for key in ("objective", "syllabusUrl"))])
    return operations.table_csv([names[0] for names in SECTIONS.values()], rows)


# --- 양식과 자료 상태 ---

def template(name):
    """그대로 올려 볼 수 있는 양식. 과목은 학교 교육과정표의 것이고 나머지는 지어낸 예시다."""
    terms = shared_roadmaps.school(("V021",))["terms"]
    if name == "catalog":
        rows = [[course["courseId"], section, course["title"], course["credits"], CATEGORY_NAMES[course["category"]], course_facts.track_names()["V021"],
                 "이 과목에서 배울 것을 적습니다." if section == "A" else None, None] for term in terms[:3] for course in term["courses"][:1] for section in ("A", "B")]
        return operations.table_csv([names[0] for names in SECTIONS.values()], rows)
    rows = [[*term["level"].split("-"), CATEGORY_NAMES[course["category"]], course["title"], course["courseId"], course["credits"], None] for term in terms for course in term["courses"][:2]]
    rows += [["2", "2", "비교과", "전공 스터디 모임", None, None, 20], ["3", "2", "교외 활동", "정보처리기사 준비", None, None, None], ["4", "1", "학사제도", "IPP 현장실습", None, None, None],
             ["1", None, "졸업 후", "모바일 앱 개발자로 일하며 대학원 과정 알아보기", None, None, None]]
    return operations.table_csv([names[0] for names in ROADMAP.values()], sorted(rows, key=lambda row: (row[1] is None, row[0], row[1] or "")))


def _sources():
    """앱과 함께 배포하는 학사 자료. 바꾸는 방법은 data/academic/README.md에 있다."""
    facts, load, systems, rated = load_facts(), *(json.loads((ROOT / "data/academic" / name).read_text(encoding="utf-8")) for name in (
        "course-load-2026.json", "school-systems-2026.json", "course-facts-2026-2.json"))
    return [{"name": name, "about": about, "checkedOn": checked, "url": url} for name, about, checked, url in (
        ("트랙 교육과정", f"트랙과 학과 {len(facts['tracks'])}개의 과목, 진로, 역량", facts["checkedOn"], facts["sources"]["system"]["url"]),
        ("학기당 신청 학점", "입학 연도마다의 상한과 더 신청할 수 있는 학점", load["checkedOn"], load["sourceUrl"]),
        ("학사제도", f"제도 {len(systems['systems'])}개의 대상, 학점, 신청 방법", systems["checkedOn"], None),
        ("강의 평가 비율", f"{rated['term'][:4]}학년도 {rated['term'][-1]}학기 강의계획서의 과목 {len(rated['evaluation'])}개", rated["checkedOn"], None))]


def _rules():
    """졸업 기준. 확인이 더 필요한 기준이 앞에 온다."""
    rules = [rule for key in ("regular-dual", "cse-capstone", "ai-applied", "cse-industry", "security-certification", "hotel-capstone") for rule in load_rules(key)["rules"]]
    return sorted(({"label": rule["label"], "minimum": rule.get("minimum"), "metric": rule["metric"], "verified": rule["sourceStatus"] == "verified", "sourceUrl": rule["sourceUrl"],
                    "cohorts": ((rule.get("scope") or {}).get("ranges") or {}).get("cohortYear")} for rule in rules), key=lambda rule: rule["verified"])


def overview(conn, scope, settings, now):
    role, budget = _operator(conn, scope, settings), settings.policy["budget"]
    used = conn.execute("SELECT count(*) FROM ai_ledger WHERE status != 'released' AND kst_date = ?", (now.astimezone(KST).date().isoformat(),)).fetchone()[0]
    first, last = operations.cohorts()
    return {"sample": role == "sample", "roadmaps": [shared_roadmaps.card(row["share_id"], row["record"], row) for row in _managed(conn, scope, role)],
            "catalogs": _catalogs(conn), "nextTerm": FIRST_PLAN_TERM, "cohorts": [first, last], "rules": _rules(), "sources": _sources(),
            "ai": {"today": used, "limit": budget["requestsPerDayGlobal"], "perAccount": budget["requestsPerDayOwner"]},
            "freeMb": shutil.disk_usage(settings.data_dir).free // 2**20, "reservedMb": documents.RESERVED // 2**20}
