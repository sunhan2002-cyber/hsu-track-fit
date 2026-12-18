"""Capture server/domain regression against the fixed PR4+server audit tree."""
import json
import os
from pathlib import Path
import platform
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/week-01/wooyoung-recheck-20261218/evidence"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, PYTHONUTF8="1", OPENAI_API_KEY="")
    results = []
    for name, args in (("planning", ["-m", "unittest", "discover", "-s", "tests/planning", "-v"]),
                       ("pdf-fixtures", ["-m", "unittest", "discover", "-s", "tests/week1", "-v"]),
                       ("server", ["-m", "unittest", "discover", "-s", "tests/server", "-t", ".", "-v"])):
        run = subprocess.run([sys.executable, *args], cwd=ROOT, env=env, capture_output=True,
                             text=True, encoding="utf-8", errors="replace", timeout=240)
        (OUT / f"{name}.txt").write_text(run.stdout + run.stderr, encoding="utf-8")
        results.append({"name": name, "command": ["python", *args], "exitCode": run.returncode})
        print(json.dumps(results[-1]), flush=True)
    result = {"reviewedProductCommit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
              "clientDate": "2026-12-18", "python": platform.python_version(), "results": results,
              "realOpenAiCalled": False, "serverModelMode": "explicit fake; actual SQLite/PDF spawn workers"}
    (OUT / "regression.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return int(any(r["exitCode"] for r in results))


if __name__ == "__main__":
    raise SystemExit(main())
