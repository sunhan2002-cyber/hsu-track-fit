"""신입생 1,400명이 함께 쓰는 상황(OT 평가 기준 2번). 빠르기는 기계마다 달라 재지 않고, 빨라지게 한 방법이 틀린 값을 내거나 남의 것을 섞지 않는지 본다."""
import asyncio
from copy import deepcopy
import json
import sqlite3
import threading
import time
from unittest.mock import patch

from server import catalog, db, roadmaps, sessions
from server.errors import ApiError
from tests.server.support import STUDENT_1, STUDENT_2, ServerCase
from tests.server.test_catalog import official
from tests.server.test_real_account_checks import RealAccountCase

CUSTOM = {"title": "합성 직접 적은 과목", "professor": None, "section": None, "credits": 3, "category": "major_elective", "trackSlot": None}


def together(*calls):
    """한꺼번에 부르고 결과를 부른 순서대로 돌려준다."""
    results = [None] * len(calls)

    def run(n):
        results[n] = calls[n]()
    threads = [threading.Thread(target=run, args=(n,)) for n in range(len(calls))]
    [t.start() for t in threads], [t.join() for t in threads]
    return results


class SharedListTests(RealAccountCase):
    def opened(self):
        return db.opened(self.settings.db_path)

    def scope(self, client):
        return sessions.resolve(self.conn, client.cookies[sessions.COOKIE], self.clock())

    def custom(self, client, **changes):
        return self.ok(client.post("/api/custom-courses", json={"studentId": self.ok(client.get("/api/students/me"))["studentId"], **CUSTOM, **changes}), 201)["courseId"]

    def test_the_list_is_read_once_until_a_new_one_is_loaded(self):
        others = [self.session(STUDENT_2), self.register("student2"), self.register("student3", year=1, cohortYear=2026, trackNames=[])]
        with patch("server.catalog._listed", wraps=catalog._listed) as read:
            for client in (self.client, *others):
                self.ok(client.get("/api/catalog"))
                client.get("/api/graduation")
            self.assertEqual(1, read.call_count)
            self.clock.advance(minutes=1)
            with self.opened() as conn, db.transaction(conn):
                catalog.load(conn, catalog.parse(official("2027-1")), self.clock())
            courses = {c["courseId"]: c for c in self.ok(self.client.get("/api/catalog"))["courses"]}
            self.assertEqual(["2027-1"], [o["term"] for o in courses["TEST-101"]["offerings"]])
            self.assertEqual(2, read.call_count)

    def test_nothing_changes_what_everyone_shares(self):
        demo, fresh = self.session(STUDENT_2), self.register("student2", year=1, cohortYear=2026, trackNames=[])
        clients = (self.client, demo, fresh)
        for client in clients:
            self.custom(client)
        seen = [self.ok(client.get("/api/catalog")) for client in clients]
        with self.opened() as conn:
            kept = catalog.shared(conn)
        before = deepcopy(kept)
        self.assertEqual(3, len(before["described"]))  # 트랙 둘, 시연 학생의 트랙, 트랙 없음
        asked = [path for path, methods in self.app.openapi()["paths"].items() if "get" in methods and "{" not in path]
        self.assertGreater(len(asked), 25)
        for client, courses in zip(clients, seen):
            for path in asked:
                self.assertLess(client.get(path, params={"term": "2026-2", "combo": "V021-V022"}).status_code, 500, path)
            plan = self.ok(client.post("/api/roadmaps", json={"items": [{"courseId": c["courseId"], "term": "2027-1"} for c in courses["courses"][:5]]}), 201)
            body = {"items": [{k: i[k] for k in ("itemId", "courseId", "term", "kind", "status")} for i in plan["items"]], "activities": []}
            self.ok(client.post(f"/api/roadmaps/{plan['roadmapId']}/checks", json=body))
        with self.opened() as conn:
            self.assertIs(kept, catalog.shared(conn))
        self.assertEqual(before, {**kept, "described": {tracks: kept["described"][tracks] for tracks in before["described"]}})
        self.assertEqual(seen, [self.ok(client.get("/api/catalog")) for client in clients])

    def test_a_request_reads_only_its_own_student(self):
        other = self.register("student2")
        mine, theirs = self.custom(self.client), self.custom(other)
        with self.opened() as self.conn:
            data = roadmaps.dataset(self.conn, self.scope(self.client))
            self.assertEqual([self.ok(self.client.get("/api/students/me"))["studentId"]], [s["studentId"] for s in data["students"]])
            self.assertEqual([mine], [c["courseId"] for c in data["courses"] if c.get("custom")])
            without = roadmaps.dataset(self.conn)
        self.assertEqual((True, []), (all(s["isSynthetic"] for s in without["students"]), [c for c in without["courses"] if c.get("custom")]))
        self.assertGreater(len(without["students"]), 1)
        self.assertNotIn(theirs, [c["courseId"] for c in self.ok(self.client.get("/api/catalog"))["courses"]])
        self.fails(self.client.post("/api/roadmaps", json={"items": [{"courseId": theirs, "term": "2027-1"}]}), 400, "UNKNOWN_COURSE")

    def test_kept_descriptions_do_not_pile_up(self):
        with self.opened() as conn:
            for number in range(40):
                student = {"primaryTrackCode": f"V{number:03}", "secondaryTrackCode": "V024"}
                self.assertIs(catalog.describe(conn, student), catalog.describe(conn, student))
            self.assertLessEqual(len(catalog.shared(conn)["described"]), 32)
            slots = [catalog.describe(conn, {key: "V024"})["V024901"]["trackSlot"] for key in ("primaryTrackCode", "secondaryTrackCode")]
            self.assertEqual([1, 2], slots)


    def test_two_stores_never_share(self):
        """과목 목록을 한 번도 넣지 않은 저장소끼리는 적재 기록이 같다."""
        stores = [self.settings.data_dir / f"other-{n}.sqlite3" for n in range(2)]
        for n, path in enumerate(stores):
            db.migrate(path)
            with db.opened(path) as conn:
                conn.execute("INSERT INTO courses VALUES (?, ?)", (f"ONLY-{n}", json.dumps({"courseId": f"ONLY-{n}", "title": "합성", "credits": 3, "sourceStatus": "synthetic"})))
        for n, path in enumerate(stores):
            with db.opened(path) as conn:
                self.assertEqual([f"ONLY-{n}"], [c["courseId"] for c in catalog.shared(conn)["data"]["courses"]])


