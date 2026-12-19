"""Extract source pages and validate AI draft questions against those pages.

This module has no network or database side effects. The calling server must
authenticate the owner and persist documents/questions under its own IDs.
"""

from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO
from time import monotonic
from typing import Any

from pypdf import PdfReader
from pypdf.errors import PdfReadError


@dataclass(frozen=True)
class Limits:
    max_bytes: int
    max_pages: int
    timeout_seconds: float

    def __post_init__(self) -> None:
        if self.max_bytes < 1 or self.max_pages < 1 or self.timeout_seconds <= 0:
            raise ValueError("Limits must be positive")


class EngineError(Exception):
    def __init__(self, code: str, message: str):
        self.code = code
        super().__init__(message)


def _id(value: str, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise EngineError("INVALID_INPUT", f"{name} is required")
    return value


def extract_pdf(
    data: bytes, *, document_id: str, course_id: str, owner_id: str, limits: Limits
) -> dict[str, Any]:
    """Extract ordered 1-based pages; preserve blank pages and typed failures.

    The caller supplies its approved limits. A deadline is checked between
    pages; a hard process timeout must also be enforced by the server worker.
    """
    for name, value in (("documentId", document_id), ("courseId", course_id), ("ownerId", owner_id)):
        _id(value, name)
    if not isinstance(data, bytes):
        raise EngineError("INVALID_INPUT", "PDF bytes are required")
    if not data:
        raise EngineError("EMPTY_FILE", "File is empty")
    if len(data) > limits.max_bytes:
        raise EngineError("FILE_TOO_LARGE", "File exceeds the configured byte limit")
    if not data.lstrip().startswith(b"%PDF-"):
        raise EngineError("NOT_PDF", "File content is not a PDF")

    deadline = monotonic() + limits.timeout_seconds
    try:
        reader = PdfReader(BytesIO(data), strict=True)
        if reader.is_encrypted:
            raise EngineError("ENCRYPTED_PDF", "Encrypted PDF is unsupported")
        page_count = len(reader.pages)
        if page_count > limits.max_pages:
            raise EngineError("TOO_MANY_PAGES", "PDF exceeds the configured page limit")
        if page_count == 0:
            raise EngineError("EMPTY_PDF", "PDF has no pages")
        pages = []
        has_text = False
        has_images = False
        for number, page in enumerate(reader.pages, 1):
            if monotonic() >= deadline:
                raise EngineError("TIMEOUT", "PDF extraction timed out")
            content = page.extract_text() or ""
            # Empty extracted text cannot distinguish a blank page from an
            # image-only page reliably. Keep the existing fields intact.
            pages.append({"pageNumber": number, "text": content,
                          "extractionStatus": "extracted" if content.strip() else "unknown"})
            has_text |= bool(content.strip())
            has_images |= bool(page.images)
        if not has_text:
            code = "OCR_REQUIRED" if has_images else "EMPTY_TEXT"
            raise EngineError(code, "No extractable text was found")
        return {
            "documentId": document_id,
            "courseId": course_id,
            "ownerId": owner_id,
            "pages": pages,
            "pageCount": page_count,
        }
    except EngineError:
        raise
    except (PdfReadError, ValueError, KeyError, TypeError, OSError) as exc:
        raise EngineError("DAMAGED_PDF", "PDF could not be read") from exc


def validate_question(candidate: dict[str, Any], document: dict[str, Any]) -> list[str]:
    """Return machine-readable draft errors. Passing does not prove factual correctness."""
    errors: list[str] = []
    if not isinstance(candidate, dict) or not isinstance(document, dict):
        return ["INVALID_SCHEMA"]
    for field in ("documentId", "courseId", "ownerId"):
        if candidate.get(field) != document.get(field) or not candidate.get(field):
            errors.append(f"{field.upper()}_MISMATCH")
    if not isinstance(candidate.get("objective"), str) or not candidate["objective"].strip():
        errors.append("MISSING_OBJECTIVE")
    if not isinstance(candidate.get("prompt"), str) or not candidate["prompt"].strip():
        errors.append("MISSING_PROMPT")
    if not isinstance(candidate.get("explanation"), str) or not candidate["explanation"].strip():
        errors.append("MISSING_EXPLANATION")
    options = candidate.get("options")
    if not isinstance(options, list):
        errors.append("INVALID_OPTIONS")
    else:
        if len(options) != 3:
            errors.append("OPTION_COUNT")
        ids = [o.get("optionId") for o in options if isinstance(o, dict)]
        texts = [o.get("text") for o in options if isinstance(o, dict)]
        if len(ids) != len(options) or any(not isinstance(x, str) or not x.strip() for x in ids + texts):
            errors.append("INVALID_OPTIONS")
        elif len(set(ids)) != len(ids) or len({x.strip() for x in texts}) != len(texts):
            errors.append("DUPLICATE_OPTIONS")
        if candidate.get("correctOptionId") not in ids:
            errors.append("MISSING_CORRECT_OPTION")
    pages = document.get("pages")
    page_map = {p.get("pageNumber"): p.get("text") for p in pages if isinstance(p, dict)} if isinstance(pages, list) else {}
    sources = candidate.get("sources")
    if not isinstance(sources, list) or not sources:
        errors.append("MISSING_SOURCE")
    else:
        for source in sources:
            if not isinstance(source, dict):
                errors.append("INVALID_SOURCE")
                continue
            number, quote = source.get("pageNumber"), source.get("quote")
            if not isinstance(number, int) or isinstance(number, bool) or number not in page_map:
                errors.append("INVALID_SOURCE_PAGE")
            elif (not isinstance(page_map[number], str) or not page_map[number].strip()
                  or not isinstance(quote, str) or not quote.strip()
                  or quote not in page_map[number]):
                errors.append("SOURCE_QUOTE_NOT_FOUND")
    return list(dict.fromkeys(errors))
