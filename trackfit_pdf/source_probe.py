"""Cost-free exact-phrase evidence probe, not a generated answer or OCR engine."""

from __future__ import annotations

from typing import Any


def find_exact_evidence(document: dict[str, Any], phrase: str) -> list[dict[str, Any]]:
    if not isinstance(phrase, str) or not phrase.strip():
        return []
    matches = []
    for page in document.get("pages", []):
        if isinstance(page, dict) and isinstance(page.get("text"), str) and phrase in page["text"]:
            matches.append({"documentId": document["documentId"],
                            "pageNumber": page["pageNumber"], "quote": phrase})
    return matches
