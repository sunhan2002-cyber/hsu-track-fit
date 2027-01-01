"""학교의 공개 비교과 공고를 하루에 한 번 새로 읽는 부분. 학교에는 접속하지 않고 공고 모양의 합성 HTML을 쓴다."""
import json
import time
from unittest.mock import patch

from fastapi.testclient import TestClient

from server import db, program_catalog
from server.app import create_app
from tests.server.fakes import fake_ok
from tests.server.support import ServerCase


def page(*ids, pages=1, label=""):
    cards = "".join(
        f'<li data-module="eco" data-role="item"><a data-idx="{i}" href="/ko/program/all/view/{i}">{label}<b class="title">합성 공고 {i}</b></a>'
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

    def test_points_are_read_only_when_the_card_shows_one_number(self):
        for written, points in (("10", 10), (" 50 ", 50), ("1000", 1000), ("", None), ("5~50", None), ("0", None), ("1001", None), ("미정", None)):
            with self.subTest(written=written):
                card = page(1, label=f'<label class="OPEN"><b class="lh_38">D-8</b><i class="point">p</i>{written}</label>')
                self.assertEqual(points, program_catalog.parse_listing(card, "2027-01-02")[0]["points"])
        self.assertIsNone(program_catalog.parse_listing(page(1, label='<label class="CLOSED"><b>마감</b></label>'), "2027-01-02")[0]["points"])  # 표시가 없는 공고

    def test_the_bundled_list_holds_the_points_on_the_notices(self):
        points = [p["points"] for p in program_catalog.bundled()]
        self.assertTrue(any(points))
        self.assertTrue(all(p is None or 1 <= p <= 1000 for p in points))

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


class CounsellingTests(ServerCase):
    """트랙을 고르기 전에 받을 수 있는 상담 공고. 신청 가능 여부는 그 시각과 가장 최근에 읽은 학교 목록으로만 말한다."""
    def counsel(self, *programs):
        with db.opened(self.settings.db_path) as conn, patch.object(program_catalog, "bundled", lambda: self.bundled):
            conn.execute("INSERT OR REPLACE INTO program_listing VALUES (1, '2027-03-02', ?)", (json.dumps(programs),))
            return program_catalog.counselling(conn, self.clock())

    def setUp(self):
        super().setUp()
        self.clock.now = self.clock.now.replace(year=2027, month=3, day=2)
        self.bundled = [self.notice(1, "전공설계지도(AA) 상담", "2026-09-01T10:00:00+09:00", "2026-12-31T17:00:00+09:00")]

    def notice(self, pid, title, opens=None, closes=None):
        return {**program(pid, "2027-03-02"), "title": title, "application": opens and {"opensAt": opens, "closesAt": closes}}

    def test_open_notices_come_before_later_and_undated_ones(self):
        found = self.counsel(
            self.notice(2, "전공트랙팀상담 안내"), self.notice(3, "2027-1 트랙 설명회", "2027-03-10T09:00:00+09:00", "2027-03-20T18:00:00+09:00"),
            self.notice(4, "1학기 전공트랙팀상담", "2027-03-02T09:00:00+09:00", "2027-03-09T18:00:00+09:00"),
            self.notice(5, "지난 전공 박람회", "2027-01-02T09:00:00+09:00", "2027-02-09T18:00:00+09:00"),
            self.notice(6, "겨울방학 글방", "2027-03-02T09:00:00+09:00", "2027-03-09T18:00:00+09:00"))
        self.assertEqual([("1학기 전공트랙팀상담", "open"), ("2027-1 트랙 설명회", "upcoming"), ("전공트랙팀상담 안내", "unknown")],
                         [(n["title"], n["status"]) for n in found["notices"]])
        self.assertEqual(("트랙 팀상담", "2027-03-02"), (found["title"], found["listedOn"]))
        self.assertTrue(all(found[k].startswith("https://") for k in ("sourceUrl", "officeUrl", "listUrl")))

    def test_without_one_the_last_closed_notice_is_shown_as_closed(self):
        self.assertEqual([("전공설계지도(AA) 상담", "closed")], [(n["title"], n["status"]) for n in self.counsel()["notices"]])
        later = self.notice(5, "지난 전공 박람회", "2027-01-02T09:00:00+09:00", "2027-02-09T18:00:00+09:00")
        self.assertEqual(["지난 전공 박람회"], [n["title"] for n in self.counsel(later)["notices"]])

    def test_a_notice_the_school_took_down_is_never_open(self):
        self.bundled = [self.notice(1, "전공설계지도(AA) 상담", "2027-03-01T10:00:00+09:00", "2027-12-31T17:00:00+09:00")]
        self.assertEqual([], self.counsel()["notices"])

    def test_the_track_page_gets_the_same_answer(self):
        counsel = self.ok(self.session().get("/api/tracks"))["counsel"]
        self.assertEqual(("트랙 팀상담", ["closed"]), (counsel["title"], [n["status"] for n in counsel["notices"]]))
