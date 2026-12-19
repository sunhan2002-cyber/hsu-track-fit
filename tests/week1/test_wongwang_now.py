import io
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from pypdf import PdfReader, PdfWriter

from trackfit_pdf import EngineError, Limits, extract_pdf, validate_question
from trackfit_pdf.generation import generate_drafts
from trackfit_pdf.openai_adapter import create_model_call
from trackfit_pdf.source_probe import find_exact_evidence


class FakeResponse:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return io.BytesIO(json.dumps(self.body).encode())

    def __exit__(self, *args):
        pass


class NowTests(unittest.TestCase):
    def setUp(self):
        self.call = create_model_call(model="test-model", timeout_seconds=1,
                                      max_output_tokens=4096, max_input_tokens=20000,
                                      reasoning_effort="none", store=False)
        self.pages = [{"pageNumber": 1, "text": "stack"}]

    def test_adapter_payload_and_metadata(self):
        body = {"status": "completed", "id": "resp-1", "model": "test-model",
                "usage": {"input_tokens": 5, "output_tokens": 7},
                "output": [{"type": "message", "content": [{"type": "output_text", "text": "{}"}]}]}
        seen = []
        def fake(request, timeout):
            seen.append(json.loads(request.data))
            return FakeResponse(body)
        with patch.dict("os.environ", {"OPENAI_API_KEY": "test"}), patch(
                "trackfit_pdf.openai_adapter.urlopen", fake):
            result = self.call(self.pages, 1)
        self.assertEqual({"text": "{}", "usage": {"inputTokens": 5, "outputTokens": 7},
                          "requestId": "resp-1", "model": "test-model"}, result)
        self.assertFalse(seen[0]["store"])
        self.assertEqual({"effort": "none"}, seen[0]["reasoning"])
        self.assertNotIn("tools", seen[0])
        questions = seen[0]["text"]["format"]["schema"]["properties"]["questions"]
        self.assertEqual((1, 1), (questions["minItems"], questions["maxItems"]))
        options = questions["items"]["properties"]["options"]
        self.assertEqual((3, 3), (options["minItems"], options["maxItems"]))
        self.assertEqual(["a", "b", "c"], options["items"]["properties"]["optionId"]["enum"])

    def test_input_limit_blocks_before_network(self):
        call = create_model_call(model="m", timeout_seconds=1, max_output_tokens=1,
                                 max_input_tokens=20000)
        with patch.dict("os.environ", {"OPENAI_API_KEY": "test"}), patch(
                "trackfit_pdf.openai_adapter.urlopen", side_effect=AssertionError("network")):
            with self.assertRaises(EngineError) as raised:
                call([{"pageNumber": 1, "text": "가" * 21000}], 1)
        self.assertEqual("INPUT_TOO_LARGE", raised.exception.code)

    def test_failure_classification_and_no_retry(self):
        base = {"status": "completed", "output": []}
        cases = [(base, "MODEL_METADATA_MISSING"),
                 ({"status": "incomplete"}, "MODEL_INCOMPLETE"),
                 ({"status": "completed", "id": "r", "model": "m",
                   "usage": {"input_tokens": 1, "output_tokens": 1},
                   "output": [{"type": "message", "content": [{"type": "refusal"}]}]}, "MODEL_REFUSAL")]
        for body, expected in cases:
            attempts = []
            def fake(request, timeout):
                attempts.append(1)
                return FakeResponse(body)
            with patch.dict("os.environ", {"OPENAI_API_KEY": "test"}), patch(
                    "trackfit_pdf.openai_adapter.urlopen", fake):
                with self.assertRaises(EngineError) as raised:
                    self.call(self.pages, 1)
            self.assertEqual(expected, raised.exception.code)
            self.assertEqual(1, len(attempts))

        with patch.dict("os.environ", {"OPENAI_API_KEY": "test"}), patch(
                "trackfit_pdf.openai_adapter.urlopen", side_effect=TimeoutError()):
            with self.assertRaises(EngineError) as raised:
                self.call(self.pages, 1)
        self.assertEqual("MODEL_TIMEOUT", raised.exception.code)
        for status, expected in [(429, "MODEL_RATE_LIMIT"), (401, "MODEL_AUTH_ERROR")]:
            with patch.dict("os.environ", {"OPENAI_API_KEY": "test"}), patch(
                    "trackfit_pdf.openai_adapter.urlopen",
                    side_effect=HTTPError("url", status, "error", {}, None)):
                with self.assertRaises(EngineError) as raised:
                    self.call(self.pages, 1)
            self.assertEqual(expected, raised.exception.code)

    def test_exact_evidence_stays_in_document(self):
        document = {"documentId": "d", "pages": self.pages}
        self.assertEqual([{"documentId": "d", "pageNumber": 1, "quote": "stack"}],
                         find_exact_evidence(document, "stack"))
        self.assertEqual([], find_exact_evidence(document, "moon potatoes"))

    def test_generation_limits_five_pages_and_three_options(self):
        document = {"documentId": "d", "courseId": "c", "ownerId": "o",
                    "pages": [{"pageNumber": i, "text": "source"} for i in range(1, 7)]}
        with self.assertRaises(EngineError) as raised:
            generate_drafts(document, count=1,
                            model_call=lambda pages, count: self.fail("model called"))
        self.assertEqual("TOO_MANY_SOURCE_PAGES", raised.exception.code)
        document["pages"] = document["pages"][:1]
        question = {"documentId": "d", "courseId": "c", "ownerId": "o",
                    "objective": "x", "prompt": "x", "explanation": "x",
                    "options": [{"optionId": "a", "text": "a"}, {"optionId": "b", "text": "b"}],
                    "correctOptionId": "a", "sources": [{"pageNumber": 1, "quote": "source"}]}
        self.assertEqual(["OPTION_COUNT"], validate_question(question, document))

    def test_mixed_pdf_unknown_page_never_sent_or_cited(self):
        from pathlib import Path
        root = Path(__file__).resolve().parents[2]
        writer = PdfWriter()
        writer.append(PdfReader(root / "fixtures/week-01/pdf/structures.pdf"))
        writer.add_blank_page(width=612, height=792)
        output = io.BytesIO()
        writer.write(output)
        document = extract_pdf(output.getvalue(), document_id="d", course_id="c",
                               owner_id="o", limits=Limits(10 * 1024 * 1024, 30, 30))
        self.assertEqual(4, document["pageCount"])
        self.assertEqual("unknown", document["pages"][3]["extractionStatus"])
        sent = []
        def model(pages, count):
            sent.extend(pages)
            return json.dumps({"questions": []})
        with self.assertRaises(EngineError):
            generate_drafts(document, count=1, model_call=model)
        self.assertEqual([1, 2, 3], [p["pageNumber"] for p in sent])
        candidate = {"documentId": "d", "courseId": "c", "ownerId": "o",
                     "objective": "x", "prompt": "x", "explanation": "x",
                     "options": [{"optionId": "a", "text": "a"}, {"optionId": "b", "text": "b"},
                                 {"optionId": "c", "text": "c"}],
                     "correctOptionId": "a", "sources": [{"pageNumber": 4, "quote": "fake"}]}
        self.assertIn("SOURCE_QUOTE_NOT_FOUND", validate_question(candidate, document))


if __name__ == "__main__":
    unittest.main()
