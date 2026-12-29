"""Run three repeatable, synthetic Week 2 graduation scenarios."""

import json
from pathlib import Path

from domain.planning.graduation import evaluate_student_graduation


def main():
    root = Path(__file__).resolve().parents[2]
    fixture = root / "fixtures" / "week-02" / "sunhan-graduation.json"
    case = json.loads(fixture.read_text(encoding="utf-8"))
    profile = case.pop("profile")
    input_only = {**case, "plans": []}
    before = evaluate_student_graduation(profile, synthetic=True, **input_only)
    planned = evaluate_student_graduation(profile, synthetic=True, **case)
    exception = evaluate_student_graduation(
        {**profile, "exceptionStatus": None}, synthetic=True, **input_only
    )
    assert before["missingRequirements"][0]["courseCode"] == "SYN-BASIC-01"
    assert planned["missingRequirements"] == []
    assert exception["status"] == "needs_review"
    official_profile = {
        "cohortYear": 2025, "programPath": "regular_dual", "admissionType": "freshman",
        "primaryTrackCode": "V021", "secondaryTrackCode": "Y040", "exceptionStatus": "standard",
        "graduationMonth": 202802,
    }
    reviewed = evaluate_student_graduation(official_profile, **case)
    areas = {item["areaId"]: item for item in reviewed["areas"]}
    assert areas["cseIndustry"]["remaining"] == 1
    assert areas["securityIndustry"]["remaining"] == 1
    assert areas["majorRequired1"]["minimum"] == 15
    print(json.dumps({"source": "synthetic", "beforePlan": before, "withPlan": planned,
                      "unresolvedException": exception, "officialRulesWithSyntheticRecords": reviewed},
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
