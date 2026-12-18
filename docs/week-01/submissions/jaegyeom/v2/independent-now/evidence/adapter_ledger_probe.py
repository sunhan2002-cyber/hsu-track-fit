"""원광 어댑터의 응답을 재겸 원장에 그대로 넣어 본다. urlopen만 가짜이고 네트워크는 쓰지 않는다.

재겸 서버와 원광 엔진이 함께 있는 트리의 루트에서: PYTHONPATH=. python <이 파일>
"""
import io
import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch
from server import db, engine_tasks, ledger
from server.config import POLICY
from server.errors import ApiError
from tests.server import fakes
from trackfit_pdf.openai_adapter import create_model_call
os.environ["OPENAI_API_KEY"] = "fake"
pages = [{"pageNumber": 1, "text": "a\nb\nc\n근거 문장\n"}]
body = {"status": "completed", "id": "resp_x", "model": POLICY["openai"]["model"],
        "usage": {"input_tokens": 1000, "output_tokens": 1000},
        "output": [{"type": "message", "content": [{"type": "output_text", "text": fakes.questions(pages, 3)}]}]}
print("adapter ready:", engine_tasks.adapter_supports_policy(create_model_call, POLICY["openai"]))
document = {"documentId": "d", "courseId": "c", "ownerId": "o", "pages": pages}
with patch("trackfit_pdf.openai_adapter.urlopen", lambda *a, **k: io.BytesIO(json.dumps(body).encode())):
    out = engine_tasks.generate(document, POLICY["openai"], create_model_call)
print("generate:", {k: out.get(k) for k in ("sent", "reply", "error")}, "drafts", len(out.get("drafts", [])))
path = Path(tempfile.mkdtemp()) / "x.sqlite3"
db.migrate(path)
now = datetime(2026, 12, 18, tzinfo=timezone.utc)
with db.opened(path) as conn:
    with db.transaction(conn):
        ledger.reserve(conn, POLICY, "job1", "o", now)
    ledger.settle(conn, POLICY, "job1", out["reply"])
    print("ledger:", dict(conn.execute("SELECT status, charged_nano, input_tokens, output_tokens FROM ai_ledger").fetchone()))
    try:
        with db.transaction(conn):
            ledger.reserve(conn, POLICY, "job2", "o", now)
        print("next call: allowed")
    except ApiError as error:
        print("next call:", error.code)
