"""JG-NOW-01(W1R2-JG-08·10): 종료·재시작 때 모델을 다시 부르지 않고 예약금을 정책대로 처리한다.

순서를 sleep이 아니라 사건(종료 신호, 실제 호출 기록)으로 고정한다.
"""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import httpx

from server import db, engine_tasks, seed
from server.config import ROOT
from server.worker import Worker
from tests.server import fakes
from tests.server.support import COURSE_1, FAKE_KEY, PDF, STUDENT_1, ServerCase

real_claim, real_run_in_child = Worker._claim, engine_tasks.run_in_child


def wait_until(condition, seconds=30):
    deadline = time.monotonic() + seconds
    while not condition():
        if time.monotonic() > deadline:
            raise AssertionError("condition was not met")
        time.sleep(0.02)


class CallLog:
    def __init__(self, folder):
        self.path = Path(folder) / "calls.txt"

    def count(self):
        return len(self.path.read_text(encoding="utf-8").splitlines()) if self.path.exists() else 0


class StopOrderTests(ServerCase):
    factory = staticmethod(fakes.fake_counted)

    def setUp(self):
        super().setUp()
        self.calls = CallLog(self.settings.data_dir)
        environment = patch.dict(os.environ, {"TRACKFIT_FAKE_CALLS": str(self.calls.path)})
        environment.start()
        self.addCleanup(environment.stop)
        self.client = self.session()
        self.document = self.ready_document(self.client)

    def restart(self, factory=fakes.fake_counted):
        cookies = dict(self.client.cookies)
        self.shutdown()
        self.factory = factory
        self.boot()
        self.client = self.guest()
        self.client.cookies.update(cookies)

    def request(self, page):
        return self.ok(self.generate(self.client, self.document, (page,)), 202)["jobId"]

    def job(self, job_id):
        return self.sql("SELECT status, error_code FROM jobs WHERE job_id = ?", job_id)[0]

    def ledger(self):
        return [(e["status"], e["charged_nano"]) for e in self.sql("SELECT * FROM ai_ledger ORDER BY rowid")]

    def hold_claim(self, stage):
        """worker가 종료 여부를 확인하고 작업을 집기 직전에 멈춰, 종료 신호가 온 뒤에 집게 한다."""
        parked = []

        def claim(worker, conn, claimed_stage):
            if claimed_stage == stage:
                parked.append(stage)
                worker.stop_event.wait(30)
            return real_claim(worker, conn, claimed_stage)
        return patch("server.worker.Worker._claim", claim), parked

    def test_running_call_keeps_and_queued_call_returns_the_reservation(self):
        self.restart(fakes.fake_counted_hang)
        running = self.request(1)
        wait_until(lambda: self.calls.count() == 1)  # 모델 호출이 실제로 시작됐다.
        queued = self.request(2)
        self.assertEqual(["running", "queued"], [self.job(j)["status"] for j in (running, queued)])
        self.restart()
        for job_id in (running, queued):
            self.assertEqual({"status": "failed", "error_code": "INTERRUPTED"}, self.job(job_id))
        self.assertEqual([("retained", 40_000_000), ("released", 0)], self.ledger())
        self.assertEqual("ready", self.ok(self.client.get(f"/api/documents/{self.document}"))["status"])
        self.assertEqual([], self.ok(self.client.get(f"/api/documents/{self.document}/quests")))
        # 사용자가 다시 요청한 1건만 새로 호출된다. 재시작이 만든 호출은 없다.
        self.assertEqual("succeeded", self.wait(self.client, self.request(2))["status"])
        self.assertEqual(2, self.calls.count())
        self.assertEqual(["retained", "released", "settled"], [status for status, _ in self.ledger()])

    def test_generation_is_not_claimed_after_stop(self):
        held, parked = self.hold_claim("generate")
        with held:
            wait_until(lambda: parked)
            job_id = self.request(1)
            self.shutdown()
        self.assertEqual({"status": "queued", "error_code": None}, self.job(job_id))
        self.restart()
        self.assertEqual({"status": "failed", "error_code": "INTERRUPTED"}, self.job(job_id))
        self.assertEqual([("released", 0)], self.ledger())
        self.assertEqual(0, self.calls.count())

    def test_extraction_is_not_claimed_after_stop_and_runs_after_restart(self):
        held, parked = self.hold_claim("extract")
        with held:
            wait_until(lambda: parked)
            queued = self.ok(self.upload(self.client), 202)
            self.shutdown()
        self.assertEqual({"status": "queued", "error_code": None}, self.job(queued["jobId"]))
        self.restart()
        self.assertEqual("succeeded", self.wait(self.client, queued["jobId"])["status"])

    def test_stop_before_the_child_starts_returns_the_reservation(self):
        claimed = []

        def run_after_stop(target, args, timeout, stop):
            claimed.append(target)
            stop.wait(30)
            return real_run_in_child(target, args, timeout, stop)
        with patch("server.engine_tasks.run_in_child", run_after_stop):
            job_id = self.request(1)
            wait_until(lambda: claimed)
            self.assertEqual("running", self.job(job_id)["status"])
            self.shutdown()
        self.assertEqual({"status": "failed", "error_code": "INTERRUPTED"}, self.job(job_id))
        self.assertEqual([("released", 0)], self.ledger())
        self.restart()
        self.assertEqual([("released", 0)], self.ledger())
        self.assertEqual(0, self.calls.count())


