"""시연(?demo=1)에서 고르는 가상 학생. 이력, 소감, 계획까지 들어 있어 고르자마자 모든 화면을 볼 수 있다.

기록은 모두 지어낸 것이고 data/academic/demo-students.json에 있다. 학교 자료를 불러온 학생과 같은 길로 저장하므로
화면도 가입한 학생과 똑같이 움직인다. 고를 때마다 그 시연만의 학생을 따로 만드는 일은 sessions.py가 한다.
"""
from . import history, portfolio, reflections, roadmaps, school_records, schemas, sessions
from .seed import demo_file

_COURSE = ("term", "courseCode", "title", "credits", "category", "trackSlot", "grade")


def _total(courses):
    credits = sum(course["credits"] for course in courses)
    return {"attemptedCredits": credits, "earnedCredits": credits, "gpa": school_records.average(courses)}


def _school(row):
    """학교 성적과 비교과 화면을 읽은 것과 같은 모양의 기록."""
    courses = [{**dict(zip(_COURSE, line)), "status": "completed"} for line in row["courses"]]
    awards = [(f"/ko/program/all#{n}", {"title": title, "delta": points, "date": date}) for n, (title, points, date) in enumerate(row["awards"], 1)]
    received = sum(award["delta"] for _, award in awards)
    return {"grades": {"courses": courses, "summary": {**_total(courses), "requiredCredits": 130, "requiredPoints": 800},
                       "termSummaries": {term: _total([c for c in courses if c["term"] == term]) for term in {c["term"] for c in courses}},
                       "latest": {**school_records.latest_state(courses, demo_file()["term"]), "source": "cumulative"}, "sourceUrl": school_records.INFO},
            "points": {"recognizedPoints": received, "totalPoints": received, "sourceUrl": school_records.POINTS, "historyPages": 1, "historyComplete": True,
                       "activities": school_records.point_activities(awards),
                       "awards": [{"title": award["title"], "url": school_records.POINTS + path, "points": award["delta"], "date": award["date"]} for path, award in awards]}}


def fill(conn, scope, now):
    """방금 만든 시연용 학생에 기록을 채운다. 이미 채웠거나 시연용 학생이 아니면 아무것도 하지 않는다."""
    chosen = (sessions.student(conn, scope.student_id).get("demo") or {}).get("id")
    row = next((row for row in demo_file()["students"] if row["profile"]["studentId"] == chosen), None)
    if row is None or history.get(conn, scope)["version"]:
        return
    me = {"studentId": scope.student_id}
    school_records.apply(conn, scope, _school(row), 0, now)
    saved = history.get(conn, scope)
    saved = history.replace(conn, scope, schemas.HistoryUpdate.model_validate({
        **me, "expectedVersion": saved["version"], "goal": row["goal"], "interests": row["interests"], "activities": [*saved["activities"], *row["activities"]],
        "courses": [{key: value for key, value in course.items() if key != "recognitionStatus"} for course in saved["courses"]]}).model_dump(), now)
    for told in row["reflections"]:
        felt = {key: value for key, value in told.items() if key not in ("term", "courseCode")}
        reflections.save(conn, scope, schemas.ReflectionUpdate.model_validate({**me, "term": told["term"], "courseCode": told["courseCode"], "reflection": felt}).model_dump(), now)
    for plan in row["plans"]:  # 첫 번째가 대표 계획이 된다.
        roadmaps.create(conn, scope, schemas.RoadmapCreate.model_validate({
            "name": plan["name"], "items": [{"term": term, "courseId": code} for term, code in plan["courses"]], "activities": plan["activities"]}).model_dump(), now)
    if row["portfolio"]:
        keys = {**{course["courseCode"]: f"course:{course['term']}:{course['courseCode']}" for course in saved["courses"]},
                **{activity["title"]: f"activity:{activity['recordId']}" for activity in saved["activities"]}}
        portfolio.save(conn, scope, schemas.PortfolioUpdate.model_validate({
            **me, "expectedVersion": 0, "intro": row["portfolio"]["intro"],
            "entries": [{"key": keys[entry["record"]], "text": entry["text"]} for entry in row["portfolio"]["entries"]]}).model_dump(), now)
