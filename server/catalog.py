"""학기별 과목 목록 적재와 조회(W2-JG-01). 파일 하나가 한 학기의 목록 하나다.

    python -m server.catalog <목록.json>      형식: docs/contracts/week2-v1/README.md

한 행이라도 잘못되면 아무것도 적재하지 않고 문제를 모두 알린다. 같은 파일을 다시 적재하면 바뀌는 것이 없다.
"""
from collections import Counter
from datetime import date
from functools import lru_cache
import json
from pathlib import Path
import sys
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, ValidationError, model_validator

from domain.planning import validate_dataset

from . import course_facts, db
from .config import ROOT, Settings
from .schemas import Category, CourseCode, Credits, HttpsUrl, Id, Request, Term, Title


class Allocation(Request):
    """이수구분은 트랙마다 다를 수 있다. 교양처럼 트랙과 무관하면 trackCode가 null이다."""
    trackCode: Id | None = None
    category: Category


class SectionRow(Request):
    courseCode: CourseCode
    section: Annotated[str, Field(pattern=r"^\S{1,20}$")]
    title: Title
    credits: Credits
    allocations: Annotated[list[Allocation], Field(max_length=100)] = []
    objective: Annotated[str, AfterValidator(lambda text: text.replace("\r\n", "\n")), Field(max_length=5000)] | None = None
    syllabusUrl: HttpsUrl | None = None


class CatalogFile(Request):
    catalogId: Id
    term: Term
    version: Id
    sourceStatus: Literal["synthetic", "verified", "needs_review"]
    sourceUrl: HttpsUrl | None = None
    checkedOn: date
    offerings: Annotated[list[SectionRow], Field(min_length=1)]

    @model_validator(mode="after")
    def verified_needs_source(self):
        if self.sourceStatus == "verified" and self.sourceUrl is None:
            raise ValueError("verified catalog needs sourceUrl")
        return self


class CatalogError(ValueError):
    """problems: [{code, at}]. 파일 내용은 담지 않고 과목코드와 행 번호(1부터)만 알린다."""

    def __init__(self, problems):
        self.problems = problems
        super().__init__(json.dumps(problems, ensure_ascii=False))


def parse(data):
    try:
        file = CatalogFile.model_validate(data)
    except ValidationError as error:
        raise CatalogError([{"code": e["type"], "at": ".".join(
            str(p + 1) if isinstance(p, int) else p for p in e["loc"]) or "file"} for e in error.errors()]) from None
    sections = Counter((r.courseCode, r.section) for r in file.offerings)
    problems = [{"code": "DUPLICATE_SECTION", "at": f"{code}-{section}"} for (code, section), n in sections.items() if n > 1]
    meanings = {}
    for row in file.offerings:
        meanings.setdefault(row.courseCode, set()).add((row.title, row.credits))
    problems += [{"code": "COURSE_CODE_CONFLICT", "at": code} for code, seen in meanings.items() if len(seen) > 1]
    if problems:
        raise CatalogError(problems)
    return file


