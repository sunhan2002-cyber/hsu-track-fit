"""Local integration entry point: actual app/DB, fixed demo clock, no paid AI.

Do not use this clock in deployment. The runner provides an isolated data directory.
"""
import os
from datetime import datetime

os.environ['OPENAI_API_KEY'] = ''

from server.app import create_app

app = create_app(clock=lambda: datetime.fromisoformat('2026-12-15T09:00:00+09:00'))
