"""Run three repeatable, synthetic Week 2 graduation scenarios."""

import json
from pathlib import Path

from domain.planning.graduation import evaluate_graduation, load_rules


def main():
    root = Path(__file__).resolve().parents[2]
    fixture = root / "fixtures" / "week-02" / "sunhan-graduation.json"
    case = json.loads(fixture.read_text(encoding="utf-8"))
    profile = case.pop("profile")
    rules = load_rules("demo")
    input_only = {**case, "plans": []}
    before = evaluate_graduation(profile, rules, **input_only)
    planned = evaluate_graduation(profile, rules, **case)
    exception = evaluate_graduation(
        {**profile, "exceptionStatus": None}, rules, **input_only
    )
    assert before["missingRequirements"][0]["courseCode"] == "SYN-BASIC-01"
    assert planned["missingRequirements"] == []
    assert exception["status"] == "needs_review"
    print(json.dumps({"source": "synthetic", "beforePlan": before, "withPlan": planned,
                      "unresolvedException": exception}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