class RealProcessTests(unittest.TestCase):
    """실제 uvicorn 프로세스를 끄고 같은 자료로 다시 켠다. Windows의 terminate는 강제 종료와 같다."""

    def start(self, factory):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        code = ("import uvicorn; from server.app import create_app; from tests.server import fakes; "
                f"uvicorn.run(create_app(model_call_factory=fakes.{factory}), port={port}, log_level='warning')")
        process = subprocess.Popen([sys.executable, "-W", "ignore", "-c", code], cwd=ROOT, env=self.env,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        client = httpx.Client(base_url=f"http://127.0.0.1:{port}/api", timeout=10)
        self.addCleanup(client.close)

        def healthy():
            try:
                return client.get("/health").status_code == 200
            except httpx.TransportError:
                return False
        wait_until(healthy)
        return process, client

    def job(self, client, job_id):
        return client.get(f"/jobs/{job_id}").raise_for_status().json()

    def scenario(self, stop):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        calls = CallLog(folder.name)
        self.env = {**os.environ, "TRACKFIT_DATA_DIR": folder.name, "OPENAI_API_KEY": FAKE_KEY,
                    "TRACKFIT_FAKE_CALLS": str(calls.path)}
        seed.seed(Path(folder.name) / "trackfit.sqlite3")
        process, client = self.start("fake_counted_hang")
        client.post("/demo/sessions", json={"studentId": STUDENT_1}).raise_for_status()
        uploaded = client.post("/documents", data={"courseId": COURSE_1},
                               files={"file": ("강의.pdf", (PDF / "structures.pdf").read_bytes(), "application/pdf")})
        document, extraction = (uploaded.raise_for_status().json()[k] for k in ("documentId", "jobId"))
        wait_until(lambda: self.job(client, extraction)["status"] == "succeeded")
        request = lambda page: client.post(f"/documents/{document}/quests",
                                           json={"pageNumbers": [page]}).raise_for_status().json()["jobId"]
        running = request(1)
        wait_until(lambda: calls.count() == 1)
        queued = request(2)
        cookies = dict(client.cookies)
        stop(process)
        process.wait(20)

        _, client = self.start("fake_counted")
        client.cookies.update(cookies)
        self.assertEqual([("failed", "INTERRUPTED")] * 2,
                         [(j["status"], j["errorCode"]) for j in (self.job(client, running), self.job(client, queued))])
        self.assertEqual("ready", client.get(f"/documents/{document}").json()["status"])
        self.assertEqual([], client.get(f"/documents/{document}/quests").json())
        with db.opened(Path(folder.name) / "trackfit.sqlite3") as conn:
            self.assertEqual(["retained", "released"],
                             [r["status"] for r in conn.execute("SELECT status FROM ai_ledger ORDER BY rowid")])
        self.assertEqual(1, calls.count())

    def test_terminate_then_restart(self):
        self.scenario(subprocess.Popen.terminate)

    def test_kill_then_restart(self):
        self.scenario(subprocess.Popen.kill)
