"""학기 돌아보기(기획서의 '학기 말'). 한 학기의 이수 결과와 과목 소감이 추천을 어떻게 바꿨는지, 지금 조합을 이어 갈 때와 제2트랙을 바꿀 때가 어떻게 다른지 보여 준다.

학기 전의 추천은 그 학기 과목을 아직 듣는 중이고 소감이 없다고 보고 같은 규칙으로 다시 고른 것이다. 아무것도 저장하지 않는다.
"""
from . import graduation, recommendations, reflections, roadmaps, tracks

LISTED = 30  # 추천 화면에 나오는 과목 수
SHOWN = 5


def _places(rows):
    """추천 목록에서 몇 번째인지 {과목코드: 자리}. 화면이 전공과 교양을 나눠 보여 주므로 자리도 따로 센다."""
    count, places = {}, {}
    for row in rows[:LISTED]:
        count[row["kind"]] = count.get(row["kind"], 0) + 1
        places[row["courseId"]] = count[row["kind"]]
    return places


def _changes(past, now):
    """이 학기 때문에 근거가 바뀐 과목 (앞으로 온 것, 뒤로 간 것). 자리가 그대로인 과목은 각각 뒤에 둔다.

    다른 과목이 움직여 밀려나기만 한 것은 이유가 없으므로 적지 않는다.
    """
    before, after, old, up, down = _places(past), _places(now), {row["courseId"]: row["notes"] for row in past}, [], []
    for row in now:
        code = row["courseId"]
        was, place, notes = before.get(code), after.get(code), [note for note in row["notes"] if note not in old.get(code, [])]
        if was is None and place is None:
            continue
        ups = sum(1 if note["effect"] == "up" else -1 for note in notes)
        moved = 0 if was == place else -1 if place is None or was is not None and place > was else 1
        change = {**{key: row[key] for key in ("courseId", "title", "kind", "reason")}, "before": was, "after": place, "notes": [note["text"] for note in notes]}
        if moved >= 0 and (ups > 0 or code not in old):  # 듣는 중이던 과목이 미이수로 남으면 다시 후보가 된다.
            up.append(change)
        elif moved <= 0 and ups < 0:
            down.append(change)
    return (sorted(up, key=lambda row: (row["before"] == row["after"], row["after"])), sorted(down, key=lambda row: (row["before"] == row["after"], row["before"])))


def _areas(past, now):
    """이 학기 결과로 남은 학점이 줄어든 졸업 영역. 총학점은 학교가 적어 준 값이라 학기 전의 값을 알 수 없어 뺀다."""
    before = {area["areaId"]: area["remaining"] for area in past["areas"]}
    return [{"label": area["label"], "before": before[area["areaId"]], "after": area["remaining"]} for area in now["areas"]
            if area["metric"] == "credits" and area["areaId"] != "total" and None not in (area["remaining"], before.get(area["areaId"]))
            and area["remaining"] != before[area["areaId"]]]


def effect(conn, scope, engine, on, term):
    case, plan = graduation.Case(conn, scope), roadmaps.main(conn, scope)
    told, earlier = reflections.rows(conn, scope, case.mine), case.before(term)
    checked, past = case.graduation(plan), earlier.graduation(plan)
    now, status = recommendations.course_candidates(conn, scope, engine, on, checked, case.mine, plan, told, limit=None)
    then, earlier_status = recommendations.course_candidates(conn, scope, engine, on, past, earlier.mine, plan, [row for row in told if row["term"] != term], limit=None)
    status = status if status != "ready" else earlier_status
    up, down = _changes(then, now) if status == "ready" else ([], [])
    return {"studentId": scope.student_id, "term": term, "engineStatus": status,
            "basis": {"historyVersion": case.mine["version"], "roadmapVersion": plan and plan["version"], "reflections": len(told)},
            "areas": _areas(past, checked), "up": up[:SHOWN], "down": down[:SHOWN], "more": sum(max(0, len(rows) - SHOWN) for rows in (up, down)),
            "options": tracks.second_track_options(conn, scope, told)}
