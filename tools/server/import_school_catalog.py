"""Private catalog deployment. No raw data or database records are printed.
Run inside the service: python tools/server/import_school_catalog.py /data/imports/catalog.json --reference-demo
"""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3

from server import catalog, db, seed
from server.config import Settings

REFERENCE = {"studentId": "SYN-HSU-CSE", "cohortYear": 2026, "term": "2026-2", "collegeId": None,
             "trackIds": ["V021", "V022"], "goal": "데이터 분석 및 서비스 기획 탐색", "year": 1,
             "isSynthetic": True, "majorFoundationSelected": True, "programPath": "regular_dual",
             "admissionType": "freshman", "exceptionStatus": "standard", "graduationMonth": 203002,
             "primaryTrackCode": "V021", "secondaryTrackCode": "V022", "catalogMode": "school_reference"}


def import_file(path, *, target, reference_demo=False):
    raw = path.read_bytes()
    file = catalog.parse(json.loads(raw))
    if file.catalogId != "HSU-2026-2" or file.term != "2026-2" or len(file.offerings) != 1489:
        raise ValueError("Unexpected school catalog identity or section count")
    if file.sourceStatus != "needs_review":
        raise ValueError("Keep unresolved applicability as needs_review")
    expected = {(r.courseCode, r.section): r for r in file.offerings}
    if len({r.courseCode for r in file.offerings}) != 778:
        raise ValueError("Unexpected course count")
    db.migrate(target)
    backup = target.parent / "backups" / ("before-school-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ") + ".sqlite3")
    backup.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(target)) as source, closing(sqlite3.connect(backup)) as destination:
        source.backup(destination)
    with db.opened(target) as conn, db.transaction(conn):
        preserved = ("histories", "academic_ledgers", "roadmaps", "roadmap_items", "roadmap_activities", "attempts")
        before = {t: [tuple(row) for row in conn.execute(f"SELECT * FROM {t} ORDER BY rowid")] for t in preserved}
        first = catalog.load(conn, file, db.utcnow())
        second = catalog.load(conn, file, db.utcnow())
        if any(second[k] for k in ("added", "updated", "unlisted")):
            raise ValueError("Import is not idempotent")
        stored = conn.execute("SELECT course_id, section, record_json FROM offerings WHERE catalog_id=? AND listed=1", (file.catalogId,)).fetchall()
        if len(stored) != len(expected):
            raise ValueError("Section mismatch")
        for row in stored:
            value = json.loads(row["record_json"])
            if value != expected[row["course_id"], row["section"]].model_dump():
                raise ValueError("Course, syllabus, objective or allocation mismatch")
        if reference_demo:
            seed.make_upsert(conn)("students", "studentId", REFERENCE)
        if any(before[t] != [tuple(row) for row in conn.execute(f"SELECT * FROM {t} ORDER BY rowid")] for t in preserved):
            raise ValueError("Student history or plan unexpectedly changed")
        # Never write histories, recognized ledgers, user plans or scores.
        report = {"catalogId": file.catalogId, "version": file.version, "sha256": hashlib.sha256(raw).hexdigest(),
                  "sections": len(stored), "courses": 778, "missingObjectives": first["missingObjective"],
                  "firstImport": {k:first[k] for k in ("added","updated","unchanged","unlisted")},
                  "repeatImport": {k:second[k] for k in ("added","updated","unchanged","unlisted")},
                  "studentRecordsUnchanged": True, "sourceStatus": file.sourceStatus, "syllabusObjectiveAllocationMismatches": 0,
                  "referenceStudent": REFERENCE["studentId"] if reference_demo else None,
                  "backupFile": backup.name}
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("--reference-demo", action="store_true")
    args = parser.parse_args()
    print(json.dumps(import_file(args.path, target=Settings().db_path, reference_demo=args.reference_demo), ensure_ascii=False))
