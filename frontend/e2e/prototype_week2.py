"""W2-GH-01·03이 제안한 서버 계약의 **시제품**. run.mjs --prototype-week2일 때만 fixture_app이 붙인다(기본 꺼짐).

재겸 서버 구현이 아니다. 화면이 제안 계약대로 움직이는지 실제 HTTP·SQLite로 보려는 것이며, 이 결과로 W2-JG-02·03이나
통합 완료를 판정하지 않는다. 서버 코드는 고치지 않고, 서버 함수가 있으면 그것을 부른다.

- GET·PATCH /api/history: 이력 전체를 한 번에 바꾼다(일부만 저장되지 않는다). version이 다르면 409.
- GET·PATCH /api/roadmaps: 서버 응답에 activities(비교과·교외 활동 계획)를 더한다.
한계: 로드맵과 activities를 따로 저장한다(서버 update가 자기 transaction을 연다). 실제 구현은 한 transaction이어야 한다.
"""
import json

from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from starlette.responses import JSONResponse
from starlette.routing import Route

from server import db, roadmaps, sessions
from server.errors import ApiError
from server.schemas import RoadmapUpdate

TABLE = """CREATE TABLE IF NOT EXISTS e2e_prototype (
  owner_id TEXT NOT NULL, student_id TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id, name))"""


def _load(conn, scope, name, empty):
    row = conn.execute("SELECT body FROM e2e_prototype WHERE owner_id = ? AND student_id = ? AND name = ?",
                       (scope.owner_id, scope.student_id, name)).fetchone()
    return json.loads(row["body"]) if row else empty


def _store(conn, scope, name, body):
    conn.execute("INSERT INTO e2e_prototype VALUES (?, ?, ?, ?) "
                 "ON CONFLICT (owner_id, student_id, name) DO UPDATE SET body = excluded.body",
                 (scope.owner_id, scope.student_id, name, json.dumps(body, ensure_ascii=False)))


def _with_ids(rows, current, field):
    """기존 기록은 ID를 유지하고 새 기록의 ID는 서버가 만든다. 모르는 ID(다른 학생의 것 포함)는 거부한다."""
    known = {row[field] for row in current}
    if any(row.get(field) and row[field] not in known for row in rows):
        raise ApiError(400, "UNKNOWN_RECORD", "저장된 기록에 없는 ID입니다.")
    return [{**row, field: row.get(field) or db.new_id()} for row in rows]


def _change_history(current, body):
    if body["expectedVersion"] != current["version"]:
        raise ApiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 수정됐습니다. 다시 불러온 뒤 수정하세요.",
                       {"currentVersion": current["version"]})
    courses = _with_ids(body["courses"], current["courses"], "recordId")
    keys = {(c["term"], c["courseCode"].upper()) for c in courses}
    if len(keys) != len(courses):
        raise ApiError(400, "DUPLICATE_RECORD", "같은 학기에 같은 과목이 두 번 있습니다.")
    return {**current, "version": current["version"] + 1, "goal": body["goal"], "interests": body["interests"],
            # 인정 여부는 서버만 정한다. 시제품에는 심사 절차가 없어 모두 확인 필요로 둔다.
            "courses": [{**c, "recognitionStatus": "needs_review"} for c in courses],
            "activities": _with_ids(body["activities"], current["activities"], "recordId")}


def install(app, db_path, clock):
    with db.opened(db_path) as conn:
        conn.execute(TABLE)

    async def read(request):
        return await request.json() if request.method == "PATCH" else None

    def scope_of(conn, request):
        return sessions.resolve(conn, request.cookies.get(sessions.COOKIE), clock())

    async def history(request):
        body = await read(request)
        with db.opened(db_path) as conn:
            scope = scope_of(conn, request)
            empty = {"studentId": scope.student_id, "version": 0, "goal": None, "interests": [], "courses": [], "activities": []}
            if body is None:
                return JSONResponse(_load(conn, scope, "history", empty))
            with db.transaction(conn):
                saved = _change_history(_load(conn, scope, "history", empty), body)
                _store(conn, scope, "history", saved)
            return JSONResponse(saved)

    def with_activities(conn, scope, roadmap):
        return {**roadmap, "activities": _load(conn, scope, roadmap["roadmapId"], [])}

    async def roadmap_list(request):
        with db.opened(db_path) as conn:
            scope = scope_of(conn, request)
            return JSONResponse([with_activities(conn, scope, r) for r in roadmaps.list_all(conn, scope)])

    async def roadmap(request):
        body = await read(request)
        with db.opened(db_path) as conn:
            scope = scope_of(conn, request)
            current = with_activities(conn, scope, roadmaps.get(conn, scope, request.path_params["roadmap_id"]))
            if body is None:
                return JSONResponse(current)
            activities = _with_ids(body.pop("activities", current["activities"]), current["activities"], "activityId")
            try:
                change = RoadmapUpdate.model_validate(body)
            except ValidationError as error:
                raise RequestValidationError(error.errors()) from None
            saved = roadmaps.update(conn, scope, current["roadmapId"], change.expectedVersion,
                                    [item.model_dump() for item in change.items], clock())
            _store(conn, scope, saved["roadmapId"], activities)
            return JSONResponse({**saved, "activities": activities})

    # 서버의 같은 경로보다 먼저 찾게 앞에 둔다. 여기 없는 방식(POST·DELETE)은 서버 경로가 그대로 처리한다.
    app.router.routes[:0] = [
        Route("/api/history", history, methods=["GET", "PATCH"]),
        Route("/api/roadmaps", roadmap_list, methods=["GET"]),
        Route("/api/roadmaps/{roadmap_id}", roadmap, methods=["GET", "PATCH"]),
    ]
