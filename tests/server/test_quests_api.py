"""W1R2-JG-06·07·08: 생성·원장·검수·버전·채점·시도·재시작."""
import logging
import os
import threading
from unittest.mock import patch

from server import contract, db
from tests.server import fakes
from tests.server.support import COURSE_1, COURSE_2, FAKE_KEY, STUDENT_2, ServerCase

NANO = 1_000_000_000


class GenerationTests(ServerCase):
    def use(self, factory):
        """서버를 같은 DB로 다시 띄우면서 가짜 어댑터를 바꾼다."""
        cookies = dict(self.client.cookies)
        self.shutdown()
        self.factory = factory
        self.boot()
        self.client = self.guest()
        self.client.cookies.update(cookies)

    def setUp(self):
        super().setUp()
        self.client = self.session()
        self.document = self.ready_document(self.client)

    def run_job(self, pages=(1,)):
        return self.wait(self.client, self.ok(self.generate(self.client, self.document, pages), 202)["jobId"])

    def ledger(self):
        return self.sql("SELECT * FROM ai_ledger ORDER BY rowid")

    def test_success_creates_three_drafts_and_settles_real_cost(self):
        job = self.run_job((2,))
        self.assertEqual(("generate", 3), (job["stage"], len(job["questIds"])))
        quests = self.ok(self.client.get(f"/api/documents/{self.document}/quests"))
        self.assertEqual(job["questIds"], [q["questId"] for q in quests])
        for quest in quests:
            self.assertEqual(("draft", 1, [], 3, 2), (quest["status"], quest["version"], quest["validationErrors"],
                                                     len(quest["options"]), quest["sources"][0]["pageNumber"]))
        self.assertEqual(3, len({q["objectiveId"] for q in quests}))
        entry = self.ledger()[0]
        self.assertEqual(("settled", 1000 * 750 + 1000 * 4500, "resp_fake"), (entry["status"], entry["charged_nano"], entry["request_id"]))

    def test_failures_never_create_quests(self):
        for factory, code, ledger in ((fakes.fake_bad_quote, "INVALID_MODEL_OUTPUT", "settled"),
                                      (fakes.fake_two_options, "INVALID_MODEL_OUTPUT", "settled"),
                                      (fakes.fake_rate_limit, "MODEL_RATE_LIMIT", "retained"),
                                      (fakes.fake_too_long, "INPUT_TOO_LARGE", "released")):
            with self.subTest(code=code, ledger=ledger):
                self.use(factory)
                job = self.run_job()
                self.assertEqual(("failed", code, []), (job["status"], job["errorCode"], job["questIds"]))
                self.assertEqual(ledger, self.ledger()[-1]["status"])
        self.assertEqual([], self.ok(self.client.get(f"/api/documents/{self.document}/quests")))

    def test_hang_is_killed_and_reservation_is_kept(self):
        self.settings.policy["openai"]["requestTimeoutSeconds"] = 0
        self.use(fakes.fake_hang)
        self.assertEqual("MODEL_TIMEOUT", self.run_job()["errorCode"])
        self.assertEqual(("retained", 0.04 * NANO), (self.ledger()[0]["status"], self.ledger()[0]["charged_nano"]))

    def test_unknown_cost_blocks_every_new_call(self):
        self.use(fakes.fake_no_usage)
        self.assertEqual("succeeded", self.run_job()["status"])
        self.assertEqual("review", self.ledger()[0]["status"])
        self.use(fakes.fake_ok)
        self.fails(self.generate(self.client, self.document), 503, "AI_LEDGER_REVIEW_REQUIRED")

    def test_unready_adapter_and_missing_key_are_refused_before_any_job(self):
        self.use(fakes.fake_old_signature)
        self.assertEqual("AI_ADAPTER_NOT_READY", self.ok(self.client.get("/api/health"))["aiStatus"])
        self.fails(self.generate(self.client, self.document), 503, "AI_ADAPTER_NOT_READY")
        self.use(fakes.fake_ok)
        with patch.dict("os.environ"):
            del os.environ["OPENAI_API_KEY"]
            self.fails(self.generate(self.client, self.document), 503, "AI_NOT_CONFIGURED")
        self.assertEqual([], self.ledger())

    def test_page_selection(self):
        for pages in ((9,), (1, 2, 3, 4, 5, 6), (0,)):
            self.fails(self.generate(self.client, self.document, pages), 400, "INVALID_PAGES")
        self.fails(self.generate(self.client, self.document, ()), 400, "INVALID_INPUT")

    def spend(self, usd, date="2026-12-15", owner="someone", job="past"):
        with db.opened(self.settings.db_path) as conn:
            conn.execute("INSERT INTO ai_ledger (job_id, owner_id, kst_date, status, charged_nano, created_at) "
                         "VALUES (?, ?, ?, 'settled', ?, '')", (job, owner, date, round(usd * NANO)))

    def test_budget_caps(self):
        for usd, date, now_days, allowed in ((0.96, "2026-12-15", 0, True), (0.97, "2026-12-15", 0, False),
                                             (2.97, "2026-12-15", 2, False), (2.97, "2026-12-15", 8, True),
                                             (9.97, "2026-12-15", 8, False)):
            with self.subTest(usd=usd, days=now_days), patch("server.worker.Worker._claim", return_value=None):
                with db.opened(self.settings.db_path) as conn:
                    conn.execute("DELETE FROM ai_ledger")
                    conn.execute("DELETE FROM jobs WHERE stage = 'generate'")
                self.spend(usd, date)
                self.clock.advance(days=now_days)
                response = self.generate(self.client, self.document)
                self.clock.advance(days=-now_days)
                if allowed:
                    self.ok(response, 202)
                else:
                    self.fails(response, 429, "AI_BUDGET_EXCEEDED")

    def test_daily_request_counts(self):
        owner = self.sql("SELECT owner_id FROM sessions")[0]["owner_id"]
        for n in range(10):
            self.spend(0, owner=owner, job=f"mine{n}")
        self.fails(self.generate(self.client, self.document), 429, "AI_DAILY_LIMIT")
        self.clock.advance(hours=15)  # KST 자정이 지나면 새 날이다.
        self.assertEqual("succeeded", self.run_job()["status"])
        for n in range(49):
            self.spend(0, date="2026-12-16", job=f"all{n}")
        self.fails(self.generate(self.client, self.document), 429, "AI_DAILY_LIMIT")

    def test_duplicate_running_request_is_one_job(self):
        with patch("server.worker.Worker._claim", return_value=None):
            results = []
            threads = [threading.Thread(target=lambda: results.append(self.generate(self.client, self.document).json()["jobId"])) for _ in range(5)]
            [t.start() for t in threads], [t.join() for t in threads]
            self.assertEqual(1, len(set(results)))
            self.assertEqual(1, len(self.ledger()))
            # 대기 중 시간초과는 호출 전이므로 예약금을 돌려준다.
            self.clock.advance(seconds=31)
            self.assertEqual("QUEUE_TIMEOUT", self.wait(self.client, results[0])["errorCode"])
            self.assertEqual(("released", 0), (self.ledger()[0]["status"], self.ledger()[0]["charged_nano"]))

    def test_restart_never_reruns_generation(self):
        with patch("server.worker.Worker._claim", return_value=None):
            jobs = [self.ok(self.generate(self.client, self.document, (p,)), 202)["jobId"] for p in (1, 2)]
            # 이전 worker가 끝난 뒤에 patch를 푼다. 먼저 풀면 2번 작업을 실제로 집어 가 running이 된다.
            self.shutdown()
        with db.opened(self.settings.db_path) as conn:
            conn.execute("UPDATE jobs SET status = 'running' WHERE job_id = ?", (jobs[0],))
        self.use(fakes.fake_ok)
        for job_id in jobs:
            self.assertEqual("INTERRUPTED", self.ok(self.client.get(f"/api/jobs/{job_id}"))["errorCode"])
        self.assertEqual(["retained", "released"], [e["status"] for e in self.ledger()])
        self.assertEqual([], self.ok(self.client.get(f"/api/documents/{self.document}/quests")))


