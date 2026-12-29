"""Deterministic course recommendation boundary, without persistence or paid calls."""
from .engine import ObjectiveIndex, recommend, explain

__all__ = ["ObjectiveIndex", "recommend", "explain"]