class TogetherTests(ServerCase):
    def test_only_one_of_many_saves_of_the_same_plan_is_kept(self):
        client = self.session()
        plan = self.ok(client.post("/api/roadmaps", json={"items": []}), 201)
        url = f"/api/roadmaps/{plan['roadmapId']}"
        terms = [f"{2027 + n // 2}-{1 + n % 2}" for n in range(8)]
        answers = together(*(lambda term=term: client.patch(url, json={"expectedVersion": 1, "items": [{"courseId": "SYN-COURSE-01", "term": term}]}) for term in terms))
        self.assertEqual([200] + [409] * 7, sorted(a.status_code for a in answers))
        won = next(a.json() for a in answers if a.status_code == 200)
        now = self.ok(client.get(url))
        self.assertEqual((2, won["items"]), (now["version"], now["items"]))
        self.assertEqual({2}, {a.json()["details"]["currentVersion"] for a in answers if a.status_code == 409})
        self.assertEqual([2, 1], [v["version"] for v in self.ok(client.get(f"{url}/versions"))])

    def test_many_students_saving_at_once_all_keep_their_own(self):
        clients = [self.session() for _ in range(12)]
        plans = [self.ok(c.post("/api/roadmaps", json={"items": []}), 201) for c in clients]
        terms = [f"{2027 + n // 2}-{1 + n % 2}" for n in range(12)]
        answers = together(*(lambda c=c, p=p, term=term: c.patch(f"/api/roadmaps/{p['roadmapId']}", json={"expectedVersion": 1, "items": [{"courseId": "SYN-COURSE-01", "term": term}]})
                             for c, p, term in zip(clients, plans, terms)))
        self.assertEqual([200] * 12, [a.status_code for a in answers])
        self.assertEqual(terms, [self.ok(c.get(f"/api/roadmaps/{p['roadmapId']}"))["items"][0]["term"] for c, p in zip(clients, plans)])

    def login(self, name, **headers):
        return self.server.post("/api/auth/login", json={"username": name, "password": "wrong-password-1"}, headers=headers)

    def calls(self, count, call):
        """같은 서버에 count개를 한꺼번에 보낸다. 답을 기다리지 않고 (모으는 목록, 모두 끝나기를 기다리는 함수)를 준다."""
        answers = []
        threads = [threading.Thread(target=lambda n=n: answers.append(call(n).status_code)) for n in range(count)]
        [t.start() for t in threads]
        return answers, lambda: [t.join() for t in threads]

    def held(self):
        """부르면 멈춰 있는 함수. (멈출 함수, 한꺼번에 멈춰 있던 가장 많은 수, 놓아주는 신호)"""
        state, lock, go = {"now": 0, "most": 0}, threading.Lock(), threading.Event()

        def wait(*args, **kwargs):
            with lock:
                state["now"] += 1
                state["most"] = max(state["most"], state["now"])
            go.wait(20)
            with lock:
                state["now"] -= 1
            return []
        return wait, state, go

    def signed(self):
        return {"cookie": f"trackfit_session={self.session().cookies['trackfit_session']}"}

    def still_answers(self, state, count):
        """count개가 멈춰 있을 때까지 기다린 뒤, 그동안 다른 요청이 바로 답을 받는지 본다."""
        deadline = time.monotonic() + 10
        while state["now"] < count and time.monotonic() < deadline:
            time.sleep(0.01)
        time.sleep(0.2)
        started = time.monotonic()
        self.assertEqual(200, self.server.get("/api/auth/profile-options").status_code)
        self.assertLess(time.monotonic() - started, 5)

    def test_password_checks_wait_without_holding_others(self):
        slow, state, go = self.held()
        with patch("server.accounts.password_hash", lambda password, salt=None: slow() or "scrypt$00$00"):
            answers, finish = self.calls(50, lambda n: self.login(f"nobody-{n}"))  # 모두가 함께 쓰는 일꾼(40)보다 많다.
            try:
                self.still_answers(state, 2)
            finally:
                go.set()
                finish()
        self.assertEqual((2, [401] * 50), (state["most"], answers))

    def test_waiting_requests_hold_no_connection(self):
        """1,400명이 동시에 누르면 차례를 기다리는 요청마다 연결을 쥐어 메모리가 1GB를 넘었다."""
        mine = self.signed()
        slow, state, go = self.held()
        opened, real = [], db.connect
        with patch("server.roadmaps.list_all", slow), patch("server.db.connect", lambda path: opened.append(path) or real(path)):
            answers, finish = self.calls(60, lambda n: self.server.get("/api/roadmaps", headers=mine))
            try:
                self.still_answers(state, 16)
                self.assertLess(len(opened), 30)
            finally:
                go.set()
                finish()
        self.assertEqual((16, [200] * 60), (state["most"], answers))

    def test_a_slow_receiver_does_not_hold_a_place(self):
        """느린 휴대폰 열여섯 대가 답을 받는 동안 다른 학생이 기다리면 안 된다."""
        cookie = self.signed()["cookie"].encode()

        async def ask(method, path, body):
            began, stuck = [], asyncio.Event()

            async def receive():
                return {"type": "http.request", "body": body, "more_body": False}

            async def send(message):
                if message["type"] == "http.response.start":
                    began.append(message["status"])
                await stuck.wait()
            scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method, "scheme": "http", "path": path, "raw_path": path.encode(),
                     "query_string": b"", "root_path": "", "headers": [(b"cookie", cookie), (b"content-type", b"application/json")], "client": ("test", 1), "server": ("testserver", 80)}
            asked = [asyncio.create_task(self.app(dict(scope), receive, send)) for _ in range(30)]
            for _ in range(250):
                if len(began) == 30:
                    break
                await asyncio.sleep(0.02)
            answered = list(began)  # 아무도 다 받지 못한 지금까지 답이 나간 것
            stuck.set()
            await asyncio.gather(*asked)
            return answered

        async def both():  # 배포 서버처럼 이벤트 루프 하나에서 부른다.
            return await ask("GET", "/api/roadmaps", b""), await ask("POST", "/api/demo/sessions", json.dumps({"studentId": STUDENT_1}).encode())
        self.assertEqual(([200] * 30, [201] * 30), asyncio.run(both()))

    def test_waiting_for_the_school_site_does_not_stop_others(self):
        each = [self.signed() for _ in range(45)]  # 모두가 함께 쓰는 일꾼(40)보다 많다.
        for path, fetch in (("/api/school-records/preview", "server.school_records.fetch"), ("/api/eclass/preview", "server.eclass.fetch")):
            slow, state, go = self.held()
            with self.subTest(path), patch(fetch, side_effect=lambda *args: slow() or (_ for _ in ()).throw(ApiError(502, "SCHOOL_DOWN", "합성 오류"))):
                answers, finish = self.calls(45, lambda n: self.server.post(path, json={"username": "synthetic", "password": "synthetic"}, headers=each[n]))
                try:
                    self.still_answers(state, 16)
                finally:
                    go.set()
                    finish()
                self.assertEqual((16, [502] * 45), (state["most"], answers))

    def test_grade_files_wait_their_turn(self):
        each = [self.signed() for _ in range(3)]
        running, most = 0, 0

        def read(data, filename):
            nonlocal running, most
            running += 1
            most = max(most, running)
            time.sleep(0.3)
            running -= 1
            return {"courses": []}

        def send(n):
            return self.server.post("/api/history/import-preview", data={"studentId": STUDENT_1}, files={"file": ("a.pdf", b"x")}, headers=each[n])
        with patch("server.history_import.isolated_preview", read):
            self.assertEqual([200] * 3, [a.status_code for a in together(*(lambda n=n: send(n) for n in range(3)))])
            self.assertEqual(1, most)
            with patch("server.history_import.WAIT_SECONDS", 0.05):
                answers = together(*(lambda n=n: send(n) for n in range(2)))
        self.assertEqual([200, 429], sorted(a.status_code for a in answers))
        self.fails(next(a for a in answers if a.status_code == 429), 429, "HISTORY_IMPORT_BUSY")

    def test_sign_in_limit_counts_the_real_address(self):
        """배포 서버에서는 모두가 중계 서버 주소로 보인다. 한 사람이 여러 번 틀려도 다른 학생이 막히면 안 된다."""
        here, there = {"cf-connecting-ip": "203.0.113.7"}, {"cf-connecting-ip": "203.0.113.8"}
        with patch("server.accounts.password_hash", lambda password, salt=None: "scrypt$00$00"):
            self.assertEqual(401, self.login("nobody-0", **here).status_code)
            with db.opened(self.settings.db_path) as conn:
                conn.execute("UPDATE auth_limits SET attempts = 1400 WHERE attempts = 1")  # 같은 주소로 보이는 신입생이 모두 한 번씩 시도했다.
            self.assertEqual(401, self.login("nobody-1", **here).status_code)
            with db.opened(self.settings.db_path) as conn:
                conn.execute("UPDATE auth_limits SET attempts = 3000 WHERE attempts = 1401")
            self.fails(self.login("nobody-2", **here), 429, "AUTH_RATE_LIMIT")
            self.assertEqual(401, self.login("nobody-3", **there).status_code)
            self.assertEqual(401, self.login("nobody-4").status_code)


