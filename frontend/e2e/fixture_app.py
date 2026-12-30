"""E2E 검사 전용 서버 진입점(GH-R3-03). 재겸 서버의 create_app을 그대로 쓰고 아래만 바꾼다.

- 문항 생성 모델: 서버 저장소의 테스트용 가짜 `tests.server.fakes.fake_ok`. 실제 OpenAI를 부르지 않는다.
- 시계: TRACKFIT_E2E_CLOCK(시간대가 있는 ISO 시각)으로 고정한다. 오늘 할 일 마감 순서를 매번 같게 하려는 것이다.
- 과목 추천 엔진: 기본은 서버 그대로(연결 없음)다. TRACKFIT_E2E_ENGINE을 주면 서버가 정한 엔진 자리(`create_app(course_engine=...)`)에 넣는다.
  이 자리가 없는 서버(week2-v1 전)에서는 쓰지 않는다.
  - `wongwang`: 서버 폴더에 있는 원광 엔진(`trackfit_courses.server_adapter`)을 고치지 않고 그대로 연결한다. 모델은 부르지 않는다.
  - `fail`: 항상 TimeoutError를 낸다(W2-INT-04). `stand_in`: 정해 둔 과목 두 개를 돌려준다(W2-INT-01). 이 둘은 대역이며
    원광 엔진이나 실제 AI가 아니고, 추천의 순위·품질을 확인하는 근거가 아니다.

OPENAI_API_KEY 자리에는 키가 아닌 표시 문자열을 둔다. 서버의 '키 설정됨' 확인만 통과시키며,
가짜 모델이라 외부로 요청이 나가지 않는다. 실행한 사람의 환경에 진짜 키가 있어도 이 값으로 덮어써 서버에 넘기지 않는다.
서버 코드는 고치지 않는다. 배포·실서비스에 쓰지 않는다.

실행(run.mjs가 대신 한다): PYTHONPATH=<서버 저장소> python -m uvicorn fixture_app:app --app-dir frontend/e2e
"""
import os
from datetime import datetime

os.environ["OPENAI_API_KEY"] = "e2e-placeholder-not-a-key"

from server.app import create_app  # noqa: E402
from server import eclass, school_records  # noqa: E402
from server.errors import ApiError  # noqa: E402
from tests.server.eclass_pages import PAGES  # noqa: E402
from tests.server.fakes import fake_ok, fake_careers, fake_assistant  # noqa: E402


def fake_school(username, password, include_grades=True, include_points=True):
    """학교 서버에 접속하지 않는 합성 조회 결과. 실제 학교 로그인·화면 해석을 확인한 근거가 아니다."""
    if password != "e2e-school-pass":
        raise ApiError(401, "SCHOOL_LOGIN_FAILED", "학교 로그인을 확인하지 못했습니다. 아이디·비밀번호를 확인하세요.")
    row = lambda term, code, title, status, grade: {"term": term, "courseCode": code, "title": title, "credits": 3.0,  # noqa: E731
                                                    "category": "major_elective", "trackSlot": None, "status": status, "grade": grade}
    result = {}
    if include_grades:
        result["grades"] = {"courses": [row("2025-1", "SYN-SCH-4", "합성 1학년 과목", "completed", "B+"),
                                        row("2025-S", "SYN-SCH-5", "합성 계절 과목", "completed", "P"),
                                        row("2025-2", "SYN-SCH-6", "합성 1학년 2학기 과목", "completed", "A0"),
                                        row("2026-1", "SYN-SCH-1", "합성 이수 과목", "completed", "A+"),
                                        row("2026-1", "SYN-SCH-2", "합성 미이수 과목", "failed", "F"),
                                        row("2026-2", "SYN-SCH-3", "합성 수강 과목", "registered", None)],
                            "summary": {"earnedCredits": 12.0, "gpa": 3.0, "attemptedCredits": 15.0, "requiredCredits": 130.0, "requiredPoints": 800.0},
                            "termSummaries": {"2025-1": {"earnedCredits": 3.0, "gpa": 3.5}}, "sourceUrl": school_records.INFO}
    if include_points:
        result["points"] = {"totalPoints": 120.0, "recognizedPoints": 100.0, "sourceUrl": school_records.POINTS, "historyPages": 1,
                            "historyComplete": True, "awards": [{"title": "합성 비교과 특강", "url": school_records.POINTS + "/ko/program/all/view/1",
                            "points": 120.0, "date": "2026-05-20"}], "activities": [{"type": "program", "title": "합성 비교과 특강", "term": None,
                            "url": school_records.POINTS + "/ko/program/all/view/1", "summary": "합성 지급 기록", "skill": None, "level": None}]}
    return result


school_records.fetch = fake_school


def fake_eclass_client(base, deadline=None):
    """e-Class에 접속하지 않고 합성 화면을 준다. 화면 해석·주간 분류는 서버 코드를 그대로 쓴다."""
    signed_in = False

    def get(path, data=None):
        nonlocal signed_in
        if data is not None:
            signed_in = data["password"] == "e2e-school-pass"
        return PAGES[path] if signed_in or path != "/" else '<form class="form-login"><input name="password"></form>'
    return get


