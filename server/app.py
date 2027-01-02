"""HTTP 경계: 세션 확인, 요청 검증, 오류 형식. 실행: uvicorn server.app:app"""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
import logging
from mimetypes import guess_type
import sqlite3
import time
import traceback
from typing import Annotated, Literal
import uuid

from fastapi import Cookie, Depends, FastAPI, Form, Header, Query, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException

from domain.planning import PlanningError
from trackfit_courses.server_adapter import create_course_engine
from trackfit_pdf.openai_adapter import create_model_call

from . import school_records, history_import, profile_directory, careers, accounts, advice, assistant, attempts, catalog, consultation, custom_courses, db, demo_records, documents, eclass, fix_advice, graduation, history, interests, materials, operations, plan_checks, portfolio, program_catalog, progress, quests, recommendations, reflections, roadmaps, schemas as s, sessions, shared_roadmaps, term_review, tracks, usage
from .config import KST, Settings
from .errors import ApiError, not_found
from .worker import Worker

log = logging.getLogger("trackfit.api")
MAX_JSON_BYTES = 1024 * 1024
DEMO_STARTS = 300  # 한 주소에서 15분 동안 시작할 수 있는 시연. 시작할 때마다 학생의 기록 한 벌을 저장한다.
UPLOADS = ("/api/documents", "/api/history/import-preview", "/api/operations/roadmaps", "/api/operations/catalogs")
# 화면은 같은 주소의 파일만 쓴다. 외부 스크립트와 다른 사이트의 iframe 안에서 여는 것을 막는다.
PAGE_HEADERS = {"content-security-policy": "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; "
                                           "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
                "x-frame-options": "DENY"}


class Boundary:
    """요청 ID, 본문 크기 상한, 마지막 오류 처리. 예외 메시지는 원문이 섞일 수 있어 기록하지 않는다."""

    def __init__(self, app, max_upload_bytes):
        self.app, self.max_upload_bytes = app, max_upload_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        request_id = str(uuid.uuid4())
        scope.setdefault("state", {})["request_id"] = request_id
        limit = self.max_upload_bytes if scope["path"] in UPLOADS else MAX_JSON_BYTES
        received, started = 0, False

        async def limited_receive():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise ApiError(413, "REQUEST_TOO_LARGE", "요청이 허용 크기를 넘습니다.", {"maxBytes": limit})
            return message

        async def tagged_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                extra = [(b"x-request-id", request_id.encode()), (b"x-content-type-options", b"nosniff")]
                if scope["path"].startswith("/api/"):
                    extra.append((b"cache-control", b"no-store"))
                message = {**message, "headers": [*message["headers"], *extra]}
            await send(message)

        try:
            await self.app(scope, limited_receive, tagged_send)
        except Exception as error:
            frames = "".join(traceback.format_tb(error.__traceback__)[-5:])
            log.error("request %s failed: %s\n%s", request_id, type(error).__name__, frames)
            if started:
                raise ConnectionError(f"request {request_id} aborted") from None
            body = _error_body(request_id, "INTERNAL_ERROR", "서버 오류가 발생했습니다.")
            await JSONResponse(body, 500)(scope, receive, tagged_send)


def _error_body(request_id, code, message, details=None):
    return {"code": code, "message": message, "requestId": request_id, "details": details}


def _respond(request, status, code, message, details=None):
    return JSONResponse(_error_body(request.state.request_id, code, message, details), status)


