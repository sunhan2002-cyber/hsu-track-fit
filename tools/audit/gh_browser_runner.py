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
OUT = ROOT / "docs/week-01/jg-gh-recheck-20261218/evidence"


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
            smoke_command = [sys.executable, "tools/server/smoke.py", env["AUDIT_BASE_URL"], "--state", str(Path(folder) / "smoke-state.json")]
            with (OUT / "smoke-first.txt").open("w", encoding="utf-8") as smoke_log:
                subprocess.run(smoke_command, cwd=ROOT, env=env, stdout=smoke_log, stderr=subprocess.STDOUT, check=True, timeout=60)
            with (OUT / "browser.txt").open("w", encoding="utf-8") as browser_log:
                run = subprocess.Popen([env["AUDIT_NODE"], str(ROOT / "tools/audit/gh_browser.mjs")], cwd=ROOT,
                                       env=env, stdout=browser_log, stderr=subprocess.STDOUT)
                deadline = time.monotonic() + 360
                try:
                    while run.poll() is None:
                        if time.monotonic() > deadline:
                            raise RuntimeError("Browser audit timeout")
                        request = Path(folder) / "restart.request"
                        if request.exists() and not (Path(folder) / "restart.done").exists():
                            process.terminate()
                            process.wait(timeout=20)
                            process = subprocess.Popen([sys.executable, "-m", "uvicorn", "tools.audit.gh_fixture:app", "--host", "127.0.0.1", "--port", str(port)], cwd=ROOT, env=env, stdout=log, stderr=log)
                            for _ in range(100):
                                try:
                                    with urllib.request.urlopen(env["AUDIT_BASE_URL"] + "/api/health", timeout=1) as reply:
                                        if reply.status == 200:
                                            break
                                except OSError:
                                    time.sleep(.1)
                            else:
                                raise RuntimeError("Restart health timeout")
                            with (OUT / "smoke-after-restart.txt").open("w", encoding="utf-8") as smoke_log:
                                subprocess.run(smoke_command, cwd=ROOT, env=env, stdout=smoke_log, stderr=subprocess.STDOUT, check=True, timeout=60)
                            (Path(folder) / "restart.done").write_text("actual uvicorn restarted", encoding="utf-8")
                        time.sleep(.1)
                finally:
                    if run.poll() is None:
                        run.terminate()
                        run.wait(timeout=20)
            (OUT / "browser-run.json").write_text(json.dumps({"reviewedProductCommit": sha,
                "pr2Head": "52a7cb878b9d5328937077de291a22214004a4e5", "exitCode": run.returncode,
                "clock": "2026-12-17T09:00:00+09:00", "realOpenAiCalled": False}, indent=2), encoding="utf-8")
            print((OUT / "browser.txt").read_text(encoding="utf-8"))
            return run.returncode
        finally:
            process.terminate()
            process.wait(timeout=20)


if __name__ == "__main__":
    raise SystemExit(main())
