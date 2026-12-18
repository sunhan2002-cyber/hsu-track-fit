import json
import unittest
from pathlib import Path

from trackfit_pdf import EngineError, Limits, extract_pdf, validate_question
from trackfit_pdf.generation import generate_drafts
from trackfit_pdf.openai_adapter import create_model_call


ROOT = Path(__file__).resolve().parents[2]
LIMITS = Limits(max_bytes=10 * 1024 * 1024, max_pages=30, timeout_seconds=30)


class PdfEngineTests(unittest.TestCase):
    def extract(self, name):
        return extract_pdf((ROOT / "fixtures/week-01/pdf" / name).read_bytes(),
                           document_id="DOC-1", course_id="COURSE-1", owner_id="OWNER-1", limits=LIMITS)

    def test_two_real_pdfs_have_ordered_pages_and_quotes(self):
        for name, expected in (("structures.pdf", "structures-pages.json"),
                               ("testing.pdf", "testing-pages.json")):
            with self.subTest(name=name):
                document = self.extract(name)
                reference = json.loads((ROOT / "fixtures/week-01/expected" / expected).read_text(encoding="utf-8"))
                self.assertEqual([1, 2, 3], [p["pageNumber"] for p in document["pages"]])
                for actual, known in zip(document["pages"], reference):
                    self.assertIn(known["quote"], actual["text"])

    def test_invalid_fixtures(self):
        cases = {"empty.pdf": "EMPTY_FILE", "not-a-pdf.pdf": "NOT_PDF",
                 "damaged.pdf": "DAMAGED_PDF", "encrypted.pdf": "ENCRYPTED_PDF",
                 "blank-page.pdf": "EMPTY_TEXT", "scan-only.pdf": "OCR_REQUIRED",
                 "31-pages.pdf": "TOO_MANY_PAGES"}
        for filename, code in cases.items():
            with self.subTest(filename=filename):
                with self.assertRaises(EngineError) as raised:
                    self.extract("invalid/" + filename)
                self.assertEqual(code, raised.exception.code)

    def test_byte_limit(self):
        data = (ROOT / "fixtures/week-01/pdf/structures.pdf").read_bytes()
        with self.assertRaises(EngineError) as raised:
            extract_pdf(data, document_id="D", course_id="C", owner_id="O",
                        limits=Limits(len(data) - 1, 30, 30))
        self.assertEqual("FILE_TOO_LARGE", raised.exception.code)

    def test_question_source_and_identity(self):
        document = self.extract("structures.pdf")
        question = {"documentId": "DOC-1", "courseId": "COURSE-1", "ownerId": "OWNER-1",
                    "objective": "스택 이해", "prompt": "스택은 무엇인가?",
                    "options": [{"optionId": "a", "text": "LIFO"}, {"optionId": "b", "text": "FIFO"},
                                {"optionId": "c", "text": "무작위"}],
                    "correctOptionId": "a", "explanation": "나중에 넣은 항목을 먼저 꺼낸다.",
                    "sources": [{"pageNumber": 1, "quote": "스택은 나중에 넣은 항목을 먼저 꺼내는 LIFO 구조다."}]}
        self.assertEqual([], validate_question(question, document))
        question["sources"] = [{"pageNumber": 2, "quote": "스택은 나중에 넣은 항목을 먼저 꺼내는 LIFO 구조다."}]
        question["correctOptionId"] = "missing"
        question["ownerId"] = "OTHER"
        self.assertEqual({"OWNERID_MISMATCH", "MISSING_CORRECT_OPTION", "SOURCE_QUOTE_NOT_FOUND"},
                         set(validate_question(question, document)))

    def test_generation_uses_model_output_and_keeps_draft(self):
        document = self.extract("structures.pdf")
        answer = {"questions": [{"objective": "스택 이해", "prompt": "첫 제거 항목은?",
                 "options": [{"optionId": "a", "text": "C"}, {"optionId": "b", "text": "A"},
                             {"optionId": "c", "text": "B"}],
                 "correctOptionId": "a", "explanation": "LIFO", "sources": [
                     {"pageNumber": 1, "quote": "스택은 나중에 넣은 항목을 먼저 꺼내는 LIFO 구조다."}]}]}
        drafts = generate_drafts(document, count=1,
                                 model_call=lambda pages, count: json.dumps(answer))
        self.assertEqual("draft", drafts[0]["status"])
        self.assertEqual("DOC-1", drafts[0]["documentId"])
        answer["questions"][0]["sources"][0]["quote"] = "없는 근거"
        with self.assertRaises(EngineError) as raised:
            generate_drafts(document, count=1, model_call=lambda pages, count: json.dumps(answer))
        self.assertEqual("INVALID_MODEL_OUTPUT", raised.exception.code)

    def test_missing_key_fails_without_model_request(self):
        from unittest.mock import patch
        with patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(EngineError) as raised:
                create_model_call(model="approved-model", timeout_seconds=10,
                                  max_output_tokens=100)([{"pageNumber": 1, "text": "x"}], 1)
        self.assertEqual("API_KEY_MISSING", raised.exception.code)


if __name__ == "__main__":
    unittest.main()
