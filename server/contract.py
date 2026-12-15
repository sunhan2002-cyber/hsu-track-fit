"""python -m server.contract → docs/contracts/week1-v1/openapi.json 갱신."""
import json

from .app import create_app
from .config import ROOT

TARGET = ROOT / "docs/contracts/week1-v1/openapi.json"


def render():
    return json.dumps(create_app().openapi(), ensure_ascii=False, indent=2, sort_keys=True) + "\n"


if __name__ == "__main__":
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(render(), encoding="utf-8", newline="\n")
    print(TARGET)
