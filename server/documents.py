"""PDF 업로드·보관·삭제. 본문 해석은 worker가 원광 엔진으로 한다."""
import hashlib
import os
import shutil
import sqlite3
import unicodedata

from . import db
from .errors import ApiError, not_found

CHUNK = 64 * 1024
# 디스크가 가득 차면 모든 학생의 로드맵 저장과 가입이 실패한다. 그 자리를 남겨 두고 PDF부터 받지 않는다.
RESERVED = 300 * 1024 * 1024
# 같은 파일로 다시 시도할 의미가 있는 실패. 그 밖의 실패는 파일을 지우고 보관 쿼터를 돌려준다.
RETRYABLE = {"TIMEOUT", "QUEUE_TIMEOUT", "INTERRUPTED", "WORKER_FAILED"}


def clean_filename(raw):
    name = (raw or "").replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(c for c in name if unicodedata.category(c)[0] != "C").strip()
    if not name:
        raise ApiError(400, "INVALID_FILENAME", "파일 이름이 없습니다.")
    if not name.lower().endswith(".pdf"):
        raise ApiError(415, "NOT_PDF", "PDF 파일만 올릴 수 있습니다.")
    return name if len(name) <= 200 else name[:196] + ".pdf"


def public(row):
    return {"documentId": row["document_id"], "studentId": row["student_id"], "courseId": row["course_id"],
            "filename": row["filename"], "byteSize": row["byte_size"], "status": row["status"],
            "failureCode": row["failure_code"], "canRetry": row["status"] == "failed" and bool(row["has_file"]),
            "createdAt": row["created_at"]}


def find(conn, scope, document_id):
    row = conn.execute("SELECT * FROM documents WHERE document_id = ? AND owner_id = ? AND student_id = ?",
                       (document_id, scope.owner_id, scope.student_id)).fetchone()
    if row is None:
        raise not_found("DOCUMENT")
    return row


def pages(conn, document_id):
    return [{"pageNumber": r["page_number"], "text": r["text"]} for r in conn.execute(
        "SELECT * FROM document_pages WHERE document_id = ? ORDER BY page_number", (document_id,))]


def get(conn, scope, document_id):
    return {**public(find(conn, scope, document_id)), "pages": pages(conn, document_id)}


def list_all(conn, scope, course_id=None):
    return [public(r) for r in conn.execute(
        "SELECT * FROM documents WHERE owner_id = ? AND student_id = ? AND course_id = coalesce(?, course_id) "
        "ORDER BY created_at DESC", (scope.owner_id, scope.student_id, course_id))]


def require_course(conn, scope, course_id):
    """남이 직접 적은 과목은 없는 과목으로 답한다."""
    if conn.execute("SELECT 1 FROM courses c LEFT JOIN custom_courses x USING (course_id) WHERE c.course_id = ? "
                    "AND (x.course_id IS NULL OR (x.owner_id = ? AND x.student_id = ?))",
                    (course_id, scope.owner_id, scope.student_id)).fetchone() is None:
        raise ApiError(400, "UNKNOWN_COURSE", "등록되지 않은 과목입니다.")


def require_idle(conn, owner_id):
    if conn.execute("SELECT 1 FROM jobs WHERE owner_id = ? AND stage = 'extract' AND status IN ('queued', 'running')",
                    (owner_id,)).fetchone():
        raise ApiError(429, "EXTRACTION_IN_PROGRESS", "이미 처리 중인 PDF가 있습니다. 끝난 뒤 다시 올리세요.")


def _copy_checked(source, target, limit):
    """실제 바이트를 세며 저장한다. Content-Length나 MIME은 믿지 않는다."""
    size, digest, head = 0, hashlib.sha256(), b""
    with open(target, "wb") as out:
        while chunk := source.read(CHUNK):
            size += len(chunk)
            if size > limit:
                raise ApiError(413, "FILE_TOO_LARGE", "파일이 허용 크기를 넘습니다.", {"maxFileBytes": limit})
            head = head or chunk[:1024]
            digest.update(chunk)
            out.write(chunk)
        out.flush()
        os.fsync(out.fileno())
    if size == 0:
        raise ApiError(400, "EMPTY_FILE", "빈 파일입니다.")
    if not head.lstrip().startswith(b"%PDF-"):
        raise ApiError(415, "NOT_PDF", "파일 내용이 PDF가 아닙니다.")
    return size, digest.hexdigest()


