"""서버 검사 공통 도구. 실제 SQLite·실제 PDF 엔진·실제 worker를 쓰고, OpenAI 어댑터만 명시적 가짜로 바꾼다."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from server import db, seed
from server.app import create_app
from server.config import POLICY, ROOT, Settings
from tests.server.fakes import fake_ok, fake_careers, fake_assistant

PDF = ROOT / "fixtures/week-01/pdf"
FAKE_KEY = "sk-fake-key-for-leak-check"
STUDENT_1, STUDENT_2 = "SYN-STU-01", "SYN-STU-02"
COURSE_1, COURSE_2 = "SYN-COURSE-01", "SYN-COURSE-02"


class Clock:
    def __init__(self):
        self.now = datetime(2026, 12, 15, 0, 0, tzinfo=timezone.utc)  # KST 09:00

    def __call__(self):
        return self.now

    def advance(self, **kwargs):
        self.now += timedelta(**kwargs)


class ServerCase(unittest.TestCase):
    factory = staticmethod(fake_ok)
    engine = None
    operators = frozenset()

    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        self.settings = Settings(data_dir=Path(folder.name), policy=deepcopy(POLICY), cookie_secure=False,
                                 cors_origins=[], frontend_dist=None, operators=self.operators)
        self.clock = Clock()
        environment = patch.dict(os.environ, {"OPENAI_API_KEY": FAKE_KEY})
        environment.start()
        self.addCleanup(environment.stop)
        seed.seed(self.settings.db_path)
        self.server = None
        self.boot()
        self.addCleanup(self.shutdown)

    def boot(self):
        self.app = create_app(self.settings, self.factory, self.clock, self.engine, career_model_call=getattr(self,"career_call",fake_careers),
                              assistant_call=getattr(self, "assistant_call", fake_assistant))
        self.server = TestClient(self.app)
        self.server.__enter__()

    def shutdown(self):
        if self.server:
            self.server.__exit__(None, None, None)
            self.server = None

    def sql(self, query, *args):
        with db.opened(self.settings.db_path) as conn:
            return [dict(r) for r in conn.execute(query, args)]

    def dump(self, *skip):
        """모든 표의 내용. '아무것도 저장하지 않았다'를 확인할 때 앞뒤를 비교한다."""
        names = [r["name"] for r in self.sql("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")]
        return {n: self.sql(f"SELECT * FROM {n} ORDER BY rowid") for n in names if n not in skip}

    def guest(self):
        return TestClient(self.app)

    def session(self, student=STUDENT_1):
        client = self.guest()
        self.ok(client.post("/api/demo/sessions", json={"studentId": student}), 201)
        return client

    def ok(self, response, status=200):
        self.assertEqual(status, response.status_code, response.text)
        return response.json() if response.content else None

    def fails(self, response, status, code):
        self.assertEqual(status, response.status_code, response.text)
        body = response.json()
        self.assertEqual({"code", "message", "requestId", "details"}, set(body))
        self.assertEqual(code, body["code"])
        return body

    def upload(self, client, data="structures.pdf", course=COURSE_1, name="강의.pdf"):
        content = (PDF / data).read_bytes() if isinstance(data, str) else data
        return client.post("/api/documents", data={"courseId": course}, files={"file": (name, content, "application/pdf")})

    def wait(self, client, job_id, seconds=40):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            job = self.ok(client.get(f"/api/jobs/{job_id}"))
            if job["status"] in ("succeeded", "failed"):
                return job
            time.sleep(0.05)
        self.fail("job did not finish")

    def ready_document(self, client, data="structures.pdf", course=COURSE_1):
        queued = self.ok(self.upload(client, data, course), 202)
        self.assertEqual("succeeded", self.wait(client, queued["jobId"])["status"])
        return queued["documentId"]

    def generate(self, client, document_id, pages=(1,)):
        return client.post(f"/api/documents/{document_id}/quests", json={"pageNumbers": list(pages)})

    def drafts(self, client, data="structures.pdf", course=COURSE_1):
        document_id = self.ready_document(client, data, course)
        job = self.wait(client, self.ok(self.generate(client, document_id), 202)["jobId"])
        self.assertEqual("succeeded", job["status"], job)
        return self.ok(client.get(f"/api/documents/{document_id}/quests"))

    def approved(self, client, **kwargs):
        quest = self.drafts(client, **kwargs)[0]
        return self.ok(client.post(f"/api/quests/{quest['questId']}/approve", json={"expectedVersion": 1}))

    def answer(self, client, quest, option="a", request_id="r1", **extra):
        return client.post("/api/attempts", json={"questId": quest["questId"], "questVersion": quest["version"],
                                                  "selectedOptionId": option, "clientRequestId": request_id, **extra})
