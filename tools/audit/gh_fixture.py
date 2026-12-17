"""Audit-only deterministic clock; real server, no OpenAI credentials/model calls."""
import os
from datetime import datetime
from server.app import create_app

os.environ["OPENAI_API_KEY"] = ""
app = create_app(clock=lambda: datetime.fromisoformat("2026-12-17T09:00:00+09:00"))
