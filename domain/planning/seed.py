"""Fixture adapter. The backend supplies transactional upsert, not this module."""
from copy import deepcopy
from .engine import validate_dataset, require


def build_seed(fixture, academic):
    require(fixture.get("isSynthetic") is True, "only explicitly synthetic fixture accepted")
    data = {key: deepcopy(fixture[key]) for key in ("students", "courses", "roadmaps")}
    for key in ("rules", "calendar"):
        data[key] = deepcopy(academic.get(key, []))
    validate_dataset(data)
    return {"schemaVersion": "planning-seed-1", "isSynthetic": True, **data}


def apply_seed(bundle, upsert):
    """Call inside backend transaction; upsert(table, id_field, row) must be idempotent.

    Does not create sessions/documents/questions/attempts, or assume a DB product.
    Any exception propagates so the caller can roll back its transaction.
    """
    require(bundle.get("schemaVersion") == "planning-seed-1" and bundle.get("isSynthetic") is True, "invalid seed header")
    validate_dataset(bundle)
    counts = {}
    for table, key in (("students", "studentId"), ("courses", "courseId"), ("roadmaps", "roadmapId"), ("rules", "ruleId"), ("calendar", "actionId")):
        for row in bundle[table]:
            upsert(table, key, deepcopy(row))
        counts[table] = len(bundle[table])
    return counts