class PoolTests(ServerCase):
    def test_connections_are_used_again_but_never_half_done(self):
        pool = db.Pool(self.settings.db_path, keep=2)
        with pool.opened() as first:
            first.execute("SELECT 1")
        with self.assertRaises(KeyError), pool.opened() as again:
            self.assertIs(first, again)
            again.execute("BEGIN")
            raise KeyError
        with self.assertRaises(sqlite3.ProgrammingError):  # 끝나지 않은 일이 남아 있어 닫았다.
            first.execute("SELECT 1")
        started = time.monotonic()
        with pool.opened() as one, pool.opened() as two, pool.opened() as three:
            self.assertEqual(3, len({id(one), id(two), id(three)}))
        self.assertEqual(2, pool.idle.qsize())
        self.assertLess(time.monotonic() - started, 2)  # 남길 자리가 없으면 기다리지 않고 닫는다.
        with pool.opened() as last:
            pool.close()
            last.execute("SELECT 1")
        self.assertEqual(0, pool.idle.qsize())
        with self.assertRaises(sqlite3.ProgrammingError):
            last.execute("SELECT 1")

    def test_nothing_stays_open_after_the_server_stops(self):
        made, real = [], db.connect

        def connect(path):
            made.append(real(path))
            return made[-1]
        with patch("server.db.connect", connect):
            self.session().get("/api/roadmaps")
            self.shutdown()
        self.assertTrue(made)
        for conn in made:
            with self.assertRaises(sqlite3.ProgrammingError):
                conn.execute("SELECT 1")

    def test_a_failed_request_leaves_nothing_behind(self):
        client = self.session()
        plan = self.ok(client.post("/api/roadmaps", json={"items": []}), 201)
        url, before = f"/api/roadmaps/{plan['roadmapId']}", self.dump()
        for _ in range(3):
            self.fails(client.patch(url, json={"expectedVersion": 1, "items": [{"courseId": "NO-SUCH", "term": "2027-1"}]}), 400, "UNKNOWN_COURSE")
        self.assertEqual(before, self.dump())
        self.ok(client.patch(url, json={"expectedVersion": 1, "items": []}))
