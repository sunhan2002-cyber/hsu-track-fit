"""Capture independent checks against the combined week-one submission tree.

No real OpenAI requests. The server suite injects explicit fake model calls.
"""
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/week-01/integration-review-20261215/evidence"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, PYTHONUTF8="1", NO_COLOR="1", OPENAI_API_KEY="")
    commands = [
        ("planning", [sys.executable, "-m", "unittest", "discover", "-s", "tests/planning", "-v"], ROOT, 90),
        ("pdf-and-fixtures", [sys.executable, "-m", "unittest", "discover", "-s", "tests/week1", "-v"], ROOT, 90),
        ("server", [sys.executable, "-m", "unittest", "discover", "-s", "tests/server", "-t", ".", "-v"], ROOT, 300),
        ("frontend", [shutil.which("npm.cmd") or "npm", "run", "verify"], ROOT / "frontend", 120),
    ]
    results = []
    for name, command, cwd, timeout in commands:
        try:
            run = subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True,
                                 encoding="utf-8", errors="replace", timeout=timeout)
            log = run.stdout + run.stderr
            code = run.returncode
        except subprocess.TimeoutExpired as exc:
            log = f"TIMEOUT after {timeout}s\n" + str(exc.stdout or "") + str(exc.stderr or "")
            code = 124
        (OUT / f"{name}.txt").write_text(log, encoding="utf-8")
        results.append({"name": name, "command": command[1:], "cwd": cwd.relative_to(ROOT).as_posix(),
                        "exitCode": code, "log": f"{name}.txt"})
        print(json.dumps(results[-1]), flush=True)
    freeze = subprocess.run([sys.executable, "-m", "pip", "freeze"], capture_output=True, text=True)
    (OUT / "python-packages.txt").write_text(freeze.stdout, encoding="utf-8")
    report = {"clientDate": "2026-12-15", "reviewedCommit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
              "python": platform.python_version(), "platform": platform.platform(),
              "node": subprocess.check_output(["node", "--version"], text=True).strip(),
              "realOpenAiCalled": False, "results": results}
    (OUT / "checks.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return int(any(r["exitCode"] for r in results))


if __name__ == "__main__":
    raise SystemExit(main())