def load(conn, file, now, allow_older=False, save=True):
    """호출자가 연 transaction 안에서 적재한다. 다른 학기의 목록은 건드리지 않는다.

    allow_older는 코드와 함께 배포되는 합성 목록용이다. 서버를 예전 버전으로 되돌려도 seed가 막히지 않게 한다.
    save가 False면 아무것도 쓰지 않고, 넣으면 무엇이 바뀌는지만 센다.
    """
    write = conn.execute if save else lambda *_: None
    previous = conn.execute("SELECT term, checked_on FROM catalogs WHERE catalog_id = ?", (file.catalogId,)).fetchone()
    if previous and previous["term"] != file.term:
        raise CatalogError([{"code": "CATALOG_TERM_CHANGED", "at": file.catalogId}])
    if previous and previous["checked_on"] > file.checkedOn.isoformat() and not allow_older:
        raise CatalogError([{"code": "OLDER_THAN_LOADED", "at": file.catalogId}])

    stored = {(r["course_id"], r["section"]): r for r in conn.execute(
        "SELECT course_id, section, catalog_id, listed, record_json FROM offerings WHERE term = ?", (file.term,))}
    courses = {r["course_id"]: json.loads(r["record_json"]) for r in conn.execute("SELECT * FROM courses")}
    latest = dict(conn.execute("SELECT course_id, max(term) FROM offerings GROUP BY course_id").fetchall())
    incoming = {row.courseCode: row for row in file.offerings}

    synthetic = file.sourceStatus == "synthetic"
    problems = [{"code": "SECTION_IN_OTHER_CATALOG", "at": f"{r.courseCode}-{r.section}"} for r in file.offerings
                if (old := stored.get((r.courseCode, r.section))) and old["catalog_id"] != file.catalogId]
    problems += [{"code": "SYNTHETIC_CODE_CONFLICT", "at": code} for code in incoming
                 if code in courses and (courses[code]["sourceStatus"] == "synthetic") != synthetic]
    if problems:
        raise CatalogError(problems)

    write("INSERT INTO catalogs VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (catalog_id) DO UPDATE SET "
          "version = excluded.version, source_status = excluded.source_status, source_url = excluded.source_url, "
          "checked_on = excluded.checked_on, loaded_at = excluded.loaded_at",
          (file.catalogId, file.term, file.version, file.sourceStatus, file.sourceUrl, file.checkedOn.isoformat(), db.iso(now)))
    changed_courses = []
    for code, row in incoming.items():
        old = courses.get(code)
        if old and latest.get(code, "") > file.term:
            continue  # 과목 이름·학점은 가장 최근 학기의 목록을 따른다.
        new = {**(old or {}), "courseId": code, "title": row.title, "credits": row.credits, "sourceStatus": file.sourceStatus}
        if old and (old["title"], old["credits"]) != (row.title, row.credits):
            changed_courses.append(code)
        write("INSERT INTO courses VALUES (?, ?) ON CONFLICT (course_id) DO UPDATE SET record_json = excluded.record_json",
              (code, json.dumps(new, ensure_ascii=False)))
    counts = Counter()
    for row in file.offerings:
        record = json.dumps(row.model_dump(), ensure_ascii=False)
        old = stored.pop((row.courseCode, row.section), None)
        # 엑셀을 거치면 칸 안의 줄바꿈 글자가 바뀐다. 그것만 다르면 바뀐 것으로 세지 않는다.
        counts["added" if old is None else "unchanged" if old["listed"] and old["record_json"].replace("\\r\\n", "\\n") == record else "updated"] += 1
        write("INSERT INTO offerings VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT (term, course_id, section) DO UPDATE SET "
              "listed = 1, record_json = excluded.record_json",
              (file.term, row.courseCode, row.section, file.catalogId, record))
    dropped = [key for key, old in stored.items() if old["catalog_id"] == file.catalogId and old["listed"]]
    for key in dropped:
        write("UPDATE offerings SET listed = 0 WHERE term = ? AND course_id = ? AND section = ?", (file.term, *key))
    return {"catalogId": file.catalogId, "term": file.term, "version": file.version,
            **{k: counts[k] for k in ("added", "updated", "unchanged")}, "unlisted": len(dropped),
            "missingObjective": sum(not row.objective for row in file.offerings), "changedCourses": changed_courses}


def _rows(conn, where, *args):
    return conn.execute("SELECT o.*, c.source_status, c.source_url, c.checked_on FROM offerings o "
                        f"JOIN catalogs c USING (catalog_id) {where} ORDER BY o.term, o.course_id, o.section", args)


def _status(row):
    """그 학기 목록에 지금 실려 있을 때만 confirmed다. 합성인지 공식인지는 sourceStatus로 따로 알린다."""
    return "confirmed" if row["listed"] and row["source_status"] != "needs_review" else "needs_review"


