"""No-network integration contract probes and source inventory."""
from io import BytesIO
import inspect
import json
import os
from pathlib import Path
import subprocess
import sys
from unittest.mock import patch
from urllib.error import HTTPError

from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from server.config import POLICY
from server.engine_tasks import adapter_options, adapter_supports_policy
from trackfit_pdf import EngineError, Limits, extract_pdf, validate_question
from trackfit_pdf.openai_adapter import create_model_call

OUT = ROOT / "docs/week-01/integration-review-20261215/evidence"


def main():
    reviewed_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    payloads = []
    response = {"status": "completed", "id": "resp_audit_mock", "model": POLICY["openai"]["model"],
                "usage": {"input_tokens": 100, "output_tokens": 50},
                "output": [{"type": "message", "content": [{"type": "output_text", "text": "{\"questions\":[]}"}]}]}

    def fake_response(request, **kwargs):
        payloads.append(json.loads(request.data))
        return BytesIO(json.dumps(response).encode())

    call = create_model_call(model=POLICY["openai"]["model"], timeout_seconds=1, max_output_tokens=100)
    with patch.dict(os.environ, {"OPENAI_API_KEY": "audit-placeholder-not-a-real-key"}), patch("trackfit_pdf.openai_adapter.urlopen", fake_response):
        reply = call([{"pageNumber": 1, "text": "synthetic audit source"}], 3)
    payload = payloads[0]
    checks = [
        {"id": "ADAPTER-SIGNATURE", "passed": adapter_supports_policy(create_model_call, POLICY["openai"]),
         "expectedParameters": sorted(adapter_options(POLICY["openai"])), "actualParameters": sorted(inspect.signature(create_model_call).parameters)},
        {"id": "ADAPTER-STORE", "passed": payload.get("store") is False, "actualStore": payload.get("store"), "expectedStore": False},
        {"id": "ADAPTER-REASONING", "passed": payload.get("reasoning", {}).get("effort") == "none", "actualReasoning": payload.get("reasoning"), "expectedEffort": "none"},
        {"id": "ADAPTER-METADATA", "passed": isinstance(reply, dict) and all(k in reply for k in ("usage", "requestId", "model", "text")),
         "actualReturnType": type(reply).__name__, "expected": "text + usage + requestId + model"},
    ]
    codes = {}
    for status in (400, 401, 404, 429, 500):
        with patch.dict(os.environ, {"OPENAI_API_KEY": "audit-placeholder-not-a-real-key"}), patch(
            "trackfit_pdf.openai_adapter.urlopen", side_effect=HTTPError("https://api.openai.com/v1/responses", status, "audit", {}, None)):
            try:
                call([{"pageNumber": 1, "text": "synthetic audit source"}], 3)
            except EngineError as error:
                codes[str(status)] = error.code
    writer = PdfWriter()
    for filename in ("structures.pdf", "invalid/scan-only.pdf"):
        reader = PdfReader(ROOT / "fixtures/week-01/pdf" / filename)
        for page in reader.pages:
            writer.add_page(page)
    mixed = BytesIO()
    writer.write(mixed)
    document = extract_pdf(mixed.getvalue(), document_id="AUDIT-MIXED", course_id="AUDIT-COURSE", owner_id="AUDIT-OWNER",
                           limits=Limits(10485760, 30, 30))
    lines = [line.strip() for line in document["pages"][0]["text"].splitlines() if line.strip()]
    index = next(i for i, line in enumerate(lines) if "LIFO" in line)
    base = {"documentId": document["documentId"], "courseId": document["courseId"], "ownerId": document["ownerId"],
            "objective": "audit", "prompt": "audit", "explanation": "audit", "correctOptionId": "a",
            "options": [{"optionId": c, "text": c} for c in "abc"]}
    quotes = {}
    for label, separator in (("exact_newline", "\n"), ("space_instead_of_newline", " ")):
        quotes[label] = validate_question({**base, "sources": [{"pageNumber": 1, "quote": lines[index] + separator + lines[index + 1]}]}, document)
    pages = {}
    for file in sorted((ROOT / "frontend/src/pages").glob("*.tsx")):
        text = file.read_text(encoding="utf-8")
        if "<PlaceholderPage" in text:
            pages[file.name] = "placeholder"
    report = {"reviewedCommit": reviewed_sha,
              "realOpenAiCalled": False, "checks": checks, "failedContractChecks": sum(not c["passed"] for c in checks),
              "mockedHttpErrorCodes": codes,
              "mixedPdf": {"pageCount": document["pageCount"], "emptyTextPages": [p["pageNumber"] for p in document["pages"] if not p["text"].strip()],
                           "pageRecordKeys": sorted(document["pages"][-1]), "documentKeys": sorted(document)},
              "quoteStrictness": {"observation": "Exact quoting is intentional; do not silently weaken provenance checks", "outputs": quotes},
              "placeholderPages": pages}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "contract-probes.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(any(not c["passed"] for c in checks))


if __name__ == "__main__":
    raise SystemExit(main())
