"""합성 데모 자료 적재: python -m server.seed (여러 번 실행해도 결과가 같다)."""
import json

from domain.planning import apply_seed, build_seed

from . import db
from .config import ROOT, Settings


def load_bundle():
    fixture = json.loads((ROOT / "fixtures/week-01/seed.json").read_text(encoding="utf-8"))
    academic = json.loads((ROOT / "data/academic/demo-v1.json").read_text(encoding="utf-8"))
    return build_seed(fixture, academic)


def write_items(conn, roadmap_id, items):
    conn.execute("DELETE FROM roadmap_items WHERE roadmap_id = ?", (roadmap_id,))
    conn.executemany(
        "INSERT INTO roadmap_items VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [(i["itemId"], roadmap_id, n, i["courseId"], i["term"], i["kind"], i["status"],
          i.get("recognitionStatus", "needs_review")) for n, i in enumerate(items)])


def make_upsert(conn):
    def upsert(table, id_field, row):
        record = json.dumps(row, ensure_ascii=False)
        if table == "students":
            conn.execute("INSERT INTO students VALUES (?, ?, ?) ON CONFLICT (student_id) DO UPDATE SET "
                         "is_synthetic = excluded.is_synthetic, record_json = excluded.record_json",
                         (row[id_field], int(row.get("isSynthetic") is True), record))
        elif table == "courses":
            conn.execute("INSERT INTO courses VALUES (?, ?) ON CONFLICT (course_id) DO UPDATE SET "
                         "record_json = excluded.record_json", (row[id_field], record))
        elif table == "rules":
            conn.execute("INSERT INTO rules VALUES (?, ?, ?) ON CONFLICT (rule_id) DO UPDATE SET "
                         "course_id = excluded.course_id, record_json = excluded.record_json",
                         (row[id_field], row["parameters"].get("courseId"), record))
        elif table == "calendar":
            conn.execute("INSERT INTO calendar VALUES (?, ?, ?) ON CONFLICT (action_id) DO UPDATE SET "
                         "course_id = excluded.course_id, record_json = excluded.record_json",
                         (row[id_field], row.get("courseId"), record))
        elif table == "roadmaps":
            conn.execute("INSERT INTO roadmaps VALUES (?, NULL, ?, ?, NULL, ?) ON CONFLICT (roadmap_id) DO UPDATE SET "
                         "student_id = excluded.student_id, version = excluded.version, updated_at = excluded.updated_at",
                         (row[id_field], row["studentId"], row["version"], db.iso(db.utcnow())))
            write_items(conn, row[id_field], row["items"])
        else:
            raise ValueError(f"unknown seed table: {table}")
    return upsert


def seed(path):
    db.migrate(path)
    with db.opened(path) as conn, db.transaction(conn):
        return apply_seed(load_bundle(), make_upsert(conn))


if __name__ == "__main__":
    target = Settings().db_path
    print(target, seed(target))
