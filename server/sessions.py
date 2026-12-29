"""가상 세션. 쿠키 토큰 하나가 소유자(ownerId) 하나이고, 학적 프로필(studentId)은 그 안에서 고른다."""
from dataclasses import dataclass, replace
from datetime import timedelta
import hashlib
import json
import secrets

from . import db
from .errors import ApiError
from .seed import write_items

COOKIE = "trackfit_session"
LIFETIME = timedelta(days=30)


@dataclass(frozen=True)
class Scope:
    owner_id: str
    student_id: str
    scope_id: str  # 응답에 나가는 무작위 표식. owner_id·토큰에서 계산하지 않는다.


def _hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def expect_student(scope, student_id):
    """화면이 확인한 학생을 함께 보냈으면 지금 학생과 같은지 본다. 다른 탭에서 바꾼 학생에게 저장하지 않으려는 것이다."""
    if student_id not in (None, scope.student_id):
        raise ApiError(409, "STUDENT_CHANGED", "확인하는 사이 학생이 바뀌어 저장하지 않았습니다.")


def student(conn, student_id):
    row = conn.execute("SELECT record_json FROM students WHERE student_id = ?", (student_id,)).fetchone()
    if row is None:
        raise ApiError(400, "UNKNOWN_STUDENT", "선택할 수 없는 가상 학생입니다.")
    return json.loads(row["record_json"])


def _open_profile(conn, scope, now):
    """이 소유자가 프로필을 처음 고르면 seed 로드맵을 새 ID로 복사한다. 원본과 남의 복사본은 건드리지 않는다."""
    added = conn.execute("INSERT INTO owner_profiles VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                         (scope.owner_id, scope.student_id, db.iso(now))).rowcount
    if not added:
        return
    for template in conn.execute("SELECT * FROM roadmaps WHERE owner_id IS NULL AND student_id = ?",
                                 (scope.student_id,)).fetchall():
        roadmap_id = db.new_id()
        conn.execute("INSERT INTO roadmaps VALUES (?, ?, ?, 1, ?, ?)",
                     (roadmap_id, scope.owner_id, scope.student_id, template["roadmap_id"], db.iso(now)))
        items = conn.execute("SELECT * FROM roadmap_items WHERE roadmap_id = ? ORDER BY position",
                             (template["roadmap_id"],)).fetchall()
        write_items(conn, roadmap_id, [
            {"itemId": db.new_id(), "courseId": i["course_id"], "term": i["term"], "kind": i["kind"],
             "status": i["status"], "recognitionStatus": i["recognition_status"]} for i in items])


def create(conn, student_id, now):
    token = secrets.token_urlsafe(32)
    scope = Scope(db.new_id(), student_id, secrets.token_hex(16))
    with db.transaction(conn):
        student(conn, student_id)
        _open_profile(conn, scope, now)
        conn.execute("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)",
                     (_hash(token), scope.owner_id, student_id, db.iso(now), db.iso(now + LIFETIME),
                      scope.scope_id))
    return token, scope


def resolve(conn, token, now):
    row = token and conn.execute("SELECT owner_id, student_id, scope_id FROM sessions WHERE token_hash = ? AND expires_at > ?",
                                 (_hash(token), db.iso(now))).fetchone()
    if not row:
        raise ApiError(401, "SESSION_REQUIRED", "가상 세션을 먼저 시작하세요.")
    return Scope(*row)


def switch(conn, scope, student_id, now):
    target = replace(scope, student_id=student_id)
    with db.transaction(conn):
        student(conn, student_id)
        _open_profile(conn, target, now)
        conn.execute("UPDATE sessions SET student_id = ? WHERE owner_id = ?", (student_id, scope.owner_id))
    return target
