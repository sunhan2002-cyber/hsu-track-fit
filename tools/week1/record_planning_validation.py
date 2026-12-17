"""Capture actual SH domain execution and content hashes; fails on any failed check."""
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/week-01/submissions/sunhan/v2/planning-evidence"
NOW = "2026-12-15T09:00:00+09:00"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    commands = [
        ("unit-tests.txt", ["-m", "unittest", "discover", "-s", "tests/planning", "-v"]),
        ("fixture-regression.txt", ["-m", "unittest", "discover", "-s", "tests/week1", "-v"]),
        ("scenario.json", ["-m", "domain.planning", "--now", NOW]),
        ("seed-export.json", ["-m", "domain.planning", "--now", NOW, "--export-seed"]),
    ]
    results = []
    for filename, args in commands:
        proc = subprocess.run([sys.executable, "-X", "utf8", *args], cwd=ROOT,
                              capture_output=True, text=True, encoding="utf-8")
        (OUT / filename).write_text(proc.stdout + proc.stderr, encoding="utf-8")
        results.append({"command": "python -X utf8 " + " ".join(args), "exitCode": proc.returncode, "evidence": filename})
        if proc.returncode:
            print(proc.stdout + proc.stderr)
            raise SystemExit(proc.returncode)
    scenario = json.loads((OUT / "scenario.json").read_text(encoding="utf-8"))
    assert scenario["baseline"]["checks"]["credits"]["plannedCredits"] == 6
    assert scenario["removed"]["checks"]["credits"]["plannedCredits"] == 3
    assert scenario["removed"]["checks"]["issues"][0]["code"] == "REQUIRED_COURSE_MISSING"
    assert not scenario["restored"]["checks"]["issues"]
    files = sorted([*ROOT.glob("domain/**/*.py"), *ROOT.glob("tests/planning/*.py"),
                    ROOT / "data/academic/demo-v1.json", ROOT / "fixtures/week-01/seed.json",
                    Path(__file__).resolve()])
    hashes = {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    report = {"clientDate": "2026-12-15", "python": platform.python_version(), "fixedScenarioClock": NOW,
              "scope": "local domain and fixture regression only; no HTTP/UI/DB/deployment verification",
              "commands": results, "sha256": hashes}
    (OUT / "run.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"commandsPassed": len(results), "scenarioAssertions": 4, "evidence": str(OUT)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
