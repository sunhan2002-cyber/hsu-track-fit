"""Run Gihoon PR2 UI probes against actual isolated SQLite/FastAPI."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/week-01/gihoon-review-20261217/evidence"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    folder = tempfile.mkdtemp(prefix="gh-ui-", dir=ROOT / "tmp")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    env = dict(os.environ, PYTHONUTF8="1", OPENAI_API_KEY="", TRACKFIT_DATA_DIR=folder,
               TRACKFIT_FRONTEND_DIST=str(ROOT / "frontend/dist"), TRACKFIT_COOKIE_SECURE="false",
               TRACKFIT_COMMIT_SHA=sha, AUDIT_BASE_URL=f"http://127.0.0.1:{port}", AUDIT_DATA_DIR=folder,
               AUDIT_PYTHON=sys.executable)
    subprocess.run([sys.executable, "-m", "server.seed"], cwd=ROOT, env=env, capture_output=True, check=True)
    with (OUT / "browser-server.txt").open("w", encoding="utf-8") as log:
        process = subprocess.Popen([sys.executable, "-m", "uvicorn", "tools.audit.gh_fixture:app", "--host", "127.0.0.1", "--port", str(port)], cwd=ROOT, env=env, stdout=log, stderr=log)
        try:
            for _ in range(100):
                try:
                    with urllib.request.urlopen(env["AUDIT_BASE_URL"] + "/api/health", timeout=1) as reply:
                        if reply.status == 200:
                            break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError("Audit server startup timeout")
            run = subprocess.run([env["AUDIT_NODE"], str(ROOT / "tools/audit/gh_browser.mjs")], cwd=ROOT,
                                 env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
            (OUT / "browser.txt").write_text(run.stdout + run.stderr, encoding="utf-8")
            (OUT / "browser-run.json").write_text(json.dumps({"reviewedProductCommit": sha,
                "pr2Head": "8f2e199dfb1da12e13932eff97f4a822580c99b3", "exitCode": run.returncode,
                "clock": "2026-12-17T09:00:00+09:00", "realOpenAiCalled": False}, indent=2), encoding="utf-8")
            print(run.stdout + run.stderr)
            return run.returncode
        finally:
            process.terminate()
            process.wait(timeout=20)


if __name__ == "__main__":
    raise SystemExit(main())
