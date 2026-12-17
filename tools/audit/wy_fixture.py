"""Audit-only slow fake model, actual server/PDF/DB. Never deploy this app."""
import os
import time
from server.app import create_app
from tests.server.fakes import fake_ok


def slow_fake(**options):
    call = fake_ok(**options)

    def invoke(pages, count):
        time.sleep(6)
        return call(pages, count)
    return invoke


os.environ["OPENAI_API_KEY"] = "audit-placeholder-not-a-real-key"
app = create_app(model_call_factory=slow_fake)