class ReviewAndAttemptTests(ServerCase):
    def setUp(self):
        super().setUp()
        self.client = self.session()

    def edit(self, quest, version, **changes):
        return self.client.patch(f"/api/quests/{quest['questId']}", json={"expectedVersion": version, **changes})

    def approve(self, quest, version):
        return self.client.post(f"/api/quests/{quest['questId']}/approve", json={"expectedVersion": version})

    def playable(self, course=COURSE_1):
        return self.ok(self.client.get(f"/api/courses/{course}/quests"))

    def test_invalid_source_cannot_be_approved_until_fixed(self):
        quest = self.drafts(self.client)[0]
        self.assertEqual([], self.playable())
        self.fails(self.answer(self.client, quest), 409, "QUEST_NOT_APPROVED")
        cases = (({"sources": [{"pageNumber": 99, "quote": "x"}]}, "INVALID_SOURCE_PAGE"),
                 ({"sources": [{"pageNumber": 2, "quote": quest["sources"][0]["quote"]}]}, "SOURCE_QUOTE_NOT_FOUND"),
                 ({"sources": quest["sources"], "correctOptionId": "missing"}, "MISSING_CORRECT_OPTION"),
                 ({"correctOptionId": "a", "options": quest["options"][:2]}, "OPTION_COUNT"))
        for version, (change, code) in enumerate(cases, 1):
            edited = self.ok(self.edit(quest, version, **change))
            self.assertEqual((version + 1, "draft", [code]), (edited["version"], edited["status"], edited["validationErrors"]))
            self.assertEqual({"errors": [code]}, self.fails(self.approve(quest, version + 1), 422, "QUEST_INVALID")["details"])
        self.assertEqual([], self.playable())
        self.ok(self.edit(quest, 5, options=quest["options"]))
        self.assertEqual("approved", self.ok(self.approve(quest, 6))["status"])
        self.assertEqual([6], [q["version"] for q in self.playable()])

    def test_versions_conflict_and_empty_edit(self):
        quest = self.drafts(self.client)[0]
        self.ok(self.edit(quest, 1, prompt="새 질문"))
        self.fails(self.edit(quest, 1, prompt="늦은 수정"), 409, "VERSION_CONFLICT")
        self.fails(self.approve(quest, 1), 409, "VERSION_CONFLICT")
        self.fails(self.edit(quest, 2), 400, "INVALID_INPUT")
        self.fails(self.edit(quest, 2, prompt=None), 400, "INVALID_INPUT")
        self.fails(self.edit(quest, 2, status="approved"), 400, "INVALID_INPUT")

    def test_play_response_hides_answer(self):
        self.approved(self.client)
        body = self.client.get(f"/api/courses/{COURSE_1}/quests").text
        quest = self.playable()[0]
        self.assertEqual({"questId", "version", "courseId", "documentId", "prompt", "options", "sources"}, set(quest))
        self.assertEqual([{"pageNumber": 1}], quest["sources"])
        for secret in ("correctOptionId", "비밀해설", "explanation", "quote"):
            self.assertNotIn(secret, body)

    def test_server_grades_and_ignores_client_claims(self):
        quest = self.approved(self.client)
        wrong = self.ok(self.answer(self.client, quest, "b", "w", isCorrect=True, correctOptionId="b", studentId=STUDENT_2), 201)
        right = self.ok(self.answer(self.client, quest, "a", "r", isCorrect=False), 201)
        self.assertEqual((False, True), (wrong["isCorrect"], right["isCorrect"]))
        self.assertEqual(("a", quest["explanation"], quest["sources"]), tuple(wrong[k] for k in ("correctOptionId", "feedback", "sources")))
        self.fails(self.answer(self.client, quest, "z", "z"), 400, "UNKNOWN_OPTION")
        listed = self.ok(self.client.get("/api/attempts"))
        self.assertEqual([(2, True), (1, False)], [(a["attemptNumber"], a["isLatest"]) for a in listed])

    def test_double_click_saves_once(self):
        quest, results = self.approved(self.client), []
        threads = [threading.Thread(target=lambda: results.append(self.answer(self.client, quest))) for _ in range(8)]
        [t.start() for t in threads], [t.join() for t in threads]
        self.assertEqual([200] * 7 + [201], sorted(r.status_code for r in results))
        self.assertEqual(1, len({r.json()["attemptId"] for r in results}))
        self.assertEqual(1, self.sql("SELECT count(*) AS n FROM attempts")[0]["n"])
        self.fails(self.answer(self.client, quest, "b"), 409, "REQUEST_ID_REUSED")

    def test_old_attempt_is_unchanged_after_edit(self):
        quest = self.approved(self.client)
        first = self.ok(self.answer(self.client, quest), 201)
        self.ok(self.edit(quest, 1, correctOptionId="b", prompt="v2", explanation="v2 해설"))
        self.assertEqual([], self.playable())  # 수정본은 다시 승인해야 풀 수 있다.
        self.ok(self.approve(quest, 2))
        self.fails(self.answer(self.client, quest, request_id="late"), 409, "VERSION_CONFLICT")
        second = self.ok(self.answer(self.client, {**quest, "version": 2}, request_id="r2"), 201)
        self.assertEqual((2, False, "v2 해설"), (second["questVersion"], second["isCorrect"], second["feedback"]))
        kept = self.ok(self.client.get(f"/api/attempts/{first['attemptId']}"))
        self.assertEqual({**first, "isLatest": False}, kept)
        self.assertEqual(first["attemptId"], self.ok(self.answer(self.client, quest))["attemptId"])  # 같은 요청 재전송

    def test_other_owner_and_other_profile_are_blocked(self):
        quest = self.approved(self.client)
        attempt = self.ok(self.answer(self.client, quest), 201)
        other = self.session()

        def blocked(client):
            url = f"/api/quests/{quest['questId']}"
            self.fails(client.get(url), 404, "QUEST_NOT_FOUND")
            self.fails(client.patch(url, json={"expectedVersion": 1, "prompt": "x"}), 404, "QUEST_NOT_FOUND")
            self.fails(client.post(url + "/approve", json={"expectedVersion": 1}), 404, "QUEST_NOT_FOUND")
            self.fails(self.answer(client, quest, request_id="other"), 404, "QUEST_NOT_FOUND")
            self.fails(client.get(f"/api/attempts/{attempt['attemptId']}"), 404, "ATTEMPT_NOT_FOUND")
            self.assertEqual([], self.ok(client.get("/api/attempts")))
            self.assertEqual([], self.ok(client.get(f"/api/courses/{COURSE_1}/quests")))
        blocked(other)
        self.ok(self.client.put("/api/demo/sessions/current", json={"studentId": STUDENT_2}))
        blocked(self.client)

    def test_course_filter_and_learning_action(self):
        first = self.approved(self.client)
        self.approved(self.client, data="testing.pdf", course=COURSE_2)
        today = self.ok(self.client.get("/api/today"))["today"]
        self.assertEqual([f"learning:{COURSE_1}", f"learning:{COURSE_2}"], [a["actionId"] for a in today["nextActions"]])
        self.ok(self.answer(self.client, first), 201)
        self.assertEqual(1, len(self.ok(self.client.get("/api/attempts", params={"courseId": COURSE_1}))))
        self.assertEqual([], self.ok(self.client.get("/api/attempts", params={"courseId": COURSE_2})))
        self.fails(self.client.get("/api/attempts", params={"courseId": "없음"}), 400, "UNKNOWN_COURSE")
        today = self.ok(self.client.get("/api/today"))["today"]
        self.assertEqual([f"learning:{COURSE_2}"], [a["actionId"] for a in today["nextActions"]])

    def test_everything_survives_restart(self):
        quest = self.approved(self.client)
        self.ok(self.answer(self.client, quest), 201)
        paths = ("/api/roadmaps", "/api/documents", f"/api/documents/{quest['documentId']}", f"/api/quests/{quest['questId']}",
                 f"/api/courses/{COURSE_1}/quests", "/api/attempts", "/api/demo/sessions/current")
        before = [self.ok(self.client.get(p)) for p in paths]
        cookies = dict(self.client.cookies)
        self.shutdown()
        self.boot()
        client = self.guest()
        client.cookies.update(cookies)
        self.assertEqual(before, [self.ok(client.get(p)) for p in paths])

    def test_deleting_document_removes_results_but_keeps_ledger(self):
        quest = self.approved(self.client)
        self.ok(self.answer(self.client, quest), 201)
        self.ok(self.client.delete(f"/api/documents/{quest['documentId']}"), 204)
        for table in ("quests", "quest_versions", "attempts", "jobs", "document_pages"):
            self.assertEqual(0, self.sql(f"SELECT count(*) AS n FROM {table}")[0]["n"], table)
        self.assertEqual(1, self.sql("SELECT count(*) AS n FROM ai_ledger")[0]["n"])


