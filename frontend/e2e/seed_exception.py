"""E2E 임시 DB에만 넣는 합성 예외 학생(W2-GH-04). run.mjs가 server.seed 다음에 실행한다. 공용 시드 파일은 바꾸지 않는다.

학번·대학·트랙을 확인하지 못한 학생이다. 서버가 이미 받는 값(null, 빈 목록)만 쓴다.
편입·대체인정은 지금 서버 학생 자료에 칸이 없어 여기서 만들지 않는다.
"""
from server import db
from server.config import Settings
from server.seed import make_upsert

STUDENT = {"studentId": "SYN-STU-E2E-EX", "cohortYear": None, "term": "2026-2", "collegeId": None, "trackIds": [],
           "goal": None, "isSynthetic": True}

if __name__ == "__main__":
    with db.opened(Settings().db_path) as conn, db.transaction(conn):
        make_upsert(conn)("students", "studentId", STUDENT)
