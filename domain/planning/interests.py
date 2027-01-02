"""진로 검사: 끌린다고 한 일과 이어지는 트랙을 찾는다.

문항마다 학교가 트랙 안내에 적은 진로·역량 이름을 이어 두었다(data/academic/interest-items-2026.json). 적성을 점수로 매기거나
맞는 트랙을 판정하지 않고, 이어진 이름을 그대로 근거로 준다. 입력을 바꾸지 않는 순수 함수다.
"""
from functools import lru_cache
import json
from pathlib import Path

from .engine import require
from .tracks import load_facts

_DATA = Path(__file__).resolve().parents[2] / "data" / "academic" / "interest-items-2026.json"
MIN_LIKED = 3  # 이보다 적으면 한 분야의 트랙만 나와 검사라고 하기 어렵다.


@lru_cache(maxsize=1)
def load_items():
    with _DATA.open(encoding="utf-8") as stream:
        return json.load(stream)


def matching_tracks(liked, disliked=(), items=None, tracks=None):
    """끌린다고 한 일과 많이 이어지는 트랙부터 [{"track", "total", "liked", "disliked", "items"}].

    total은 문항과 이어진 공식 진로·역량의 수다. 진로 하나가 끌리는 일 여럿과 이어지면 그만큼 세어, 끌리는 일을 함께 살리는 트랙이
    앞에 온다. 별로인 일과만 이어진 것은 그만큼 빼고, 빼서 남지 않으면 보여 주지 않는다. items는 이 트랙과 이어진 끌리는 문항이다.
    """
    items = load_items()["items"] if items is None else items
    liked, disliked = set(liked), set(disliked)
    require(liked | disliked <= {item["id"] for item in items}, "unknown item", "UNKNOWN_ITEM")
    require(not liked & disliked, "an item is liked or disliked, not both", "BOTH_ANSWERS")
    require(len(liked) >= MIN_LIKED, f"at least {MIN_LIKED} liked items", "TOO_FEW_LIKED")
    found = []
    for track in load_facts()["tracks"] if tracks is None else tracks:
        names = list(dict.fromkeys(track["jobs"] + track["skills"]))
        links = {name: {item["id"] for item in items if name in item["names"]} for name in names}
        good = [name for name in names if links[name] & liked]
        bad = [name for name in names if links[name] & disliked and name not in good]
        weight = sum(len(links[name] & liked) for name in good) - sum(len(links[name] & disliked) for name in bad)
        if weight > 0:
            total = sum(1 for name in names if links[name])
            found.append({"order": (-weight / total, -len(good), track["code"]), "track": track, "total": total, "liked": good, "disliked": bad,
                          "items": [item["id"] for item in items if item["id"] in liked and any(item["id"] in links[name] for name in good)]})
    return [{key: value for key, value in row.items() if key != "order"} for row in sorted(found, key=lambda row: row["order"])]
