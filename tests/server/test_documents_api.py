"""W1R2-JG-05·08: 업로드·추출 작업·한도·재시도·삭제."""
import json
import threading
from types import SimpleNamespace
from unittest.mock import patch

from server import db, documents, engine_tasks
from tests.server import fakes
from tests.server.support import COURSE_1, COURSE_2, PDF, STUDENT_2, ServerCase


def padded(size):
    data = (PDF / "structures.pdf").read_bytes()
    return data + b" " * (size - len(data))


class UploadTests(ServerCase):
    def stored(self):
        return sorted(p.name for p in self.settings.files_dir.iterdir()), list(self.settings.upload_tmp_dir.iterdir())

    def test_two_pdfs_keep_course_and_pages(self):
        client = self.session()
        for name, course, expected in (("structures.pdf", COURSE_1, "structures-pages.json"), ("testing.pdf", COURSE_2, "testing-pages.json")):
            document = self.ok(client.get(f"/api/documents/{self.ready_document(client, name, course)}"))
            self.assertEqual(("ready", course, None), (document["status"], document["courseId"], document["failureCode"]))
            reference = json.loads((PDF.parent / "expected" / expected).read_text(encoding="utf-8"))
            self.assertEqual([1, 2, 3], [p["pageNumber"] for p in document["pages"]])
            for page, known in zip(document["pages"], reference):
                self.assertIn(known["quote"], page["text"])
        self.assertEqual(1, len(self.ok(client.get("/api/documents", params={"courseId": COURSE_2}))))

    def test_seven_bad_files_fail_and_release_storage(self):
        client = self.session()
        self.fails(self.upload(client, "invalid/empty.pdf"), 400, "EMPTY_FILE")
        self.fails(self.upload(client, "invalid/not-a-pdf.pdf"), 415, "NOT_PDF")
        for name, code in (("damaged", "DAMAGED_PDF"), ("encrypted", "ENCRYPTED_PDF"), ("blank-page", "EMPTY_TEXT"),
                           ("scan-only", "OCR_REQUIRED"), ("31-pages", "TOO_MANY_PAGES")):
            with self.subTest(name=name):
                queued = self.ok(self.upload(client, f"invalid/{name}.pdf"), 202)
                job = self.wait(client, queued["jobId"])
                self.assertEqual(("failed", code), (job["status"], job["errorCode"]))
                document = self.ok(client.get(f"/api/documents/{queued['documentId']}"))
                self.assertEqual(("failed", code, False, []), tuple(document[k] for k in ("status", "failureCode", "canRetry", "pages")))
                self.fails(client.post(f"/api/documents/{queued['documentId']}/retry"), 409, "RETRY_NOT_ALLOWED")
                self.fails(self.generate(client, queued["documentId"]), 409, "DOCUMENT_NOT_READY")
        self.assertEqual(([], []), self.stored())
        self.ready_document(client)  # 실패 뒤에도 정상 업로드가 된다.

    def test_byte_boundaries(self):
        client, limit = self.session(), self.settings.policy["pdf"]["maxFileBytes"]
        self.assertEqual(10 * 1024 * 1024, limit)
        for size in (limit - 1, limit):
            queued = self.ok(self.upload(client, padded(size)), 202)
            self.assertNotEqual("FILE_TOO_LARGE", self.wait(client, queued["jobId"])["errorCode"])
            self.assertEqual(size, self.ok(client.get(f"/api/documents/{queued['documentId']}"))["byteSize"])
        before = self.stored()
        self.fails(self.upload(client, padded(limit + 1)), 413, "FILE_TOO_LARGE")
        self.fails(self.upload(client, padded(self.settings.policy["pdf"]["maxMultipartBytes"])), 413, "REQUEST_TOO_LARGE")
        self.assertEqual(before, self.stored())

    def test_body_limit_counts_real_bytes_without_content_length(self):
        client = self.session()

        def stream():
            yield b'--b\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\n'
            for _ in range(12):
                yield b"x" * 1024 * 1024
        headers = {"content-type": "multipart/form-data; boundary=b"}
        self.fails(client.post("/api/documents", content=stream(), headers=headers), 413, "REQUEST_TOO_LARGE")
        self.fails(client.post("/api/roadmaps", content=b" " * (1024 * 1024 + 1), headers={"content-type": "application/json"}),
                   413, "REQUEST_TOO_LARGE")

    def test_names_courses_and_shape(self):
        client = self.session()
        self.fails(self.upload(client, course="자료구조 학습 실습"), 400, "UNKNOWN_COURSE")
        self.fails(self.upload(client, name="강의.exe"), 415, "NOT_PDF")
        self.fails(client.post("/api/documents", data={"courseId": COURSE_1}), 400, "INVALID_INPUT")
        queued = self.ok(self.upload(client, name="../../etc/비밀.pdf"), 202)
        self.wait(client, queued["jobId"])
        self.assertEqual("비밀.pdf", self.ok(client.get(f"/api/documents/{queued['documentId']}"))["filename"])
        self.assertEqual([f"{queued['documentId']}.pdf"], self.stored()[0])
        self.assertEqual("a.pdf", documents.clean_filename("C:\\x\\a\x07\u202e.pdf"))

    def test_quota_counts_stored_files_and_delete_returns_it(self):
        self.settings.policy["pdf"]["storedFilesPerOwner"] = 1
        client = self.session()
        document_id = self.ready_document(client)
        self.fails(self.upload(client), 429, "STORAGE_QUOTA_EXCEEDED")
        self.ok(client.put("/api/demo/sessions/current", json={"studentId": STUDENT_2}))
        self.fails(self.upload(client), 429, "STORAGE_QUOTA_EXCEEDED")  # 프로필을 바꿔도 한도는 세션 기준이다.
        self.ready_document(self.session())
        self.ok(client.put("/api/demo/sessions/current", json={"studentId": "SYN-STU-01"}))
        self.ok(client.delete(f"/api/documents/{document_id}"), 204)
        self.assertFalse(self.settings.pdf_path(document_id).exists())
        self.assertEqual([], self.sql("SELECT * FROM document_pages WHERE document_id = ?", document_id))
        self.ready_document(client)

    def test_room_for_everyones_plans_is_kept_when_the_disk_fills_up(self):
        """남은 자리를 PDF가 다 쓰면 모든 학생의 로드맵 저장이 실패한다."""
        client, free = self.session(), 310 * 1024 * 1024
        with patch("server.documents.shutil.disk_usage", side_effect=lambda path: SimpleNamespace(free=free)):
            self.ready_document(client)
            free -= 1
            before, files = self.dump(), self.stored()
            self.fails(self.upload(client), 507, "STORAGE_FULL")
            self.assertEqual((before, files), (self.dump(), self.stored()))
            self.ok(client.post("/api/roadmaps", json={"items": []}), 201)

    def test_other_owner_cannot_touch_document_or_job(self):
        a, b = self.session(), self.session()
        queued = self.ok(self.upload(a), 202)
        self.wait(a, queued["jobId"])
        url = f"/api/documents/{queued['documentId']}"
        self.fails(b.get(url), 404, "DOCUMENT_NOT_FOUND")
        self.fails(b.delete(url), 404, "DOCUMENT_NOT_FOUND")
        self.fails(b.post(url + "/retry"), 404, "DOCUMENT_NOT_FOUND")
        self.fails(b.post(url + "/quests", json={"pageNumbers": [1]}), 404, "DOCUMENT_NOT_FOUND")
        self.fails(b.get(url + "/quests"), 404, "DOCUMENT_NOT_FOUND")
        self.fails(b.get(f"/api/jobs/{queued['jobId']}"), 404, "JOB_NOT_FOUND")
        self.assertEqual([], self.ok(b.get("/api/documents")))
        self.ok(a.get(url))


