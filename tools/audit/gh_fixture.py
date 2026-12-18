"""Audit-only deterministic clock; real server, no OpenAI credentials/model calls."""
import os
from datetime import datetime
from server.app import create_app

from tools.audit.wy_fixture import slow_fake
os.environ["OPENAI_API_KEY"] = "audit-placeholder-not-a-real-key"
app = create_app(model_call_factory=slow_fake, clock=lambda: datetime.fromisoformat("2026-12-17T09:00:00+09:00"))
