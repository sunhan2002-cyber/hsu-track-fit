"""학교의 공개 비교과 공고를 하루에 한 번 새로 읽는 부분. 학교에는 접속하지 않고 공고 모양의 합성 HTML을 쓴다."""
import json
import time
from unittest.mock import patch

from fastapi.testclient import TestClient

from server import db, program_catalog
from server.app import create_app
from tests.server.fakes import fake_ok
from tests.server.support import ServerCase


def page(*ids, pages=1):
    cards = "".join(
        f'<li data-module="eco" data-role="item"><a data-idx="{i}" href="/ko/program/all/view/{i}"><b class="title">합성 공고 {i}</b></a>'
        '<span class="institution">합성 부서</span><div class="date_layer"><span class="date_title">신청</span>'
        '<time datetime="2027-01-02T09:00:00+09:00"></time><time datetime="2027-01-20T18:00:00+09:00"></time></div></li>' for i in ids)
    return cards + "".join(f'<a href="#" data-page="{n}">{n}</a>' for n in range(1, pages + 1))


def program(pid, checked_on):
    return {"id": f"HSU-ECO-{pid}", "title": f"합성 공고 {pid}", "organizer": "합성 부서", "eligibility": "unknown", "tags": [], "application": None,
            "source": {"kind": "official", "label": "공고", "url": f"{program_catalog.HOST}/ko/program/all/view/{pid}", "checkedOn": checked_on}}


class FetchTests(ServerCase):
    def test_every_page_of_the_public_list_is_read_once(self):
        pages = {"/ko/program/all": page(1, 2, pages=3), "/ko/program/all/list/0/2": page(2, 3, pages=3), "/ko/program/all/list/0/3": page(4, pages=3)}
        seen = []
        with patch.object(program_catalog, "client", lambda host: lambda path: seen.append(path) or pages[path]):
            found = program_catalog.fetch("2027-01-02")
        self.assertEqual(list(pages), seen)
        self.assertEqual([f"HSU-ECO-{i}" for i in (1, 2, 3, 4)], [p["id"] for p in found])
        self.assertEqual({"2027-01-02"}, {p["source"]["checkedOn"] for p in found})
        self.assertEqual("2027-01-20T18:00:00+09:00", found[0]["application"]["closesAt"])

    def test_a_page_without_programs_is_a_failure_not_an_empty_list(self):
        with patch.object(program_catalog, "client", lambda host: lambda path: "<p>점검 중</p>"), self.assertRaises(ValueError):
            program_catalog.fetch("2027-01-02")


class RefreshTests(ServerCase):
    def setUp(self):
        super().setUp()
        self.clock.now = self.clock.now.replace(year=2027, month=1, day=2)
        self.asked = []
        self.refresher = program_catalog.Refresher(self.settings.db_path, self.clock, self.read)

    def read(self, today):
        self.asked.append(today)
        return [program(len(self.asked), today)]

    def titles(self):
        with db.opened(self.settings.db_path) as conn:
            return [p["title"] for p in program_catalog.listing(conn)]

    def test_once_a_day_in_korean_time(self):
        self.assertEqual([p["title"] for p in program_catalog.bundled()], self.titles())  # 아직 읽은 적이 없으면 저장소에 담긴 목록이다.
        self.refresher.refresh()
        self.refresher.refresh()
        self.assertEqual((["2027-01-02"], ["합성 공고 1"]), (self.asked, self.titles()))
        self.clock.advance(hours=15)  # 한국 시각으로 자정이 지났다.
        self.refresher.refresh()
        self.assertEqual((["2027-01-02", "2027-01-03"], ["합성 공고 2"]), (self.asked, self.titles()))

    def test_a_failed_read_keeps_the_last_list(self):
        self.refresher.refresh()
        self.clock.advance(days=1)
        self.refresher.source = lambda today: (_ for _ in ()).throw(OSError("closed"))
        with self.assertRaises(OSError):
            self.refresher.refresh()
        self.assertEqual(["합성 공고 1"], self.titles())

    def test_a_newer_list_shipped_with_the_code_wins(self):
        self.refresher.refresh()
        path = self.settings.data_dir / "programs.json"
        path.write_text(json.dumps({"programs": [program(99, "2027-02-01")]}), encoding="utf-8")
        with patch.object(program_catalog, "TARGET", path):
            self.assertEqual(["합성 공고 99"], self.titles())

    def test_the_running_app_reads_the_list_and_shows_its_date(self):
        self.shutdown()
        original, self.app = self.app, create_app(self.settings, fake_ok, self.clock, program_fetch=self.read)
        with TestClient(self.app):
            deadline = time.monotonic() + 10
            while self.titles() != ["합성 공고 1"] and time.monotonic() < deadline:
                time.sleep(0.02)
            result = self.ok(self.session().get("/api/recommendations"))
        self.assertIn("합성 공고 1", [p["title"] for p in result["programs"]])
        self.assertTrue(result["programNotice"].startswith("2027-01-02에 읽은 공식 비교과 공고입니다."), result["programNotice"])
        self.app = original
