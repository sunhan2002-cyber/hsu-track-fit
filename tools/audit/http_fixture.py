"""Audit-only ASGI app: explicit fake OpenAI, actual DB/PDF workers/HTTP.

Never use this entry point for deployment or real model verification.
"""
import os
from server.app import create_app
from tests.server.fakes import fake_ok

os.environ["OPENAI_API_KEY"] = "audit-placeholder-not-a-real-key"
app = create_app(model_call_factory=fake_ok)
