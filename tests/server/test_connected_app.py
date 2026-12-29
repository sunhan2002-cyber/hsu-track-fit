"""배포가 실행하는 server.app:app에 원광 엔진이 실제로 연결돼 있는지. 다른 검사는 create_app에 엔진을 직접 넣으므로 이것만 연결을 본다."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CODE = """
from fastapi.testclient import TestClient
from server import app, seed
from pathlib import Path
from server.config import Settings
seed.seed(Settings().db_path)
with TestClient(app.app) as client:
    for student in ("SYN-STU-02", "SYN-STU-03"):  # 보통 학생, 편입·예외 미확인 학생
        assert client.post("/api/demo/sessions", json={"studentId": student}).status_code == 201
        result = client.get("/api/recommendations").json()
        assert result["engineStatus"] == "ready" and result["courses"], result
        assert {(c["offering"], c["ruleId"]) for c in result["courses"]} == {("past", None)}, result["courses"]
    index = Settings().data_dir / "course-objectives.json"
    assert index.exists(), "served engine must persist its index"
    snapshot = index.read_bytes()
    assert client.get("/api/recommendations").status_code == 200
    assert index.read_bytes() == snapshot, "unchanged objectives must reuse the index"
"""


class ConnectedAppTests(unittest.TestCase):
    def test_served_app_uses_the_course_engine(self):
        with tempfile.TemporaryDirectory() as folder:
            done = subprocess.run([sys.executable, "-W", "ignore", "-c", CODE], cwd=Path(__file__).resolve().parents[2], capture_output=True,
                                  text=True, env={**os.environ, "TRACKFIT_DATA_DIR": folder, "OPENAI_API_KEY": ""})
        self.assertEqual(0, done.returncode, done.stderr[-1500:])
