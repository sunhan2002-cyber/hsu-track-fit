"""Independent acceptance probes for existing planning code; does not fix it.

Run from the repository root. Exit 1 means at least one acceptance probe failed,
even when the pre-existing test suite passes. Evidence never overwrites the
original implementation evidence.
"""
from copy import deepcopy
import argparse
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from domain.planning import (PlanningError, build_seed, evaluate_roadmap,
                            validate_dataset, rank_actions)

NOW = "2026-12-15T09:00:00+09:00"


def data():
    return build_seed(json.loads((ROOT / "fixtures/week-01/seed.json").read_text(encoding="utf-8")),
                      json.loads((ROOT / "data/academic/demo-v1.json").read_text(encoding="utf-8")))


def result(bundle, **kwargs):
    return evaluate_roadmap(bundle["students"][0], bundle["roadmaps"][0], bundle, now=NOW, **kwargs)


def main():
    parser = argparse.ArgumentParser(description="Reproduce planning acceptance probes")
    parser.add_argument("--phase", choices=("recheck", "fix"), default="recheck",
                        help="fix writes separate evidence, preserving the original failed audit")
    options = parser.parse_args()
    OUT = ROOT / f"docs/week-01/submissions/sunhan/v2/{options.phase}-evidence"
    OUT.mkdir(parents=True, exist_ok=True)
    suites = []
    for name, args in (
        ("domain-tests.txt", ["-m", "unittest", "discover", "-s", "tests/planning", "-v"]),
        ("fixture-tests.txt", ["-m", "unittest", "discover", "-s", "tests/week1", "-v"]),
        ("scenario.json", ["-m", "domain.planning", "--now", NOW]),
    ):
        run = subprocess.run([sys.executable, "-X", "utf8", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
        (OUT / name).write_text(run.stdout + run.stderr, encoding="utf-8")
        suites.append({"command": "python -X utf8 " + " ".join(args), "exitCode": run.returncode, "evidence": name})
    probes = []

    def probe(probe_id, expected, call, accepts):
        try:
            actual = call()
        except Exception as exc:
            actual = {"exception": type(exc).__name__, "code": getattr(exc, "code", None)}
        passed = accepts(actual)
        probes.append({"id": probe_id, "expected": expected, "actual": actual, "passed": passed})

    bundle = data()
    rule = deepcopy(bundle["rules"][2])
    rule.update(ruleId="UNCONFIRMED-TARGET", sourceStatus="needs_review")
    rule["parameters"]["targetPoints"] = 1000
    bundle["rules"].append(rule)
    probe("RV01", "800 known + 1000 unconfirmed target: needs_review, not target_met",
          lambda: result(bundle, remaining_terms=3, point_records=[{"recordId": "P1", "points": 800, "status": "approved"}])["progress"],
          lambda x: x.get("status") == "needs_review")

    bundle2 = data()
    bundle2["calendar"][0]["courseId"] = "MISSING-COURSE"
    probe("RV02", "calendar courseId missing from courses: PlanningError UNKNOWN_COURSE",
          lambda: {"accepted": validate_dataset(bundle2) is bundle2},
          lambda x: x.get("exception") == "PlanningError" and x.get("code") == "UNKNOWN_COURSE")

    bundle3 = data()
    bundle3["courses"][0]["sourceStatus"] = []
    probe("RV03", "array sourceStatus: PlanningError INVALID_INPUT, not TypeError",
          lambda: {"accepted": validate_dataset(bundle3) is bundle3},
          lambda x: x.get("exception") == "PlanningError" and x.get("code") == "INVALID_INPUT")

    probe("RV04", "point_records={} and learning_actions={}: PlanningError INVALID_INPUT",
          lambda: {"accepted": bool(result(data(), point_records={}, learning_actions={}))},
          lambda x: x.get("exception") == "PlanningError" and x.get("code") == "INVALID_INPUT")

    actions = [
        {"actionId": "EARLIER", "kind": "deadline", "reason": "test", "sourceStatus": "synthetic", "dueAt": "2026-12-24T01:00:00+14:00"},
        {"actionId": "LATER", "kind": "deadline", "reason": "test", "sourceStatus": "synthetic", "dueAt": "2026-12-23T23:00:00-12:00"},
    ]
    probe("RV05", "laterActions sorted by actual instant: EARLIER then LATER",
          lambda: {"ids": [a["actionId"] for a in rank_actions(now=NOW, actions=actions)["laterActions"]]},
          lambda x: x.get("ids") == ["EARLIER", "LATER"])

    checked_files = [*ROOT.glob("domain/**/*.py"), *ROOT.glob("tests/planning/*.py"),
                     ROOT / "fixtures/week-01/seed.json", ROOT / "data/academic/demo-v1.json",
                     Path(__file__).resolve()]
    output = {"reviewedCommit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
              "clientDate": "2026-12-15", "python": platform.python_version(),
              "phase": options.phase,
              "uncommittedCodeChanges": bool(subprocess.check_output(
                  ["git", "status", "--porcelain", "--", "domain", "tests/planning", "tools/week1/recheck_planning.py"], cwd=ROOT, text=True).strip()),
              "sha256": {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(checked_files)},
              "fixedScenarioClock": NOW, "suites": suites, "acceptanceProbes": probes,
              "failedProbes": sum(not p["passed"] for p in probes),
              "scope": "local recheck only; no production changes, DB/HTTP/UI/deployment execution"}
    (OUT / "results.json").write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"suiteExitCodes": [s["exitCode"] for s in suites], "failedAcceptanceProbes": output["failedProbes"]}))
    return int(output["failedProbes"] > 0 or any(s["exitCode"] for s in suites))


if __name__ == "__main__":
    raise SystemExit(main())