class ExtractionJobTests(ServerCase):
    def test_hard_timeout_kills_the_process_then_retry_succeeds(self):
        client, policy = self.session(), self.settings.policy["pdf"]
        policy["extractTimeoutSeconds"] = 0.01
        # 실제 추출은 빠른 PC에서 제한 시간 확인보다 먼저 끝날 수 있어, 끝나지 않는 추출로 검사한다.
        with patch.object(engine_tasks, "extract", new=fakes.hanging_extract):
            queued = self.ok(self.upload(client), 202)
            self.assertEqual("TIMEOUT", self.wait(client, queued["jobId"])["errorCode"])
        self.assertTrue(self.ok(client.get(f"/api/documents/{queued['documentId']}"))["canRetry"])
        policy["extractTimeoutSeconds"] = 30
        again = self.ok(client.post(f"/api/documents/{queued['documentId']}/retry"), 202)
        self.assertNotEqual(queued["jobId"], again["jobId"])
        self.assertEqual("succeeded", self.wait(client, again["jobId"])["status"])
        self.assertEqual(3, len(self.ok(client.get(f"/api/documents/{queued['documentId']}"))["pages"]))

    def test_run_in_child_really_terminates(self):
        import multiprocessing
        import time
        started = time.monotonic()
        with self.assertRaises(engine_tasks.ChildFailure) as raised:
            engine_tasks.run_in_child(time.sleep, (60,), 1, threading.Event())
        self.assertEqual("TIMEOUT", raised.exception.code)
        self.assertLess(time.monotonic() - started, 10)
        self.assertEqual([], multiprocessing.active_children())

    def test_crash_is_a_failure_not_a_success(self):
        client = self.session()
        with patch.object(engine_tasks, "extract", new=int):  # int(path, ids, policy) → 자식 프로세스에서 TypeError
            job = self.wait(client, self.ok(self.upload(client), 202)["jobId"])
        self.assertEqual(("failed", "WORKER_FAILED"), (job["status"], job["errorCode"]))

    def test_one_extraction_per_owner_and_queue_timeout(self):
        client = self.session()
        with patch("server.worker.Worker._claim", return_value=None):
            queued = self.ok(self.upload(client), 202)
            self.fails(self.upload(client), 429, "EXTRACTION_IN_PROGRESS")
            self.fails(client.delete(f"/api/documents/{queued['documentId']}"), 409, "DOCUMENT_BUSY")
            self.clock.advance(seconds=29)
            self.assertEqual("queued", self.ok(client.get(f"/api/jobs/{queued['jobId']}"))["status"])
            self.clock.advance(seconds=2)
            self.assertEqual("QUEUE_TIMEOUT", self.wait(client, queued["jobId"])["errorCode"])
        self.assertEqual(202, client.post(f"/api/documents/{queued['documentId']}/retry").status_code)

    def test_restart_marks_running_as_interrupted_and_sweeps_files(self):
        client = self.session()
        kept = self.ready_document(client)
        with patch("server.worker.Worker._claim", return_value=None):
            queued = self.ok(self.upload(client), 202)
            self.shutdown()
        with db.opened(self.settings.db_path) as conn:
            conn.execute("UPDATE jobs SET status = 'running' WHERE job_id = ?", (queued["jobId"],))
        (self.settings.upload_tmp_dir / "x.part").write_bytes(b"1")
        (self.settings.files_dir / "orphan.pdf").write_bytes(b"1")
        cookie = client.cookies["trackfit_session"]
        self.boot()
        client = self.guest()
        client.cookies.set("trackfit_session", cookie)
        self.assertEqual("INTERRUPTED", self.ok(client.get(f"/api/jobs/{queued['jobId']}"))["errorCode"])
        self.assertEqual([], list(self.settings.upload_tmp_dir.iterdir()))
        self.assertEqual({f"{kept}.pdf", f"{queued['documentId']}.pdf"}, {p.name for p in self.settings.files_dir.iterdir()})
        retry = self.ok(client.post(f"/api/documents/{queued['documentId']}/retry"), 202)
        self.assertEqual("succeeded", self.wait(client, retry["jobId"])["status"])
