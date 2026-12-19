import os
from datetime import datetime
os.environ['OPENAI_API_KEY'] = 'audit-placeholder-not-a-key'
from server.app import create_app
from tests.server.fakes import fake_rate_limit
def clock():
    return datetime.fromisoformat('2026-12-17T09:00:00+09:00')
app = create_app(model_call_factory=fake_rate_limit, clock=clock)