def _queue_extraction(conn, scope, document_id, now):
    job_id = db.new_id()
    try:
        conn.execute("INSERT INTO jobs (job_id, owner_id, student_id, document_id, stage, status, created_at) "
                     "VALUES (?, ?, ?, ?, 'extract', 'queued', ?)",
                     (job_id, scope.owner_id, scope.student_id, document_id, db.iso(now)))
    except sqlite3.IntegrityError:
        require_idle(conn, scope.owner_id)
        raise
    return {"documentId": document_id, "jobId": job_id, "status": "queued"}


def store(conn, settings, scope, course_id, raw_name, source, now):
    policy = settings.policy["pdf"]
    filename = clean_filename(raw_name)
    require_course(conn, scope, course_id)
    if shutil.disk_usage(settings.data_dir).free < RESERVED + policy["maxFileBytes"]:
        raise ApiError(507, "STORAGE_FULL", "서버의 저장 공간이 모자라 지금은 PDF를 받지 않습니다. 로드맵과 내 이력은 그대로 저장할 수 있습니다.")
    document_id = db.new_id()
    part, final = settings.upload_tmp_dir / f"{document_id}.part", settings.pdf_path(document_id)
    try:
        size, digest = _copy_checked(source, part, policy["maxFileBytes"])
        with db.transaction(conn):
            require_idle(conn, scope.owner_id)
            used = conn.execute("SELECT count(*) AS n, coalesce(sum(byte_size), 0) AS total FROM documents "
                                "WHERE owner_id = ? AND has_file = 1", (scope.owner_id,)).fetchone()
            if used["n"] >= policy["storedFilesPerOwner"] or used["total"] + size > policy["storedBytesPerOwner"]:
                raise ApiError(429, "STORAGE_QUOTA_EXCEEDED", "보관 한도를 넘습니다. 쓰지 않는 자료를 지우세요.",
                               {"maxFiles": policy["storedFilesPerOwner"], "maxBytes": policy["storedBytesPerOwner"]})
            conn.execute("INSERT INTO documents (document_id, owner_id, student_id, course_id, filename, byte_size, "
                         "sha256, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'uploaded', ?)",
                         (document_id, scope.owner_id, scope.student_id, course_id, filename, size, digest, db.iso(now)))
            queued = _queue_extraction(conn, scope, document_id, now)
            os.replace(part, final)
        return queued
    except BaseException:
        part.unlink(missing_ok=True)
        final.unlink(missing_ok=True)
        raise


def retry(conn, scope, document_id, now):
    with db.transaction(conn):
        if not public(find(conn, scope, document_id))["canRetry"]:
            raise ApiError(409, "RETRY_NOT_ALLOWED", "다시 시도할 수 없는 자료입니다. 파일을 확인해 새로 올리세요.")
        require_idle(conn, scope.owner_id)
        conn.execute("UPDATE documents SET status = 'uploaded', failure_code = NULL WHERE document_id = ?", (document_id,))
        return _queue_extraction(conn, scope, document_id, now)


def delete(conn, settings, scope, document_id):
    """개인 삭제: 파일·본문과 여기서 만든 문항·시도까지 지운다. 비용 원장은 남는다."""
    with db.transaction(conn):
        find(conn, scope, document_id)
        if conn.execute("SELECT 1 FROM jobs WHERE document_id = ? AND status IN ('queued', 'running')",
                        (document_id,)).fetchone():
            raise ApiError(409, "DOCUMENT_BUSY", "처리 중인 자료는 작업이 끝난 뒤 지울 수 있습니다.")
        conn.execute("DELETE FROM documents WHERE document_id = ?", (document_id,))
    settings.pdf_path(document_id).unlink(missing_ok=True)


def sweep_files(conn, settings):
    """시작할 때 한 번: 중단된 업로드 조각과 DB에 없는 파일을 지운다."""
    for part in settings.upload_tmp_dir.iterdir():
        part.unlink()
    kept = {f"{r['document_id']}.pdf" for r in conn.execute("SELECT document_id FROM documents WHERE has_file = 1")}
    for file in settings.files_dir.glob("*.pdf"):
        if file.name not in kept:
            file.unlink()
