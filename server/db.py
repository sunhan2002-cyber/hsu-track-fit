"""SQLite 연결·migration·transaction. 단일 API 인스턴스(ADR-001)를 전제로 한다."""
from contextlib import contextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path
import queue
import sqlite3
import uuid

MIGRATIONS = Path(__file__).parent / "migrations"


def connect(path):
    conn = sqlite3.connect(path, timeout=10, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


@contextmanager
def opened(path):
    conn = connect(path)
    try:
        yield conn
    finally:
        conn.close()


class Pool:
    """요청이 쓰고 난 연결을 몇 개만 남겨 다시 쓴다. 요청마다 새로 열면 간단한 요청이 쓰는 시간의 절반이 여는 데 든다."""

    def __init__(self, path, keep=8):
        self.path, self.idle, self.closed = path, queue.LifoQueue(keep), False

    @contextmanager
    def opened(self):
        try:
            conn = self.idle.get_nowait()
        except queue.Empty:
            conn = connect(self.path)
        try:
            yield conn
        finally:
            try:
                if self.closed or conn.in_transaction:  # 끝나지 않은 일을 다음 요청에 넘기지 않는다.
                    raise queue.Full
                self.idle.put_nowait(conn)
            except queue.Full:
                conn.close()

    def close(self):
        self.closed = True
        with suppress(queue.Empty):
            while True:
                self.idle.get_nowait().close()


@contextmanager
def transaction(conn):
    """쓰기 잠금을 먼저 잡아 '확인 후 쓰기'(version·예산·쿼터) 사이에 다른 쓰기가 끼지 못하게 한다."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


@contextmanager
def snapshot(conn):
    """여러 SELECT가 같은 시점의 자료를 보게 한다(로드맵 version과 items가 어긋나지 않도록)."""
    conn.execute("BEGIN")
    try:
        yield conn
    finally:
        conn.execute("ROLLBACK")


def migrate(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with opened(path) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)")
        done = {r["name"] for r in conn.execute("SELECT name FROM schema_migrations")}
        for file in sorted(MIGRATIONS.glob("*.sql")):
            if file.name in done:
                continue
            try:
                conn.executescript(
                    f"BEGIN IMMEDIATE;\n{file.read_text(encoding='utf-8')}\n"
                    f"INSERT INTO schema_migrations VALUES ('{file.name}', datetime('now'));\nCOMMIT;")
            except BaseException:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise


def new_id():
    return str(uuid.uuid4())


def iso(moment):
    # 고정 폭 UTC 문자열이라 문자열 비교가 시간 순서와 같다.
    return moment.astimezone(timezone.utc).isoformat(timespec="microseconds")


def utcnow():
    return datetime.now(timezone.utc)
