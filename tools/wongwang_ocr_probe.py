"""Optional local OCR experiment; never promotes OCR text to trusted product evidence."""

import json
from pathlib import Path

import pymupdf
from rapidocr_onnxruntime import RapidOCR


ROOT = Path(__file__).resolve().parents[1]
PDF = ROOT / "fixtures/week-01/pdf/invalid/scan-only.pdf"


def main():
    reader = pymupdf.open(PDF)
    ocr = RapidOCR()
    results = []
    for index, page in enumerate(reader, 1):
        variants = []
        for scale in (2, 3):
            image = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale)).tobytes("png")
            lines, _ = ocr(image)
            variants.append({"scale": scale, "lines": [
                {"text": item[1], "score": round(float(item[2]), 3)}
                for item in (lines or [])]})
        results.append({"pageNumber": index, "embeddedTextLength": len(page.get_text()),
                        "variants": variants})
    print(json.dumps({"document": str(PDF.relative_to(ROOT)), "pages": results},
                     ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
