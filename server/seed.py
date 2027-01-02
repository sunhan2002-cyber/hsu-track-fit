"""합성 데모 자료 적재: python -m server.seed (여러 번 실행해도 결과가 같다)."""
from functools import lru_cache
import json

from domain.planning import apply_seed, build_seed

from . import catalog, course_facts, db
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


def seed_week2(conn):
    """1주차 가상 학생에 졸업 점검용 학적을 더하고, 예외 학생·합성 원장·합성 과목 목록을 넣는다."""
    demo, listed = (json.loads((ROOT / "data/academic" / name).read_text(encoding="utf-8"))
                    for name in ("demo-week2.json", "demo-catalog-2026-2.json"))
    for extra in demo["students"]:
        row = conn.execute("SELECT record_json FROM students WHERE student_id = ?", (extra["studentId"],)).fetchone()
        make_upsert(conn)("students", "studentId", {**(json.loads(row["record_json"]) if row else {}), **extra})
    for student_id, record in demo["ledgers"].items():
        conn.execute("INSERT INTO academic_ledgers VALUES (?, ?) ON CONFLICT (student_id) DO UPDATE SET "
                     "record_json = excluded.record_json", (student_id, json.dumps(record, ensure_ascii=False)))
    return catalog.load(conn, catalog.parse(listed), db.utcnow(), allow_older=True)


def seed_curriculum(conn):
    """시간표는 한 학기뿐이라, 공식 교육과정에만 있는 과목(주로 1학기 과목)도 계획할 수 있게 넣는다.

    시간표에 있는 과목은 시간표의 이름과 학점을 그대로 둔다. 나중에 시간표를 적재하면 그 값이 이 값을 대신한다.
    """
    listed = {row["course_id"] for row in conn.execute("SELECT DISTINCT course_id FROM offerings")}
    rows = [{"courseId": code, "title": row["title"], "credits": row["credits"], "sourceStatus": "verified"}
            for code, row in course_facts.curriculum().items() if code not in listed]
    conn.executemany("INSERT INTO courses VALUES (?, ?) ON CONFLICT (course_id) DO UPDATE SET record_json = excluded.record_json",
                     [(row["courseId"], json.dumps(row, ensure_ascii=False)) for row in rows])
    return len(rows)


@lru_cache(maxsize=1)
def demo_file():
    return json.loads((ROOT / "data/academic/demo-students.json").read_text(encoding="utf-8"))


def seed_demo_students(conn):
    """시연 첫 화면에서 고르는 학생. 학적만 넣고, 기록은 학생을 고를 때 채운다(demo_records.fill)."""
    file, upsert = demo_file(), make_upsert(conn)
    for row in file["students"]:
        upsert("students", "studentId", {
            "term": file["term"], "goal": None, "isSynthetic": True, "catalogMode": "school_reference", "enrollmentStatus": "enrolled",
            "admissionType": "freshman", "exceptionStatus": "standard", **row["profile"], "demo": {"title": row["title"], "story": row["story"]}})
    return len(file["students"])


def seed(path):
    db.migrate(path)
    with db.opened(path) as conn, db.transaction(conn):
        return {**apply_seed(load_bundle(), make_upsert(conn)), "week2": seed_week2(conn), "curriculum": seed_curriculum(conn),
                "demoStudents": seed_demo_students(conn)}


if __name__ == "__main__":
    target = Settings().db_path
    print(target, seed(target))