def _install_error_handlers(app):
    @app.exception_handler(HTTPException)
    async def http_error(request, error):
        code = getattr(error, "code", {404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED"}.get(error.status_code, "BAD_REQUEST"))
        return _respond(request, error.status_code, code, str(error.detail), getattr(error, "details", None))

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request, error):
        fields = [{"field": ".".join(str(p) for p in e["loc"]), "problem": e["type"]} for e in error.errors()]
        return _respond(request, 400, "INVALID_INPUT", "요청 형식이 올바르지 않습니다.", {"fields": fields})

    @app.exception_handler(PlanningError)
    async def planning_error(request, error):
        return _respond(request, 400, error.code, str(error))

    @app.exception_handler(sqlite3.OperationalError)
    async def database_error(request, error):
        log.error("request %s database error: %s", request.state.request_id, getattr(error, "sqlite_errorname", None))
        return _respond(request, 503, "DATABASE_UNAVAILABLE", "저장소를 사용할 수 없습니다. 잠시 뒤 다시 시도하세요.")


def create_app(settings=None, model_call_factory=create_model_call, clock=db.utcnow, course_engine=None, career_model_call=None,
               assistant_call=None, program_fetch=None):
    """course_engine은 원광 과목 추천 엔진 자리다(docs/contracts/week2-v1). 없으면 졸업 규칙의 필수 과목만 추천한다.
    program_fetch(오늘 날짜)는 비교과 공고를 새로 읽는 함수다. 없으면 저장된 목록만 쓴다."""
    settings = settings or Settings()
    worker = Worker(settings, model_call_factory, clock)
    refresher = program_fetch and program_catalog.Refresher(settings.db_path, clock, program_fetch)
    uploading = set()  # 세션별 진행 중 업로드 1개. 단일 API 인스턴스 전제(ADR-001).
    school_previews, school_busy, school_last = {}, set(), {}
    eclass_previews, eclass_busy, eclass_last = {}, set(), {}
    parsing_history = asyncio.Semaphore(1)  # Memory-bound parser: one active file on the 512MB deployment.
    pool, pages = db.Pool(settings.db_path), usage.Usage(settings.db_path, clock)
    slots = asyncio.Semaphore(16)  # 한꺼번에 처리하는 요청 수. 나머지는 연결도 일꾼도 잡지 않고 차례를 기다려서, 1,400명이 동시에 눌러도 메모리가 늘지 않는다.
    passwords = ThreadPoolExecutor(2)  # 비밀번호 하나를 확인하는 데 메모리 16MB를 쓴다. 로그인이 몰려도 한 번에 둘만 하고, 기다리는 동안 다른 요청을 막지 않는다.
    outside = ThreadPoolExecutor(16)  # 학교 누리집의 답은 수십 초 걸리기도 한다. 여럿이 함께 불러와도 로드맵을 쓰는 요청의 일꾼을 차지하지 않는다.

    @asynccontextmanager
    async def lifespan(app):
        for folder in (settings.files_dir, settings.upload_tmp_dir):
            folder.mkdir(parents=True, exist_ok=True)
        db.migrate(settings.db_path)
        with db.opened(settings.db_path) as conn:
            careers.recover(conn,clock())
            assistant.recover(conn, clock())
        worker.start()
        if refresher:
            refresher.thread.start()
        saving = asyncio.create_task(pages.run())
        yield
        saving.cancel()
        pages.save()
        if refresher:
            refresher.stop()
        worker.stop()
        pool.close()

    app = FastAPI(title="트랙 fit API", version="week1-v1", lifespan=lifespan, docs_url="/api/docs", redoc_url=None,
                  openapi_url="/api/openapi.json", responses={"4XX": {"model": s.Error}, "5XX": {"model": s.Error}})
    _install_error_handlers(app)
    if settings.cors_origins:
        app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                           allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["content-type", "x-page"],
                           expose_headers=["x-request-id"])
    app.add_middleware(Boundary, max_upload_bytes=settings.policy["pdf"]["maxMultipartBytes"])

    async def write_db():
        async with slots:
            with pool.opened() as conn:
                yield conn

    async def read_db():
        async with slots:
            with pool.opened() as conn, db.snapshot(conn):
                yield conn

    async def current_scope(trackfit_session: Annotated[str | None, Cookie(include_in_schema=False)] = None,
                            x_page: Annotated[str | None, Header(include_in_schema=False)] = None):
        with pool.opened() as conn:  # 자리를 기다리지 않는다. 자리를 잡은 요청이 또 기다리면 서로 막힌다.
            scope = sessions.resolve(conn, trackfit_session, clock())
        pages.note(scope, x_page)
        return scope

    # 답을 만들면 보내기 전에 자리를 비운다. 느린 휴대폰이 답을 다 받을 때까지 자리를 차지하지 않는다.
    Read = Annotated[sqlite3.Connection, Depends(read_db, scope="function")]
    Write = Annotated[sqlite3.Connection, Depends(write_db, scope="function")]
    Scope = Annotated[sessions.Scope, Depends(current_scope)]

    # --- 상태·세션 ---

    @app.get("/api/health", response_model=s.Health)
    def health():
        with db.opened(settings.db_path) as conn:  # 남겨 둔 연결이 아니라 지금 저장소를 열 수 있는지 본다.
            return {"status": "ok", "commitSha": settings.commit_sha, "policyVersion": settings.policy["policyVersion"],
                    "migrations": [r["name"] for r in conn.execute("SELECT name FROM schema_migrations ORDER BY name")],
                    "catalogs": catalog.versions(conn),
                    "aiStatus": quests.ai_ready(settings, model_call_factory) or "READY"}

    @app.get("/api/demo/students", response_model=list[s.Student])
    def demo_students(conn: Read):
        return roadmaps.dataset(conn)["students"]

    def session_body(conn, scope):
        return {"student": sessions.student(conn, scope.student_id), "scopeId": scope.scope_id, "operator": operations.role(conn, scope, settings)}

    def address(request):
        """배포 서버에는 모든 요청이 중계 서버를 거쳐 들어온다. 중계 서버가 이 머리글에 적어 주는 실제 주소로 센다."""
        return request.headers.get('cf-connecting-ip') or (request.client.host if request.client else 'unknown')

    def auth_guard(request, conn, username):
        from urllib.parse import urlparse
        origin = request.headers.get('origin')
        if origin and urlparse(origin).netloc != request.headers.get('host'):
            raise ApiError(403, 'ORIGIN_NOT_ALLOWED', '현재 서비스에서 요청하세요.')
        accounts.limit(conn, 'ip:'+address(request), 3000)  # 학교 안에서는 신입생 1,400명이 한 주소로 보일 수 있다.
        accounts.limit(conn, 'user:'+username.strip().lower())

    async def signed_in(request, response, body, check):
        def work():
            with pool.opened() as conn:
                auth_guard(request, conn, body.username)
                token, scope = check(conn, body, clock())
                return token, session_body(conn, scope)
        token, session = await asyncio.get_running_loop().run_in_executor(passwords, work)
        auth_cookie(response, token)
        return session

    def auth_cookie(response, token):
        response.set_cookie(sessions.COOKIE, token, max_age=int(sessions.LIFETIME.total_seconds()),
                            httponly=True, samesite='lax', secure=settings.cookie_secure, path='/api')

    @app.get('/api/auth/profile-options')
    def profile_options():
        return profile_directory.public()

    @app.post('/api/auth/register', response_model=s.Session, status_code=201)
    async def register(body: s.AccountRegister, request: Request, response: Response):
        return await signed_in(request, response, body, accounts.register)

    @app.post('/api/auth/login', response_model=s.Session)
    async def login(body: s.AccountLogin, request: Request, response: Response):
        return await signed_in(request, response, body, accounts.login)

    @app.post('/api/auth/logout', status_code=204)
    def logout(request: Request, response: Response, conn: Write):
        from urllib.parse import urlparse
        origin=request.headers.get('origin')
        if origin and urlparse(origin).netloc != request.headers.get('host'):
            raise ApiError(403,'ORIGIN_NOT_ALLOWED','현재 서비스에서 요청하세요.')
        token=request.cookies.get(sessions.COOKIE)
        if token:
            conn.execute('DELETE FROM sessions WHERE token_hash=?',(sessions._hash(token),))
        response.delete_cookie(sessions.COOKIE,path='/api',httponly=True,samesite='lax',secure=settings.cookie_secure)

    @app.post("/api/demo/sessions", response_model=s.Session, status_code=201)
    def start_session(body: s.SessionRequest, request: Request, response: Response, conn: Write):
        if not sessions.student(conn,body.studentId).get('isSynthetic'):
            raise ApiError(403,'DEMO_ONLY','시연 학생만 선택할 수 있습니다.')
        accounts.limit(conn, 'demo:'+address(request), DEMO_STARTS)
        token, scope = sessions.create(conn, body.studentId, clock())
        demo_records.fill(conn, scope, clock())
        response.set_cookie(sessions.COOKIE, token, max_age=int(sessions.LIFETIME.total_seconds()), httponly=True,
                            samesite="lax", secure=settings.cookie_secure, path="/api")
        return session_body(conn, scope)

    @app.get("/api/demo/sessions/current", response_model=s.Session)
    def restore_session(scope: Scope, conn: Read):
        return session_body(conn, scope)

    @app.put("/api/demo/sessions/current", response_model=s.Session)
    def switch_student(body: s.SessionRequest, scope: Scope, conn: Write):
        if accounts.is_account(conn,scope) or not sessions.student(conn,body.studentId).get('isSynthetic'):
            raise ApiError(403,'DEMO_ONLY','개인 계정은 시연 학생으로 전환할 수 없습니다.')
        scope = sessions.switch(conn, scope, body.studentId, clock())
        demo_records.fill(conn, scope, clock())
        return session_body(conn, scope)

    @app.get("/api/students/me", response_model=s.Student)
    def me(scope: Scope, conn: Read):
        return sessions.student(conn, scope.student_id)

    @app.patch("/api/students/me", response_model=s.Student)
    def update_me(body: s.AcademicProfile, scope: Scope, conn: Write):
        """졸업 규칙을 고르는 데 쓰는 학적 값과, 두 트랙에 모두 속하는 과목을 어느 트랙으로 셀지."""
        return accounts.update_academics(conn, scope, body)

    @app.put("/api/students/me/tracks", response_model=s.Student)
    def change_tracks(body: s.TrackChange, scope: Scope, conn: Write):
        """앱에서 쓰는 제1·제2트랙을 바꾼다. 학교의 트랙선택·변경 신청이 아니다."""
        return tracks.change(conn, scope, body.model_dump())

    # --- 학사·로드맵 ---

    def kst_date():
        return clock().astimezone(KST).date().isoformat()

    @app.get("/api/courses", response_model=list[s.Course])
    def courses(scope: Scope, conn: Read):
        return roadmaps.catalog(conn, scope, kst_date())["courses"]

    @app.get("/api/catalog", response_model=s.Catalog)
    def student_catalog(scope: Scope, conn: Read):
        return roadmaps.catalog(conn, scope, kst_date())

    @app.get("/api/offerings", response_model=list[s.Section])
    def offerings(term: s.Term, scope: Scope, conn: Read, courseId: str | None = None):
        """그 학기 목록의 분반과 수업목표. 적재하지 않은 학기는 빈 배열이며 '개설 안 함'이 아니라 '미확인'이다."""
        return catalog.sections(conn, term, courseId)

    # --- 직접 입력 과목: 글 → 칸으로 정리(AI 또는 규칙) → 학생 확인 → 저장 ---

    @app.post("/api/custom-courses/parse")
    def parse_custom_course(body: s.CustomCourseText, scope: Scope):
        return custom_courses.parse(settings.db_path, scope, settings.policy, clock, body.model_dump(), kst_date(), assistant_call)

    @app.post("/api/custom-courses", response_model=s.Course, status_code=201)
    def create_custom_course(body: s.CustomCourseInput, scope: Scope, conn: Write):
        return custom_courses.create(conn, scope, body.model_dump(), clock(), kst_date())

    @app.put("/api/custom-courses/{course_id}", response_model=s.Course)
    def update_custom_course(course_id: str, body: s.CustomCourseInput, scope: Scope, conn: Write):
        return custom_courses.update(conn, scope, course_id, body.model_dump(), kst_date())

    @app.delete("/api/custom-courses/{course_id}", status_code=204)
    def delete_custom_course(course_id: str, scope: Scope, conn: Write):
        custom_courses.delete(conn, scope, course_id)
        return Response(status_code=204)

    @app.get('/api/school-records')
    def school_status(scope: Scope, conn: Read):
        return school_records.view(conn,scope)

    @app.post('/api/school-records/preview')
    async def preview_school(body: s.SchoolPreview, scope: Scope):
        now=time.monotonic()
        if scope.owner_id in school_busy or now-school_last.get(scope.owner_id,-60)<30:
            raise ApiError(429,'SCHOOL_WAIT','학교 조회는 30초 간격으로 가능합니다.')
        school_last[scope.owner_id]=now
        school_busy.add(scope.owner_id)
        try:
            payload=await asyncio.get_running_loop().run_in_executor(outside,school_records.fetch,body.username,body.password,body.includeGrades,body.includePoints)
            # Store one expiring preview per owner; never store credentials, cookies or raw HTML.
            for token,entry in list(school_previews.items()):
                if entry['expires']<now or entry['owner']==scope.owner_id:school_previews.pop(token,None)
            token=db.new_id()
            school_previews[token]={'owner':scope.owner_id,'student':scope.student_id,'scope':scope.scope_id,'expires':time.monotonic()+600,'payload':payload}
            return {'token':token,**payload}
        finally:
            school_busy.discard(scope.owner_id)

    @app.post('/api/school-records/apply')
    def apply_school(body: s.SchoolApply, scope: Scope, conn: Write):
        sessions.expect_student(scope,body.studentId)
        entry=school_previews.get(body.token)
        if not entry or entry['owner']!=scope.owner_id or entry['student']!=scope.student_id or entry['scope']!=scope.scope_id or entry['expires']<time.monotonic():
            raise ApiError(409,'SCHOOL_PREVIEW_EXPIRED','미리보기가 만료됐습니다. 다시 조회하세요.')
        result=school_records.apply(conn,scope,entry['payload'],body.expectedHistoryVersion,clock())
        school_previews.pop(body.token,None)
        return result

    @app.delete('/api/school-records/preview/{token}',status_code=204)
    def cancel_school_preview(token: str, scope: Scope):
        entry=school_previews.get(token)
        if entry and entry['owner']==scope.owner_id and entry['student']==scope.student_id and entry['scope']==scope.scope_id:
            school_previews.pop(token,None)
        return Response(status_code=204)

    # --- e-Class: 영상·과제·퀴즈·온라인 출결 (조회 → 미리보기 → 학생 확인 → 저장) ---

    def eclass_preview(token, scope):
        entry = eclass_previews.get(token)
        mine = entry and (entry["owner"], entry["student"], entry["scope"]) == (scope.owner_id, scope.student_id, scope.scope_id)
        return entry if mine and entry["expires"] >= time.monotonic() else None

    @app.get("/api/eclass")
    def get_eclass(scope: Scope, conn: Read):
        return eclass.get(conn, scope, clock())

    @app.post("/api/eclass/preview")
    async def preview_eclass(body: s.EclassPreview, scope: Scope):
        started = time.monotonic()
        if scope.owner_id in eclass_busy or started - eclass_last.get(scope.owner_id, -60) < 30:
            raise ApiError(429, "ECLASS_WAIT", "e-Class 조회는 30초 간격으로 가능합니다.")
        eclass_last[scope.owner_id] = started
        eclass_busy.add(scope.owner_id)
        try:
            record = await asyncio.get_running_loop().run_in_executor(outside, eclass.fetch, body.username, body.password, clock())
        finally:
            eclass_busy.discard(scope.owner_id)
        for old, entry in list(eclass_previews.items()):
            if entry["expires"] < started or entry["owner"] == scope.owner_id:
                eclass_previews.pop(old, None)
        token = db.new_id()
        eclass_previews[token] = {"owner": scope.owner_id, "student": scope.student_id, "scope": scope.scope_id,
                                  "expires": time.monotonic() + 600, "record": record}
        return {"token": token, **eclass.view(record, clock())}

    @app.post("/api/eclass/apply")
    def apply_eclass(body: s.EclassApply, scope: Scope, conn: Write):
        sessions.expect_student(scope, body.studentId)
        entry = eclass_preview(body.token, scope)
        if not entry:
            raise ApiError(409, "ECLASS_PREVIEW_EXPIRED", "미리보기가 만료됐습니다. 다시 조회하세요.")
        saved = eclass.save(conn, scope, entry["record"], clock())
        eclass_previews.pop(body.token, None)
        return saved

    @app.delete("/api/eclass/preview/{token}", status_code=204)
    def cancel_eclass_preview(token: str, scope: Scope):
        if eclass_preview(token, scope):
            eclass_previews.pop(token, None)
        return Response(status_code=204)

    @app.delete("/api/eclass", status_code=204)
    def delete_eclass(scope: Scope, conn: Write):
        eclass.delete(conn, scope)
        return Response(status_code=204)

    @app.get("/api/history", response_model=s.History)
    def get_history(scope: Scope, conn: Read):
        return history.get(conn, scope)

    @app.patch("/api/history", response_model=s.History)
    def replace_history(body: s.HistoryUpdate, scope: Scope, conn: Write):
        """이력 전체를 한 번에 바꾼다. 한 행이라도 틀리면 아무것도 저장하지 않는다."""
        return history.replace(conn, scope, body.model_dump(), clock())

    async def in_turn(work):
        """올린 표 파일을 한 번에 하나만 읽는다. 차례가 오기 전에는 파일을 메모리에 올리지 않는다."""
        try:
            await asyncio.wait_for(parsing_history.acquire(), history_import.WAIT_SECONDS)
        except TimeoutError:
            raise ApiError(429, 'HISTORY_IMPORT_BUSY', '다른 사람의 파일을 분석하고 있습니다. 잠시 뒤 다시 올려 주세요.') from None
        try:
            return await run_in_threadpool(work)
        finally:
            parsing_history.release()

    @app.post("/api/history/import-preview")
    async def history_file_preview(request: Request, scope: Scope):
        # Transient parser only: never use the persisted quiz-document upload pipeline.
        async with request.form(max_files=1, max_fields=1) as form:
            if form.get('studentId') != scope.student_id:
                raise ApiError(409, 'STUDENT_CHANGED', '학생이 바뀌었습니다. 화면을 새로 열어 주세요.')
            file = form.get('file')
            if not hasattr(file, 'read'):
                raise ApiError(400, 'HISTORY_FILE_REQUIRED', '파일을 선택하세요.')
            return await in_turn(lambda: history_import.isolated_preview(file.file.read(history_import.MAX_BYTES + 1), file.filename))

    @app.get("/api/graduation", response_model=s.Graduation)
    def graduation_check(scope: Scope, conn: Read, roadmapId: str | None = None):
        return graduation.evaluate(conn, scope, roadmapId)

    @app.get('/api/careers')
    def career_status(scope: Scope, conn: Read):
        return careers.view(conn,scope,settings.policy,clock())

    @app.post('/api/careers')
    def career_generate(body: s.CareerRequest, scope: Scope):
        return careers.generate(settings.db_path,scope,settings.policy,body,clock,career_model_call)

    @app.post("/api/advice")
    def give_advice(body: s.AdviceRequest, scope: Scope):
        return advice.answer(settings.db_path, scope, settings.policy, clock, body.model_dump(), kst_date(), assistant_call)

    @app.get("/api/tracks")
    def track_directory(scope: Scope, conn: Read):
        return tracks.directory(conn, scope, clock())

    @app.get("/api/tracks/comparison")
    def compare_tracks(scope: Scope, conn: Read, combo: Annotated[list[str], Query(max_length=tracks.MAX_COMBOS)]):
        """combo=V021-V022처럼 제1트랙-제2트랙 코드를 최대 세 번 보낸다."""
        return tracks.comparison(conn, scope, combo)

    @app.post("/api/tracks/recommendations")
    def recommend_tracks(body: s.TrackSearch, scope: Scope):
        return tracks.recommend(settings.db_path, scope, settings.policy, clock, body.model_dump(), assistant_call)

    @app.get("/api/interest-test")
    def interest_questions(scope: Scope):
        return interests.questions(scope)

    @app.post("/api/interest-test")
    def interest_result(body: s.InterestAnswers, scope: Scope, conn: Read):
        """끌리는 일과 이어지는 트랙. 계산만 하고 답을 저장하지 않는다."""
        return interests.result(conn, scope, body.model_dump())

    @app.get("/api/recommendations", response_model=s.Recommendations)
    def recommend(scope: Scope, conn: Read):
        return recommendations.evaluate(conn, scope, course_engine, kst_date())

    @app.get("/api/reflections", response_model=s.Reflections)
    def get_reflections(scope: Scope, conn: Read):
        return reflections.view(conn, scope)

    @app.put("/api/reflections", response_model=s.Reflections)
    def save_reflection(body: s.ReflectionUpdate, scope: Scope, conn: Write):
        """과목 하나의 소감을 저장하거나 지운다."""
        return reflections.save(conn, scope, body.model_dump(), clock())

    @app.get("/api/reflections/effect", response_model=s.ReflectionEffect)
    def reflection_effect(term: s.TakenTerm, scope: Scope, conn: Read):
        return term_review.effect(conn, scope, course_engine, kst_date(), term)

    @app.get("/api/roadmaps", response_model=list[s.Roadmap])
    def list_roadmaps(scope: Scope, conn: Read):
        """대표 계획이 맨 앞이고 나머지는 최근에 고친 순서다."""
        return roadmaps.list_all(conn, scope)

    @app.post("/api/roadmaps", response_model=s.Roadmap, status_code=201)
    def create_roadmap(body: s.RoadmapCreate, scope: Scope, conn: Write):
        sessions.expect_student(scope, body.studentId)
        return roadmaps.create(conn, scope, body.model_dump(), clock())

    @app.get("/api/roadmaps/comparison", response_model=s.PlanComparison)
    def compare_roadmaps(scope: Scope, conn: Read, id: Annotated[list[str], Query(min_length=1, max_length=plan_checks.MAX_COMPARED)]):
        """저장한 계획을 세 개까지 같은 기준으로 점검해 나란히 본다."""
        return plan_checks.compare(conn, scope, id, clock())

    @app.get("/api/roadmaps/{roadmap_id}", response_model=s.Roadmap)
    def get_roadmap(roadmap_id: str, scope: Scope, conn: Read):
        return roadmaps.get(conn, scope, roadmap_id)

    @app.patch("/api/roadmaps/{roadmap_id}", response_model=s.Roadmap)
    def update_roadmap(roadmap_id: str, body: s.RoadmapUpdate, scope: Scope, conn: Write):
        return roadmaps.update(conn, scope, roadmap_id, body.model_dump(), clock())

    @app.get("/api/roadmaps/{roadmap_id}/versions", response_model=list[s.RoadmapVersion])
    def roadmap_versions(roadmap_id: str, scope: Scope, conn: Read):
        """저장본 이력. 최근 것부터 30개까지 남긴다."""
        return roadmaps.versions(conn, scope, roadmap_id)

    @app.patch("/api/roadmaps/{roadmap_id}/settings", response_model=s.Roadmap)
    def set_roadmap_settings(roadmap_id: str, body: s.RoadmapSettings, scope: Scope, conn: Write):
        return roadmaps.set_settings(conn, scope, roadmap_id, body.model_dump(exclude_unset=True))

    @app.delete("/api/roadmaps/{roadmap_id}", status_code=204)
    def delete_roadmap(roadmap_id: str, expectedVersion: int, scope: Scope, conn: Write):
        roadmaps.delete(conn, scope, roadmap_id, expectedVersion)

    # --- 로드맵 공개: 미리 보기 → 학생 확인 → 공개 → 다른 학생이 찾아 가져가기 ---

    @app.get("/api/roadmaps/{roadmap_id}/share", response_model=s.ShareDraft)
    def share_draft(roadmap_id: str, scope: Scope, conn: Read):
        """이 계획을 공개하면 다른 학생에게 보일 내용. 아직 아무것도 공개하지 않는다."""
        return shared_roadmaps.draft(conn, scope, roadmap_id, kst_date())

    @app.put("/api/roadmaps/{roadmap_id}/share", response_model=s.SharedRoadmap)
    def share_roadmap(roadmap_id: str, body: s.ShareInput, scope: Scope, conn: Write):
        return shared_roadmaps.publish(conn, scope, roadmap_id, body.model_dump(), kst_date(), clock())

    @app.delete("/api/roadmaps/{roadmap_id}/share", status_code=204)
    def withdraw_roadmap(roadmap_id: str, scope: Scope, conn: Write):
        shared_roadmaps.withdraw(conn, scope, roadmap_id)

    @app.get("/api/shared-roadmaps", response_model=s.SharedList)
    def browse_shared(scope: Scope, conn: Read, q: Annotated[str, Query(max_length=100)] = "", primary: str | None = None, secondary: str | None = None,
                      sort: Literal["imports", "views", "new"] = "imports"):
        """학생이 공개한 로드맵과, 학교 교육과정으로 만든 트랙 추천 로드맵."""
        return shared_roadmaps.browse(conn, scope, q, primary or None, secondary or None, sort)

    @app.get("/api/shared-roadmaps/{share_id}", response_model=s.SharedRoadmap)
    def view_shared(share_id: str, scope: Scope, conn: Write):
        return shared_roadmaps.view(conn, scope, share_id)

    @app.post("/api/shared-roadmaps/{share_id}/imports", response_model=s.Brought, status_code=201)
    def bring_shared(share_id: str, body: s.SameStudent, scope: Scope, conn: Write):
        """공개 로드맵으로 내 계획안을 새로 만든다. 지금 계획은 바꾸지 않는다."""
        sessions.expect_student(scope, body.studentId)
        return shared_roadmaps.bring(conn, scope, share_id, kst_date(), clock())

    @app.post("/api/shared-roadmaps/{share_id}/reports", status_code=204)
    def report_shared(share_id: str, body: s.SameStudent, scope: Scope, conn: Write):
        sessions.expect_student(scope, body.studentId)
        shared_roadmaps.report(conn, scope, share_id)

    def plan_options(body):
        """점검할 계획(items가 있으면 편집본)과 학점 상한. 보내지 않은 상한은 저장해 둔 값을 쓴다."""
        return {"engine": course_engine, "items": None if body.items is None else [item.model_dump() for item in body.items],
                "activities": None if body.activities is None else [activity.model_dump() for activity in body.activities],
                **({"max_credits": body.maxCredits} if "maxCredits" in body.model_fields_set else {})}

    @app.post("/api/roadmaps/{roadmap_id}/checks", response_model=s.Checks)
    def check_roadmap(roadmap_id: str, body: s.CheckRequest, scope: Scope, conn: Read):
        """저장본이나 편집본의 점검과 문제마다의 수정안. 아무것도 저장하지 않는다."""
        return plan_checks.check(conn, scope, roadmap_id, clock(), remaining_terms=body.remainingTerms, **plan_options(body))

    @app.post("/api/roadmaps/{roadmap_id}/fixes/explanation", response_model=s.FixExplanation)
    def explain_fixes(roadmap_id: str, body: s.FixQuestion, scope: Scope):
        """같은 계획을 다시 점검해 그 문제의 수정안을 설명한다. AI를 쓸 수 없으면 규칙이 계산한 값으로 설명한다."""
        return fix_advice.explain(settings.db_path, scope, settings.policy, clock, roadmap_id, body.key, assistant_call, **plan_options(body))

    @app.get("/api/today", response_model=s.Today)
    def today(scope: Scope, conn: Read, roadmapId: str | None = None):
        """roadmapId를 생략하면 대표 계획을 쓴다."""
        if roadmapId is None:
            if not (plan := roadmaps.main(conn, scope)):
                raise not_found("ROADMAP")
            roadmapId = plan["roadmapId"]
        return plan_checks.check(conn, scope, roadmapId, clock(), fixes=False)

    # --- 상담 자료 ---

    @app.get("/api/consultation", response_model=s.Consultation)
    def consultation_sheet(scope: Scope, conn: Read, roadmapId: str | None = None, grades: bool = False):
        """계획, 이수 현황, 부족 요건, 확인할 질문, 자료 기준일. roadmapId를 생략하면 대표 계획이고, 성적은 grades=true일 때만 넣는다."""
        return consultation.sheet(conn, scope, clock(), roadmapId, grades)

    @app.put("/api/consultation/notes")
    def save_consultation_notes(body: s.ConsultationNotes, scope: Scope, conn: Write) -> dict[str, list[str]]:
        return consultation.save_notes(conn, scope, body.model_dump(), clock())

    @app.post("/api/consultation/questions", response_model=s.ConsultationIdeas)
    def suggest_questions(body: s.ConsultationAsk, scope: Scope):
        """AI가 상담 질문을 더 제안한다. 학번·성적·들은 과목은 보내지 않는다."""
        return consultation.suggest(settings.db_path, scope, settings.policy, clock, body.model_dump(), assistant_call)

    # --- 로드맵 현황 ---

    @app.get("/api/progress", response_model=s.Progress)
    def plan_progress(scope: Scope, conn: Read):
        """대표 계획에 담은 과목과 활동을 어디까지 했는지, 학년마다 이수하고 계획한 것이 얼마인지."""
        return progress.view(conn, scope, kst_date())

    @app.put("/api/progress", response_model=s.Progress)
    def mark_progress(body: s.ProgressMark, scope: Scope, conn: Write):
        """계획한 것 하나에 신청, 마침을 표시한다. 과목은 실패와 취소도 표시하며, 그 과목은 계획의 학점에서 빠진다."""
        return progress.mark(conn, scope, body.model_dump(), kst_date(), clock())

    # --- 포트폴리오 ---

    @app.get("/api/portfolio", response_model=s.Portfolio)
    def portfolio_sheet(scope: Scope, conn: Read, grades: bool = False):
        """이수 결과, 활동, 역량의 근거와 학생이 쓴 글. 성적은 grades=true일 때만 넣는다."""
        return portfolio.view(conn, scope, clock(), grades)

    @app.put("/api/portfolio", response_model=s.PortfolioWriting)
    def save_portfolio(body: s.PortfolioUpdate, scope: Scope, conn: Write):
        return portfolio.save(conn, scope, body.model_dump(), clock())

    # --- 문서·작업 ---

    @app.post("/api/documents", response_model=s.Queued, status_code=202, openapi_extra={"requestBody": {
        "required": True, "content": {"multipart/form-data": {"schema": {
            "type": "object", "required": ["file", "courseId"],
            "properties": {"file": {"type": "string", "format": "binary"}, "courseId": {"type": "string"}}}}}}})
    async def upload(request: Request, scope: Scope):
        if scope.owner_id in uploading:
            raise ApiError(429, "UPLOAD_IN_PROGRESS", "이미 올리는 중인 파일이 있습니다.")
        uploading.add(scope.owner_id)
        try:
            async with request.form(max_files=1, max_fields=1) as form:
                file, course_id = form.get("file"), form.get("courseId")
                if not hasattr(file, "filename") or not isinstance(course_id, str):
                    raise ApiError(400, "INVALID_INPUT", "file과 courseId가 필요합니다.")

                def store():
                    with db.opened(settings.db_path) as conn:
                        return documents.store(conn, settings, scope, course_id, file.filename, file.file, clock())
                queued = await run_in_threadpool(store)
        finally:
            uploading.discard(scope.owner_id)
        worker.notify("extract")
        return queued

    @app.get("/api/documents", response_model=list[s.DocumentSummary])
    def list_documents(scope: Scope, conn: Read, courseId: str | None = None):
        return documents.list_all(conn, scope, courseId)

    @app.get("/api/documents/{document_id}", response_model=s.Document)
    def get_document(document_id: str, scope: Scope, conn: Read):
        return documents.get(conn, scope, document_id)

    @app.delete("/api/documents/{document_id}", status_code=204)
    def delete_document(document_id: str, scope: Scope, conn: Write):
        """파일·본문과 이 자료로 만든 문항·시도 기록까지 지운다. 되돌릴 수 없다."""
        documents.delete(conn, settings, scope, document_id)

    @app.post("/api/documents/{document_id}/retry", response_model=s.Queued, status_code=202)
    def retry_document(document_id: str, scope: Scope, conn: Write):
        queued = documents.retry(conn, scope, document_id, clock())
        worker.notify("extract")
        return queued

    @app.post("/api/documents/{document_id}/quests", response_model=s.Queued, status_code=202)
    def generate_quests(document_id: str, body: s.GenerateRequest, scope: Scope, conn: Write):
        queued = quests.request_generation(conn, settings, model_call_factory, scope, document_id,
                                           body.pageNumbers, clock())
        worker.notify("generate")
        return queued

    @app.get("/api/jobs/{job_id}", response_model=s.Job)
    def get_job(job_id: str, scope: Scope, conn: Read):
        return quests.job(conn, scope, job_id)

    # --- 문항·풀이 ---

    @app.get("/api/documents/{document_id}/quests", response_model=list[s.QuestReview])
    def review_list(document_id: str, scope: Scope, conn: Read):
        return quests.list_review(conn, settings, scope, document_id)

    @app.get("/api/quests/{quest_id}", response_model=s.QuestReview)
    def review(quest_id: str, scope: Scope, conn: Read):
        return quests.get_review(conn, settings, scope, quest_id)

    @app.patch("/api/quests/{quest_id}", response_model=s.QuestReview)
    def edit_quest(quest_id: str, body: s.QuestEdit, scope: Scope, conn: Write):
        changes = body.model_dump(exclude_unset=True, exclude={"expectedVersion"})
        if not changes:
            raise ApiError(400, "INVALID_INPUT", "바꿀 내용이 없습니다.")
        return quests.edit(conn, settings, scope, quest_id, body.expectedVersion, changes, clock())

    @app.post("/api/quests/{quest_id}/approve", response_model=s.QuestReview)
    def approve_quest(quest_id: str, body: s.ApproveRequest, scope: Scope, conn: Write):
        return quests.approve(conn, settings, scope, quest_id, body.expectedVersion, clock())

    @app.get("/api/courses/{course_id}/quests", response_model=list[s.QuestPlay])
    def play_list(course_id: str, scope: Scope, conn: Read):
        return quests.playable(conn, scope, course_id)

    @app.post("/api/attempts", response_model=s.Attempt, status_code=201,
              responses={200: {"model": s.Attempt, "description": "같은 clientRequestId로 이미 저장된 시도"}})
    def submit_attempt(body: s.AttemptRequest, response: Response, scope: Scope, conn: Write):
        attempt, created = attempts.submit(conn, scope, body.questId, body.questVersion, body.selectedOptionId,
                                           body.clientRequestId, clock())
        if not created:
            response.status_code = 200
        return attempt

    @app.get("/api/attempts", response_model=list[s.Attempt])
    def list_attempts(scope: Scope, conn: Read, courseId: str | None = None):
        return attempts.list_all(conn, scope, courseId)

    @app.get("/api/attempts/{attempt_id}", response_model=s.Attempt)
    def get_attempt(attempt_id: str, scope: Scope, conn: Read):
        return attempts.get(conn, scope, attempt_id)

    # --- 운영 ---

    @app.get("/api/operations", response_model=s.Operations)
    def operations_overview(scope: Scope, conn: Read):
        """학생들의 로드맵과 사용을 모아 센 것. 운영자로 정한 계정만 볼 수 있고, 시연에서는 가상 학생의 기록을 센다."""
        pages.save()
        return operations.overview(operations.records(conn, scope, settings, clock()), operations.role(conn, scope, settings) == "sample")

    def table(name, text):
        return Response(text, media_type="text/csv", headers={"content-disposition": f'attachment; filename="{name}.csv"'})

    @app.get("/api/operations/roadmaps.csv", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
    def operations_roadmaps(scope: Scope, conn: Read):
        """대표 계획에 담은 과목을 한 줄씩. 누구의 계획인지 알 수 있는 값은 없다."""
        return table("trackfit-roadmaps", operations.roadmaps_csv(operations.records(conn, scope, settings, clock())))

    @app.get("/api/operations/usage.csv", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
    def operations_usage(scope: Scope, conn: Read):
        """날짜와 화면마다 쓴 학생 수."""
        pages.save()
        return table("trackfit-usage", operations.usage_csv(operations.records(conn, scope, settings, clock())))

    @app.get("/api/operations/materials", response_model=s.Materials)
    def operations_materials(scope: Scope, conn: Read):
        """올린 로드맵과 과목 목록, 그리고 앱이 쓰는 학사 자료가 어디까지 있는지."""
        return materials.overview(conn, scope, settings, clock())

    @app.get("/api/operations/templates/{name}.csv", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
    def operations_template(name: Literal["roadmap", "catalog"], scope: Scope):
        """올릴 표의 양식. 그대로 올려 볼 수 있다."""
        return table(f"trackfit-{name}", materials.template(name))

    @app.post("/api/operations/roadmaps", response_model=s.RoadmapUpload)
    async def upload_center_roadmap(
            scope: Scope, file: UploadFile, label: Annotated[s.CenterLabel, Form()], title: Annotated[s.ShareTitle, Form()], job: Annotated[s.ShareJob, Form()] = "",
            intro: Annotated[s.ShareIntro, Form()] = "", primary: Annotated[str, Form()] = "", secondary: Annotated[str, Form()] = "", save: Annotated[bool, Form()] = False):
        """표 파일 하나를 로드맵 하나로 읽어 미리 보여 준다. save를 함께 보내면 학생에게 공개한다. 고칠 곳이 있으면 공개하지 않는다."""
        def work():
            with pool.opened() as conn:
                return materials.upload_roadmap(conn, scope, settings, file.file.read(history_import.MAX_BYTES + 1), file.filename,
                                                {"label": label, "title": title, "job": job, "intro": intro, "tracks": [primary, secondary]}, save, clock())
        return await in_turn(work)

    @app.delete("/api/operations/roadmaps/{share_id}", status_code=204)
    def remove_center_roadmap(share_id: str, scope: Scope, conn: Write):
        materials.remove_roadmap(conn, scope, settings, share_id)

    @app.post("/api/operations/catalogs", response_model=s.CatalogUpload)
    async def upload_center_catalog(scope: Scope, file: UploadFile, term: Annotated[s.Term, Form()], sourceUrl: Annotated[s.HttpsUrl | Literal[""], Form()] = "",
                                    save: Annotated[bool, Form()] = False):
        """한 학기의 과목 목록을 읽어 무엇이 바뀌는지 센다. save를 함께 보내면 넣는다. 시연에서는 넣지 않는다."""
        def work():
            with pool.opened() as conn:
                return materials.upload_catalog(conn, scope, settings, file.file.read(history_import.MAX_BYTES + 1), file.filename, term, sourceUrl, save, clock())
        return await in_turn(work)

    @app.get("/api/operations/catalogs/{catalog_id}.csv", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
    def operations_catalog(catalog_id: str, scope: Scope, conn: Read):
        """지금 들어 있는 과목 목록. 내려받아 고친 뒤 다시 올릴 수 있다."""
        return table(f"trackfit-catalog-{catalog_id}", materials.catalog_csv(conn, scope, settings, catalog_id))

    # --- 프런트 정적 파일(설정했을 때만). 화면 경로 새로고침은 index.html로 답한다. ---

    @app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
    def unknown_api(path: str):
        raise ApiError(404, "NOT_FOUND", "없는 API 경로입니다.")

    if settings.frontend_dist:
        dist = settings.frontend_dist.resolve()
        # 처음 여는 학생은 글꼴 조각 등 파일을 50개쯤 받는다. 이름에 내용 해시가 붙어 바뀌지 않으므로 디스크 대신 메모리(8MB쯤)에서 준다.
        assets = {f"assets/{file.name}": file.read_bytes() for file in (dist / "assets").glob("*") if file.is_file()}

        @app.get("/{path:path}", include_in_schema=False)
        async def frontend(path: str):
            # 배포하면 바로 새 화면이 열리게 첫 문서는 늘 다시 확인하고, assets는 다시 받지 않게 한다.
            if path in assets:
                return Response(assets[path], media_type=guess_type(path)[0] or "text/plain", headers={**PAGE_HEADERS, "cache-control": "public, max-age=31536000, immutable"})
            file = (dist / path).resolve()
            if not (file.is_relative_to(dist) and file.is_file()):
                file = dist / "index.html"
            return FileResponse(file, headers={**PAGE_HEADERS, **({"cache-control": "no-cache"} if file.name == "index.html" else {})})

    return app


def connected_app():
    """실행용 앱. 원광 과목 추천 엔진을 연결한다. 검사는 create_app에 가짜 엔진이나 None을 넣는다."""
    settings = Settings()
    return create_app(settings, course_engine=create_course_engine(settings.db_path, settings.data_dir / "course-objectives.json"),
                      program_fetch=program_catalog.fetch if settings.program_refresh else None)


app = connected_app()
