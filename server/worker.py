"""DB에 저장된 작업을 처리한다. 추출 1개·생성 1개(팀 전체 OpenAI 동시 1개)만 동시에 돈다."""
from datetime import timedelta
import json
import logging
import threading

from . import db, documents, engine_tasks, ledger, quests

log = logging.getLogger("trackfit.worker")
# 요청 제한 시간은 어댑터 몫이다. 어댑터가 못 지키면 프로세스 시작 여유만 더 주고 강제 종료한다.
STARTUP_GRACE_SECONDS = 5


class Worker:
    def __init__(self, settings, model_call_factory, clock):
        self.settings, self.factory, self.clock = settings, model_call_factory, clock
        self.stop_event, self.wake = threading.Event(), {"extract": threading.Event(), "generate": threading.Event()}
        self.threads = []

    def start(self):
        with db.opened(self.settings.db_path) as conn:
            self._recover(conn)
            documents.sweep_files(conn, self.settings)
        for stage in self.wake:
            self._spawn(self._loop, stage, self._extract if stage == "extract" else self._generate)
        self._spawn(self._expire_loop)

    def _spawn(self, target, *args):
        thread = threading.Thread(target=target, args=args, daemon=True)
        thread.start()
        self.threads.append(thread)

    def stop(self):
        self.stop_event.set()
        for event in self.wake.values():
            event.set()
        for thread in self.threads:
            thread.join(timeout=10)

    def notify(self, stage):
        self.wake[stage].set()

    # --- 상태 전이 ---

    def _recover(self, conn):
        """재시작: 실행 중이던 작업은 실패로 남기고 사용자가 다시 시도한다. 생성은 대기 중이었어도 자동 실행하지 않는다."""
        with db.transaction(conn):
            for job in conn.execute("SELECT * FROM jobs WHERE status = 'running' "
                                    "OR (status = 'queued' AND stage = 'generate')").fetchall():
                if job["stage"] == "generate":
                    (ledger.retain if job["status"] == "running" else ledger.release)(conn, job["job_id"])
                self._fail(conn, job, "INTERRUPTED")

    def _fail(self, conn, job, code):
        conn.execute("UPDATE jobs SET status = 'failed', error_code = ?, finished_at = ? WHERE job_id = ?",
                     (code, db.iso(self.clock()), job["job_id"]))
        if job["stage"] == "extract":
            conn.execute("UPDATE documents SET status = 'failed', failure_code = ?, has_file = ? WHERE document_id = ?",
                         (code, int(code in documents.RETRYABLE), job["document_id"]))

    def _succeed(self, conn, job):
        conn.execute("UPDATE jobs SET status = 'succeeded', finished_at = ? WHERE job_id = ?",
                     (db.iso(self.clock()), job["job_id"]))

    def _expire_loop(self):
        while not self.stop_event.wait(1):
            try:
                with db.opened(self.settings.db_path) as conn:
                    self.expire_queued(conn)
            except Exception as error:
                log.error("queue expiry failed: %s", type(error).__name__)

    def expire_queued(self, conn):
        limit = self.settings.policy["pdf"]["queueTimeoutSeconds"]
        oldest = db.iso(self.clock() - timedelta(seconds=limit))
        with db.transaction(conn):
            for job in conn.execute("SELECT * FROM jobs WHERE status = 'queued' AND created_at < ?", (oldest,)).fetchall():
                if job["stage"] == "generate":
                    ledger.release(conn, job["job_id"])
                self._fail(conn, job, "QUEUE_TIMEOUT")

    def _claim(self, conn, stage):
        with db.transaction(conn):
            if self.stop_event.is_set():  # 쓰기 잠금을 기다리는 사이에 종료가 시작됐을 수 있다.
                return None
            job = conn.execute("SELECT * FROM jobs WHERE status = 'queued' AND stage = ? ORDER BY created_at, rowid "
                               "LIMIT 1", (stage,)).fetchone()
            if job:
                conn.execute("UPDATE jobs SET status = 'running', started_at = ? WHERE job_id = ?",
                             (db.iso(self.clock()), job["job_id"]))
                if stage == "extract":
                    conn.execute("UPDATE documents SET status = 'extracting' WHERE document_id = ?", (job["document_id"],))
        return job

    def _loop(self, stage, run):
        while not self.stop_event.is_set():
            job = None
            try:
                with db.opened(self.settings.db_path) as conn:
                    self.expire_queued(conn)
                    job = self._claim(conn, stage)
                    if job:
                        run(conn, job)
                        log.info("job %s %s finished", job["job_id"], stage)
            except Exception as error:
                log.error("job %s %s crashed: %s", job and job["job_id"], stage, type(error).__name__)
                if job:
                    self._abandon(job)
            if not job:
                self.wake[stage].wait(0.5)
                self.wake[stage].clear()

    def _abandon(self, job):
        try:
            with db.opened(self.settings.db_path) as conn, db.transaction(conn):
                if job["stage"] == "generate":
                    ledger.retain(conn, job["job_id"])
                self._fail(conn, job, "WORKER_FAILED")
        except Exception as error:  # DB 자체가 실패한 경우. 다음 시작 때 _recover가 정리한다.
            log.error("job %s could not be marked failed: %s", job["job_id"], type(error).__name__)

    # --- 작업 ---

    def _extract(self, conn, job):
        policy = self.settings.policy["pdf"]
        document = conn.execute("SELECT * FROM documents WHERE document_id = ?", (job["document_id"],)).fetchone()
        ids = {"document_id": job["document_id"], "course_id": document["course_id"], "owner_id": job["owner_id"]}
        path = self.settings.pdf_path(job["document_id"])
        try:
            result = engine_tasks.run_in_child(engine_tasks.extract, (str(path), ids, policy),
                                               policy["extractTimeoutSeconds"], self.stop_event)
        except engine_tasks.ChildFailure as failure:
            result = {"error": failure.code}
        code = result.get("error")
        with db.transaction(conn):
            if code:
                self._fail(conn, job, code)
            else:
                conn.executemany("INSERT INTO document_pages VALUES (?, ?, ?)",
                                 [(job["document_id"], p["pageNumber"], p["text"]) for p in result["pages"]])
                conn.execute("UPDATE documents SET status = 'ready' WHERE document_id = ?", (job["document_id"],))
                self._succeed(conn, job)
        if code and code not in documents.RETRYABLE:
            path.unlink(missing_ok=True)

    def _generate(self, conn, job):
        policy = self.settings.policy["openai"]
        row = conn.execute("SELECT * FROM documents WHERE document_id = ?", (job["document_id"],)).fetchone()
        chosen = set(json.loads(job["page_numbers_json"]))
        document = {"documentId": job["document_id"], "courseId": row["course_id"], "ownerId": job["owner_id"],
                    "pages": [p for p in documents.pages(conn, job["document_id"]) if p["pageNumber"] in chosen]}
        try:
            result = engine_tasks.run_in_child(engine_tasks.generate, (document, policy, self.factory),
                                               policy["requestTimeoutSeconds"] + STARTUP_GRACE_SECONDS, self.stop_event)
        except engine_tasks.ChildFailure as failure:
            # 시작한 프로세스가 죽으면 요청이 나갔는지 알 수 없다 → 나간 것으로 본다.
            result = {"sent": failure.started, "reply": None,
                      "error": "MODEL_TIMEOUT" if failure.code == "TIMEOUT" else failure.code}
        code = result.get("error")
        if not code and any(quests.errors_of(d, document, policy["optionsPerQuestion"]) for d in result["drafts"]):
            code = "INVALID_MODEL_OUTPUT"
        with db.transaction(conn):
            if result.get("reply") is not None:
                ledger.settle(conn, self.settings.policy, job["job_id"], result["reply"])
            elif result.get("sent", True):
                ledger.retain(conn, job["job_id"])
            else:
                ledger.release(conn, job["job_id"])
            if code:
                self._fail(conn, job, code)
                return
            for draft in result["drafts"]:
                quest_id = db.new_id()
                conn.execute("INSERT INTO quests VALUES (?, ?, ?, ?, ?, ?, ?, 1)",
                             (quest_id, job["owner_id"], job["student_id"], row["course_id"], job["document_id"],
                              job["job_id"], db.new_id()))
                quests.insert_version(conn, quest_id, 1, draft, self.clock())
            self._succeed(conn, job)
