"""Draft-question generation boundary; no HTTP, database or automatic approval."""

from __future__ import annotations

import json
from typing import Any, Callable

from .engine import EngineError, validate_question


MODEL_SCHEMA: dict[str, Any] = {
    "type": "object", "additionalProperties": False,
    "properties": {
        "questions": {"type": "array", "items": {
            "type": "object", "additionalProperties": False,
            "properties": {
                "objective": {"type": "string"}, "prompt": {"type": "string"},
                "options": {"type": "array", "minItems": 3, "maxItems": 3, "items": {
                    "type": "object", "additionalProperties": False,
                    "properties": {"optionId": {"type": "string", "enum": ["a", "b", "c"]}, "text": {"type": "string"}},
                    "required": ["optionId", "text"]}},
                "correctOptionId": {"type": "string", "enum": ["a", "b", "c"]},
                "explanation": {"type": "string"},
                "sources": {"type": "array", "minItems": 1, "items": {
                    "type": "object", "additionalProperties": False,
                    "properties": {"pageNumber": {"type": "integer"}, "quote": {"type": "string"}},
                    "required": ["pageNumber", "quote"]}},
            },
            "required": ["objective", "prompt", "options", "correctOptionId", "explanation", "sources"]}},
    }, "required": ["questions"]}


def generate_drafts(document: dict[str, Any], *, count: int,
                    model_call: Callable[[list[dict[str, Any]], int], str]) -> list[dict[str, Any]]:
    """Ask an injected model for document-specific drafts, then verify references.

    model_call receives numbered source pages and count and must return JSON.
    No default mock or fixture questions are substituted on model failure.
    """
    if not isinstance(count, int) or isinstance(count, bool) or count < 1 or count > 10:
        raise EngineError("INVALID_INPUT", "Question count must be between 1 and 10")
    pages = document.get("pages")
    if not isinstance(pages, list) or not any(
        isinstance(p, dict) and isinstance(p.get("text"), str) and p["text"].strip()
        for p in pages
    ):
        raise EngineError("NO_SOURCE_TEXT", "Document has no source text")
    source_pages = [p for p in pages if isinstance(p, dict) and isinstance(p.get("text"), str)
                    and p["text"].strip()]
    if len(pages) > 5:
        raise EngineError("TOO_MANY_SOURCE_PAGES", "Select at most five PDF pages")
    try:
        reply = model_call(source_pages, count)
        result = json.loads(reply["text"] if isinstance(reply, dict) else reply)
    except (ValueError, TypeError) as exc:
        raise EngineError("INVALID_MODEL_OUTPUT", "Model output is not valid JSON") from exc
    raw = result.get("questions") if isinstance(result, dict) else None
    if not isinstance(raw, list) or len(raw) != count:
        raise EngineError("INVALID_MODEL_OUTPUT", "Model output has the wrong question count")
    drafts = []
    for question in raw:
        if not isinstance(question, dict):
            raise EngineError("INVALID_MODEL_OUTPUT", "Question must be an object")
        candidate = {**question,
                     "documentId": document["documentId"],
                     "courseId": document["courseId"],
                     "ownerId": document["ownerId"],
                     "status": "draft"}
        errors = validate_question(candidate, document)
        if errors:
            raise EngineError("INVALID_MODEL_OUTPUT", "Question validation failed: " + ",".join(errors))
        drafts.append(candidate)
    return drafts
