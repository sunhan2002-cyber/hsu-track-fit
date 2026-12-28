"""E2E 임시 DB에만 넣는 합성 학생(W2-GH-04). run.mjs가 server.seed 다음에 실행한다. 공용 시드 파일은 바꾸지 않는다.

- SYN-STU-E2E-EX: 학번·대학·트랙을 확인하지 못한 학생. 서버가 이미 받는 값(null, 빈 목록)만 쓴다.
- SYN-STU-E2E-15: 선한의 합성 졸업 예제(fixtures/week-02/sunhan-graduation.json)와 같은 학적·원장. 기준 15학점 중 확정 9라는
  팀장 기준값이 화면에도 나오는지 본다. 서버에 학교 원장 표(week2-v1)와 그 예제가 있을 때만 넣는다.
"""
import json

from server import db
from server.config import ROOT, Settings
from server.seed import make_upsert

UNKNOWN = {"studentId": "SYN-STU-E2E-EX", "cohortYear": None, "term": "2026-2", "collegeId": None, "trackIds": [],
           "goal": None, "isSynthetic": True}
EXAMPLE = ROOT / "fixtures/week-02/sunhan-graduation.json"


def graduation_example():
    example = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    student = {**UNKNOWN, "studentId": "SYN-STU-E2E-15", "admissionType": "freshman", **example["profile"]}
    courses = [{"trackSlot": None, "term": "2026-2" if row["status"] == "registered" else "2026-1",
                **{key: value for key, value in row.items() if key != "recognitionStatus"}} for row in example["courses"]]
    return student, {"courses": courses, "evidence": example["evidence"], "complete": example["ledger_complete"]}


if __name__ == "__main__":
    with db.opened(Settings().db_path) as conn, db.transaction(conn):
        upsert = make_upsert(conn)
        upsert("students", "studentId", UNKNOWN)
        if EXAMPLE.exists() and conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'academic_ledgers'").fetchone():
            student, ledger = graduation_example()
            upsert("students", "studentId", student)
            conn.execute("INSERT INTO academic_ledgers VALUES (?, ?)", (student["studentId"], json.dumps(ledger)))