class BoundaryTests(ServerCase):
    def test_logs_and_errors_do_not_leak(self):
        with self.assertLogs(level=logging.DEBUG) as logs:
            client = self.session()
            token = client.cookies["trackfit_session"]
            quest = self.approved(client)
            self.ok(self.answer(client, quest), 201)
            # 예상하지 못한 예외에도 본문이 응답·로그에 나오면 안 된다.
            with patch("server.quests.playable", side_effect=RuntimeError(quest["sources"][0]["quote"])):
                error = self.fails(client.get(f"/api/courses/{COURSE_1}/quests"), 500, "INTERNAL_ERROR")
            self.fails(client.post("/api/attempts", json={"questId": ["개인입력값"]}), 400, "INVALID_INPUT")
        text = "\n".join(logs.output)
        self.assertIn(error["requestId"], text)
        for secret in (FAKE_KEY, token, quest["sources"][0]["quote"], "비밀해설", "개인입력값"):
            self.assertNotIn(secret, text)
        self.assertNotIn("개인입력값", client.post("/api/attempts", json={"questId": ["개인입력값"]}).text)

    def test_health_and_unknown_api(self):
        client = self.guest()
        health = self.ok(client.get("/api/health"))
        self.assertEqual(("ok", ["0001_init.sql", "0002_session_scope.sql", "0003_academic_week2.sql", "0004_accounts.sql", "0005_careers.sql", "0006_eclass.sql",
                                "0007_custom_courses.sql", "0008_program_listing.sql", "0009_roadmap_versions.sql", "0010_plan_alternatives.sql",
                                "0011_course_reflections.sql", "0012_planned_points.sql", "0013_portfolios.sql", "0014_plan_kinds.sql",
                                "0015_shared_roadmaps.sql", "0016_plan_marks.sql", "0017_missed_courses.sql", "0018_usage.sql", "0019_center_roadmaps.sql"], {"SYN-2026-2": "synthetic-1"}),
                         (health["status"], health["migrations"], health["catalogs"]))
        self.fails(client.get("/api/nope"), 404, "NOT_FOUND")
        with patch("server.db.connect", side_effect=db.sqlite3.OperationalError("disk")):
            self.fails(client.get("/api/health"), 503, "DATABASE_UNAVAILABLE")

    def test_frontend_routes_and_path_escape(self):
        dist = self.settings.data_dir / "dist"
        dist.mkdir()
        (dist / "index.html").write_text("<div id=root>", encoding="utf-8")
        (dist / "app.js").write_text("1", encoding="utf-8")
        (dist / "assets").mkdir()
        (dist / "assets" / "index-a1b2.js").write_text("2", encoding="utf-8")
        from dataclasses import replace
        self.shutdown()
        self.settings = replace(self.settings, frontend_dist=dist)
        self.boot()
        client = self.guest()
        for path in ("/", "/roadmap", "/lab/3d-mirror", "/..%2Ftrackfit.sqlite3"):
            self.assertEqual("<div id=root>", client.get(path).text, path)
        self.assertEqual("1", client.get("/app.js").text)
        asset = client.get("/assets/index-a1b2.js")
        self.assertEqual(("2", "text/javascript; charset=utf-8", "DENY"), (asset.text, asset.headers["content-type"], asset.headers["x-frame-options"]))
        page, api = client.get("/roadmap").headers, client.get("/api/health").headers
        self.assertIn("frame-ancestors 'none'", page["content-security-policy"])
        self.assertEqual(("DENY", "nosniff"), (page["x-frame-options"], page["x-content-type-options"]))
        # 배포로 사라진 assets를 물으면 첫 문서가 나가는데, 그것을 오래 두게 하면 안 된다.
        self.assertEqual("<div id=root>", client.get("/assets/index-old.js").text)
        caches = {path: client.get(path).headers.get("cache-control") for path in ("/roadmap", "/index.html", "/assets/index-old.js", "/assets/index-a1b2.js", "/app.js")}
        self.assertEqual({"/roadmap": "no-cache", "/index.html": "no-cache", "/assets/index-old.js": "no-cache",
                          "/assets/index-a1b2.js": "public, max-age=31536000, immutable", "/app.js": None}, caches)
        for headers in (api, client.get("/api/nope").headers, client.get("/api/history").headers):  # 성공·404·401
            self.assertEqual(("no-store", "nosniff"), (headers["cache-control"], headers["x-content-type-options"]))
        self.fails(client.get("/api/nope"), 404, "NOT_FOUND")

    def test_cors_allows_only_configured_origin(self):
        from dataclasses import replace
        self.shutdown()
        self.settings = replace(self.settings, cors_origins=["http://localhost:5173"])
        self.boot()
        ask = {"access-control-request-method": "PATCH", "access-control-request-headers": "content-type"}
        good = self.guest().options("/api/roadmaps/x", headers={"origin": "http://localhost:5173", **ask})
        self.assertEqual(("http://localhost:5173", "true"), (good.headers["access-control-allow-origin"], good.headers["access-control-allow-credentials"]))
        self.assertNotIn("access-control-allow-origin", self.guest().options("/api/roadmaps/x", headers={"origin": "https://evil.example", **ask}).headers)

    def test_published_contract_matches_code(self):
        self.assertEqual(contract.TARGET.read_text(encoding="utf-8"), contract.render(),
                         "python -m server.contract 를 실행해 계약 문서를 갱신하세요")