eclass.client = fake_eclass_client

FIXED_NOW = datetime.fromisoformat(os.environ.get("TRACKFIT_E2E_CLOCK", "2026-12-17T09:00:00+09:00"))
if FIXED_NOW.tzinfo is None:
    raise SystemExit("TRACKFIT_E2E_CLOCK에는 시간대가 있어야 합니다(예: 2026-12-17T09:00:00+09:00).")


def fixed_clock():
    return FIXED_NOW


def failing_engine(**_):
    raise TimeoutError("E2E가 주입한 과목 추천 엔진 시간 초과")


def stand_in_engine(*, courses, required, **_):
    listed = {course["courseId"]: course for course in courses}
    picked = []
    for course_id, kind, tag in (("SYN-MAJOR-11", "major", "research"), ("SYN-LIBERAL-11", "general", "presentation")):
        if course_id not in listed:
            continue  # 승인되어 서버 후보에서 제외된 과목은 다시 만들지 않는다.
        offering = listed[course_id]["offerings"][-1]
        picked.append({"id": f"stand-in:{course_id}", "courseId": course_id, "title": listed[course_id]["title"], "kind": kind,
                       "term": offering["term"], "offering": "past", "tags": [tag], "ruleId": None,
                       "reason": "E2E 대역이 정해 둔 후보입니다. 추천 엔진의 판단이 아닙니다.",
                       "source": {"label": f"{offering['term']} 과목 목록", "url": offering["sourceUrl"],
                                  "checkedOn": offering["checkedOn"], "kind": "synthetic"}})
    return [*required, *picked]


def wongwang_engine():
    from server.config import Settings
    from trackfit_courses.server_adapter import create_course_engine

    return create_course_engine(Settings().db_path)


ENGINES = {"fail": lambda: failing_engine, "stand_in": lambda: stand_in_engine, "wongwang": wongwang_engine}
engine = os.environ.get("TRACKFIT_E2E_ENGINE")
# fake_ok는 생성 작업을 도는 spawn 자식 프로세스가 이름으로 다시 불러오므로 그대로 넘긴다.
app = create_app(career_model_call=fake_careers, assistant_call=fake_assistant, model_call_factory=fake_ok, clock=fixed_clock, **({"course_engine": ENGINES[engine]()} if engine else {}))


# ---------------------------------------------------------------------------------------------------------------
# GH-R3-01 범위 표식 **시제품**(기본 꺼짐, run.mjs --prototype-scope-marker 때만). 재겸 서버 구현이 아니다.
# 제안한 계약(세션 응답의 비밀 아닌 scopeId)이 실제 서버·DB·화면에서 어떻게 동작하는지 보이려고, 서버 코드는 그대로 두고
# 세션 응답에만 scopeId를 덧붙인다. 값은 서버 소유자 ID에 이 실행 전용 비밀 키를 건 HMAC 앞부분이라 ownerId·쿠키·토큰 해시가 아니다.
# 실제 도입 방식(DB 열·HMAC·필드 이름)은 재겸과 합의한다.
if os.environ.get("TRACKFIT_E2E_PROTOTYPE_SCOPE_MARKER") == "1":
    import hashlib
    import hmac
    import json
    import secrets
    from pathlib import Path

    from starlette.requests import Request
    from starlette.responses import Response

    from server import db, sessions
    from server.config import Settings

    _settings = Settings()
    _key_file = Path(_settings.data_dir) / "e2e-prototype-scope-key"  # 재시작해도 같은 소유자는 같은 표식
    if not _key_file.exists():
        _key_file.write_bytes(secrets.token_bytes(32))
    _KEY = _key_file.read_bytes()
    _SESSION_PATHS = {"/api/demo/sessions", "/api/demo/sessions/current"}

    def _scope_id(token):
        if not token:
            return None
        with db.opened(_settings.db_path) as conn:
            row = conn.execute("SELECT owner_id FROM sessions WHERE token_hash = ?", (sessions._hash(token),)).fetchone()
        return hmac.new(_KEY, row["owner_id"].encode(), hashlib.sha256).hexdigest()[:24] if row else None

    @app.middleware("http")
    async def prototype_scope_marker(request: Request, call_next):
        response = await call_next(request)
        if request.url.path not in _SESSION_PATHS or response.status_code not in (200, 201):
            return response
        body = b"".join([chunk async for chunk in response.body_iterator])
        token = request.cookies.get(sessions.COOKIE)
        for header in response.headers.getlist("set-cookie"):  # 새 세션이면 응답의 새 쿠키가 기준
            if header.startswith(sessions.COOKIE + "="):
                token = header.split(";", 1)[0].split("=", 1)[1]
        payload = json.loads(body)
        payload["scopeId"] = _scope_id(token)
        data = json.dumps(payload, ensure_ascii=False).encode()
        headers = {k: v for k, v in response.headers.items() if k.lower() not in ("content-length", "set-cookie")}
        replaced = Response(content=data, status_code=response.status_code, headers=headers, media_type="application/json")
        for header in response.headers.getlist("set-cookie"):
            replaced.headers.append("set-cookie", header)
        return replaced
