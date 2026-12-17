"""Real TCP smoke + restart for combined submissions; mock model is labelled.

Cookies stay in memory, private DB/files under ignored tmp/. No real OpenAI calls.
"""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

import httpx

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/week-01/integration-review-20261215/evidence"


def exercise(mode):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    folder = Path(tempfile.mkdtemp(prefix=f"http-{mode}-", dir=ROOT / "tmp"))
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    env = dict(os.environ, PYTHONUTF8="1", OPENAI_API_KEY="", TRACKFIT_DATA_DIR=str(folder),
               TRACKFIT_COMMIT_SHA=sha, TRACKFIT_COOKIE_SECURE="false",
               TRACKFIT_FRONTEND_DIST=str(ROOT / "frontend/dist"))
    for _ in range(2):
        subprocess.run([sys.executable, "-m", "server.seed"], cwd=ROOT, env=env, check=True, capture_output=True)
    events = []
    process = None
    log = (OUT / f"http-{mode}-server.txt").open("w", encoding="utf-8")
    base = f"http://127.0.0.1:{port}"
    client = httpx.Client(base_url=base, timeout=30)

    def start():
        nonlocal process
        entry = "server.app:app" if mode == "production-adapter" else "tools.audit.http_fixture:app"
        process = subprocess.Popen([sys.executable, "-m", "uvicorn", entry, "--host", "127.0.0.1", "--port", str(port)],
                                   cwd=ROOT, env=env, stdout=log, stderr=log)
        for _ in range(100):
            try:
                response = client.get("/api/health")
                if response.status_code == 200:
                    return
            except httpx.TransportError:
                pass
            if process.poll() is not None:
                raise AssertionError("uvicorn exited before health; see server log")
            time.sleep(0.1)
        raise AssertionError("server health startup timeout")

    def stop():
        nonlocal process
        if process is not None:
            process.terminate()
            process.wait(timeout=20)
            process = None

    def call(method, path, *, expected=200, who=client, **kwargs):
        response = who.request(method, path, **kwargs)
        assert response.status_code == expected, (method, path, response.status_code, response.text[:300])
        events.append({"method": method, "path": path, "status": response.status_code})
        return response.json() if response.content else None

    def wait(job_id):
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            job = call("GET", f"/api/jobs/{job_id}")
            if job["status"] in ("succeeded", "failed"):
                assert job["status"] == "succeeded", job
                return job
            time.sleep(0.15)
        raise AssertionError("job timeout")

    def edit_items(items):
        return [{k: v for k, v in i.items() if k != "recognitionStatus"} for i in items]

    try:
        start()
        health = call("GET", "/api/health")
        assert health["commitSha"] == sha
        if mode == "production-adapter":
            assert health["aiStatus"] == "AI_NOT_CONFIGURED"
        call("GET", "/api/roadmaps", expected=401)
        call("POST", "/api/demo/sessions", expected=201, json={"studentId": "SYN-STU-01"})
        assert call("GET", "/api/students/me")["goal"] is None
        plan = call("GET", "/api/roadmaps")[0]
        url = f"/api/roadmaps/{plan['roadmapId']}"
        before = call("POST", url + "/checks", json={})
        assert before["checks"]["credits"]["plannedCredits"] == 6
        call("PATCH", url, json={"expectedVersion": 1, "items": edit_items(plan["items"])[1:]})
        removed = call("POST", url + "/checks", json={})
        assert any(i["code"] == "REQUIRED_COURSE_MISSING" for i in removed["checks"]["issues"])
        call("PATCH", url, expected=409, json={"expectedVersion": 1, "items": []})
        restore = [{"courseId": plan["items"][0]["courseId"], "term": plan["items"][0]["term"]}, *edit_items(plan["items"])[1:]]
        call("PATCH", url, json={"expectedVersion": 2, "items": restore})
        assert not call("POST", url + "/checks", json={})["checks"]["issues"]
        call("GET", "/api/today")
        documents = []
        for filename, course in (("structures.pdf", "SYN-COURSE-01"), ("testing.pdf", "SYN-COURSE-02")):
            pdf = (ROOT / "fixtures/week-01/pdf" / filename).read_bytes()
            queued = call("POST", "/api/documents", expected=202, data={"courseId": course}, files={"file": (filename, pdf, "application/pdf")})
            wait(queued["jobId"])
            doc_url = f"/api/documents/{queued['documentId']}"
            document = call("GET", doc_url)
            assert document["status"] == "ready" and len(document["pages"]) == 3
            documents.append(doc_url)
        if mode == "production-adapter":
            problem = call("POST", documents[0] + "/quests", expected=503, json={"pageNumbers": [1]})
            assert problem["code"] == "AI_NOT_CONFIGURED"
        else:
            for doc_url in documents:
                queued = call("POST", doc_url + "/quests", expected=202, json={"pageNumbers": [1]})
                wait(queued["jobId"])
                drafts = call("GET", doc_url + "/quests")
                assert len(drafts) == 3 and all(q["status"] == "draft" for q in drafts)
                quest = drafts[0]
                q_url = f"/api/quests/{quest['questId']}"
                invalid = call("PATCH", q_url, json={"expectedVersion": 1, "sources": [{"pageNumber": 99, "quote": "not present"}]})
                call("POST", q_url + "/approve", expected=422, json={"expectedVersion": invalid["version"]})
                fixed = call("PATCH", q_url, json={"expectedVersion": invalid["version"], "sources": quest["sources"]})
                approved = call("POST", q_url + "/approve", json={"expectedVersion": fixed["version"]})
                playable = call("GET", f"/api/courses/{quest['courseId']}/quests")
                assert playable and "correctOptionId" not in playable[0] and "explanation" not in playable[0]
                request = {"questId": quest["questId"], "questVersion": approved["version"],
                           "selectedOptionId": approved["correctOptionId"], "clientRequestId": "audit:" + quest["questId"]}
                saved = call("POST", "/api/attempts", expected=201, json=request)
                assert saved["isCorrect"] is True
                again = call("POST", "/api/attempts", json=request)
                assert again["attemptId"] == saved["attemptId"]
                request = {**request, "selectedOptionId": next(o["optionId"] for o in approved["options"] if o["optionId"] != approved["correctOptionId"]),
                           "clientRequestId": "wrong:" + quest["questId"]}
                assert call("POST", "/api/attempts", expected=201, json=request)["isCorrect"] is False
            assert len(call("GET", "/api/attempts")) == 4
        with httpx.Client(base_url=base) as stranger:
            call("POST", "/api/demo/sessions", who=stranger, expected=201, json={"studentId": "SYN-STU-01"})
            call("GET", url, who=stranger, expected=404)
            for doc_url in documents:
                call("GET", doc_url, who=stranger, expected=404)
        for path in ("/roadmap", "/today", "/documents", "/quests", "/results"):
            response = client.get(path)
            assert response.status_code == 200 and '<div id="root"></div>' in response.text
        saved = {path: call("GET", path) for path in [url, *documents, "/api/attempts"]}
        stop()
        start()
        for path, value in saved.items():
            assert call("GET", path) == value, path
        return {"mode": mode, "passed": True, "realHttp": True, "realSqlite": True, "realPdfExtraction": True,
                "realOpenAi": False, "model": "explicit fake adapter" if mode != "production-adapter" else "not called; key absent",
                "restartPersisted": True, "frontendHttpRoutes": "SPA HTML served; no browser interaction tested",
                "events": events}
    finally:
        stop()
        client.close()
        log.close()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    results = []
    for mode in ("production-adapter", "fake-model"):
        try:
            results.append(exercise(mode))
        except Exception as error:
            results.append({"mode": mode, "passed": False, "errorType": type(error).__name__, "detail": str(error)[:1000]})
        print(json.dumps({k: v for k, v in results[-1].items() if k != "events"}, ensure_ascii=False), flush=True)
    (OUT / "http-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return int(not all(r["passed"] for r in results))


if __name__ == "__main__":
    raise SystemExit(main())
