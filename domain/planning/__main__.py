"""Run: python -m domain.planning --now 2026-12-15T09:00:00+09:00"""
import argparse
from copy import deepcopy
import json
from pathlib import Path
from . import build_seed, evaluate_roadmap


def main():
    parser = argparse.ArgumentParser(description="Track fit planning domain scenario (not HTTP/UI E2E)")
    parser.add_argument("--now", required=True, help="explicit timezone-aware ISO instant")
    parser.add_argument("--export-seed", action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    bundle = build_seed(json.loads((root / "fixtures/week-01/seed.json").read_text(encoding="utf-8")),
                        json.loads((root / "data/academic/demo-v1.json").read_text(encoding="utf-8")))
    if args.export_seed:
        output = bundle
    else:
        profile, plan = bundle["students"][0], bundle["roadmaps"][0]
        def evaluate(p):
            return evaluate_roadmap(profile, p, bundle, now=args.now, remaining_terms=3,
                                    point_records=[{"recordId": "SYN-POINT-01", "points": 200, "status": "approved"}])
        removed = deepcopy(plan)
        removed["items"] = removed["items"][1:]
        removed["version"] += 1
        restored = deepcopy(plan)
        restored["version"] += 2
        output = {"isSynthetic": True, "executionScope": "local_domain_only", "baseline": evaluate(plan),
                  "removed": evaluate(removed), "restored": evaluate(restored)}
    print(json.dumps(output, ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