def sections(conn, term, course_id=None):
    where, args = ("WHERE o.term = ? AND o.course_id = ?", (term, course_id)) if course_id else ("WHERE o.term = ?", (term,))
    result = []
    for row in _rows(conn, where, *args):
        record = json.loads(row["record_json"])
        result.append({**record, "courseId": record.pop("courseCode"), "term": row["term"], "status": _status(row),
                       "sourceStatus": row["source_status"], "sourceUrl": row["source_url"], "checkedOn": row["checked_on"]})
    return result


def slots(student):
    return {code: slot for slot, key in ((1, "primaryTrackCode"), (2, "secondaryTrackCode")) if (code := student.get(key))}


def _place(found, mine):
    """트랙별 이수구분 {(트랙, 구분)}에서 이 학생에게 하나로 정해지는 값."""
    relevant = {(category, mine.get(track)) for track, category in found if track is None or track in mine}
    categories, my_slots = {c for c, _ in relevant}, sorted({slot for _, slot in relevant if slot})
    return {"category": categories.pop() if len(categories) == 1 else None,
            "trackSlot": my_slots[0] if len(my_slots) == 1 and len(relevant) == 1 else None, "trackSlots": my_slots,
            "tracks": {track: category for track, category in sorted(found, key=lambda a: (a[0] or "", a[1])) if track}}


_shared = {}


def shared(conn):
    """모든 학생이 함께 쓰는 과목, 규칙, 일정. 요청마다 다시 읽으면 학생이 많을 때 서버가 버티지 못해, 목록을 새로 넣을 때까지 한 번 읽고 검사한 것을 쓴다.

    여러 요청이 같은 값을 쓰므로 받는 쪽은 고치지 않는다. listed는 {과목: (이름, 학기별 개설, 가장 최근 학기의 (트랙, 이수구분))}이다.
    """
    file = conn.execute("PRAGMA database_list").fetchone()["file"]
    loaded = [tuple(row) for row in conn.execute("SELECT * FROM catalogs ORDER BY catalog_id")]
    found = _shared.get(file)
    if found is None or found["loaded"] != loaded:
        def rows(table):
            return [json.loads(row["record_json"]) for row in conn.execute(f"SELECT record_json FROM {table} ORDER BY rowid")]
        data = validate_dataset({"students": [], "roadmaps": [], "rules": rows("rules"), "calendar": rows("calendar"),
                                 "courses": rows("courses WHERE course_id NOT IN (SELECT course_id FROM custom_courses)")})
        found = {"loaded": loaded, "data": data, "listed": _listed(conn), "described": {}}
        _shared.clear()  # 서버 하나는 DB 하나만 쓴다.
        _shared[file] = found
    return found


def describe(conn, student):
    """과목별 개설 학기와, 이 학생에게 하나로 정해지는 이수구분·트랙. 여러 가지로 읽히면 null로 둔다.

    제1·제2트랙에서 이수구분이 같으면(둘 다 전공선택) 구분은 정해진 것이고, 어느 트랙 학점인지만 정해지지 않은 것이다.
    tracks에는 다른 트랙까지 트랙별 이수구분을 그대로 담아, 화면이 '전공선택'을 골랐을 때 빠지는 과목이 없게 한다.
    시간표에 없는 과목은 공식 교육과정의 이수구분을 쓰고 offerings를 비워 둔다. curriculumTerms는 교육과정에 적힌 학년과 학기다.
    트랙이 같은 학생끼리는 값이 같아 한 번 만든 것을 함께 쓴다. 트랙이 없는 신입생은 모두 같은 값을 쓴다.
    """
    kept, mine = shared(conn), slots(student)
    described = kept["described"].get(tuple(mine.items()))
    if described is None:
        described = {}
        for course_id, (title, offerings, found) in kept["listed"].items():
            described[course_id] = {**_place(found, mine), "offerings": offerings, "curriculumTerms": course_facts.curriculum_terms(course_id, title, mine)}
        for code, row in course_facts.curriculum().items():
            if code not in described:
                described[code] = {**_place(set(row["tracks"].items()), mine), "offerings": [],
                                   "curriculumTerms": course_facts.curriculum_terms(code, row["title"], mine)}
        if len(kept["described"]) >= 32:  # 하나가 1MB쯤이라 모든 조합을 남기지는 않는다.
            kept["described"].clear()
        kept["described"][tuple(mine.items())] = described
    return described


