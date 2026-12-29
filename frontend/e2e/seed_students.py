"""E2E 임시 DB에만 넣는 합성 학생(W2-GH-04). run.mjs가 server.seed 다음에 실행한다. 공용 시드 파일은 바꾸지 않는다.

- SYN-STU-E2E-EX: 학번·대학·트랙을 확인하지 못한 학생. 서버가 이미 받는 값(null, 빈 목록)만 쓴다.
- SYN-STU-E2E-15: 선한의 합성 졸업 예제(fixtures/week-02/sunhan-graduation.json)와 같은 학적·원장. 기준 15학점 중 확정 9라는
  팀장 기준값이 화면에도 나오는지 본다. 서버에 학교 원장 표(week2-v1)와 그 예제가 있을 때만 넣는다.
- SYN-STU-E2E-CODE·AIOK·AIWAIT: 선한의 인수 검사(tools/planning/check_graduation_handoff.py)와 같은 학적이다. 차례로 제2트랙 코드를
  모르는 학생, AI응용학과 25학번·2027-02 졸업 예정으로 6학기 면제가 승인된 학생, 같은 조건에서 승인을 기다리는 학생. 서버는 가상 표시가
  없는 학생에게만 공식 규칙을 적용하므로 isSynthetic을 false로 둔다. 지어낸 학적이며 실제 학생 기록이 아니다.
"""
import json

from server import db
from server.config import ROOT, Settings
from server.seed import make_upsert

UNKNOWN = {"studentId": "SYN-STU-E2E-EX", "cohortYear": None, "term": "2026-2", "collegeId": None, "trackIds": [],
           "goal": None, "isSynthetic": True}
EXAMPLE = ROOT / "fixtures/week-02/sunhan-graduation.json"
OFFICIAL = {**UNKNOWN, "isSynthetic": True, "catalogMode": "school_reference", "admissionType": "freshman", "exceptionStatus": "standard",
            "programPath": "regular_dual", "primaryTrackCode": "V021"}
UNKNOWN_CODE = {**OFFICIAL, "studentId": "SYN-STU-E2E-CODE", "cohortYear": 2024, "secondaryTrackCode": "UNKNOWN"}
AI_APPLIED = {**OFFICIAL, "cohortYear": 2025, "graduationMonth": 202702, "secondaryTrackCode": "Y030"}


def graduation_example():
    example = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    student = {**UNKNOWN, "studentId": "SYN-STU-E2E-15", "admissionType": "freshman", **example["profile"]}
    courses = [{"trackSlot": None, "term": "2026-2" if row["status"] == "registered" else "2026-1",
                **{key: value for key, value in row.items() if key != "recognitionStatus"}} for row in example["courses"]]
    return student, {"courses": courses, "evidence": example["evidence"], "complete": example["ledger_complete"]}


def waiver(status):
    return {"courses": [], "complete": ["evidence"], "evidence": [
        {"recordId": "SYN-WAIVER", "evidenceCode": "Y030-2025S1-SIX-SEMESTERS-APPROVED", "status": status}]}


if __name__ == "__main__":
    with db.opened(Settings().db_path) as conn, db.transaction(conn):
        upsert = make_upsert(conn)
        upsert("students", "studentId", UNKNOWN)
        if EXAMPLE.exists() and conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'academic_ledgers'").fetchone():
            upsert("students", "studentId", UNKNOWN_CODE)
            for student, ledger in (graduation_example(),
                                    ({**AI_APPLIED, "studentId": "SYN-STU-E2E-AIOK"}, waiver("approved")),
                                    ({**AI_APPLIED, "studentId": "SYN-STU-E2E-AIWAIT"}, waiver("pending"))):
                upsert("students", "studentId", student)
                conn.execute("INSERT INTO academic_ledgers VALUES (?, ?)", (student["studentId"], json.dumps(ledger)))