def _listed(conn):
    result = {}
    for row in _rows(conn, ""):  # 학기 오름차순이라 마지막에 남는 구분이 가장 최근 학기의 것이다.
        entry, record = result.setdefault(row["course_id"], {"offerings": {}, "allocations": {}}), json.loads(row["record_json"])
        entry["title"] = record["title"]
        offering = entry["offerings"].get(row["term"])
        if offering is None or offering["status"] != "confirmed":
            entry["offerings"][row["term"]] = {"term": row["term"], "status": _status(row), "sourceStatus": row["source_status"],
                                               "sourceUrl": row["source_url"], "checkedOn": row["checked_on"]}
        if row["listed"]:
            allocations = record["allocations"]
            if not allocations and row["source_status"] != "synthetic":
                known = course_facts.category(row["course_id"], row["term"])
                allocations = [{"trackCode": None, "category": known}] if known else []
            entry["allocations"].setdefault(row["term"], set()).update((a["trackCode"], a["category"]) for a in allocations)
    return {course_id: (entry["title"], list(entry["offerings"].values()), entry["allocations"][max(entry["allocations"])] if entry["allocations"] else set())
            for course_id, entry in result.items()}


UNDESCRIBED = {"category": None, "trackSlot": None, "trackSlots": [], "tracks": {}, "offerings": [], "curriculumTerms": []}


def track_refs(student, courses):
    """이 학생에게 보이는 과목에 나온 트랙의 이름. 내 트랙을 먼저 둔다."""
    mine, names = slots(student), course_facts.track_names()
    codes = {code for course in courses for code in course["tracks"]} | set(mine)
    return sorted(({"code": code, "name": names.get(code, code), "slot": mine.get(code)} for code in codes),
                  key=lambda t: (t["slot"] or 9, t["name"]))


@lru_cache(maxsize=1)
def school_systems():
    """학교의 학사제도. 누리집의 안내를 옮긴 사실이며 학생이 신청할 수 있는지는 판정하지 않는다."""
    return json.loads((ROOT / "data/academic/school-systems-2026.json").read_text(encoding="utf-8"))


def objectives(conn):
    """과목별 수업목표. 분반이 여럿이면 가장 최근 학기의 첫 분반 것이다."""
    result, terms = {}, {}
    for row in conn.execute("SELECT course_id, term, json_extract(record_json, '$.objective') AS objective FROM offerings "
                            "WHERE listed = 1 ORDER BY term DESC, section"):
        if row["objective"] and terms.setdefault(row["course_id"], row["term"]) == row["term"]:
            result.setdefault(row["course_id"], row["objective"])
    return result


def versions(conn):
    return {r["catalog_id"]: r["version"] for r in conn.execute("SELECT catalog_id, version FROM catalogs ORDER BY catalog_id")}


def main(path):
    file = parse(json.loads(Path(path).read_text(encoding="utf-8")))
    target = Settings().db_path
    db.migrate(target)
    with db.opened(target) as conn, db.transaction(conn):
        return load(conn, file, db.utcnow())


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    try:
        print(json.dumps(main(sys.argv[1]), ensure_ascii=False, indent=2))
    except CatalogError as error:
        sys.exit("적재하지 않았습니다.\n" + "\n".join(f"- {p['code']}: {p['at']}" for p in error.problems))
