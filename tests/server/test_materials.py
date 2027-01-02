"""운영자가 표 파일로 올리는 로드맵과 학기 과목 목록. 과목, 진로, 졸업생은 모두 합성이고 트랙 이름과 양식의 과목만 공개 자료의 것이다."""
import csv
import io
import json
from unittest.mock import patch

from openpyxl import Workbook

from server import catalog, db, history_import, materials
from tests.server.test_real_account_checks import TIMETABLE, RealAccountCase

HOME, ROADMAPS, CATALOGS, LIST = "/api/operations/materials", "/api/operations/roadmaps", "/api/operations/catalogs", "/api/shared-roadmaps"
ABOUT = {"label": "우수 졸업생", "title": "합성 졸업생의 로드맵", "job": "합성 웹 개발자", "intro": "합성 소개", "primary": "V024", "secondary": "V022"}
PLAN = [["학년", "학기", "구분", "과목·활동", "과목코드", "학점", "포인트"], ["4", "2", "전공필수", "합성 웹 필수 가", "V024901", "", ""], ["4", "2", "비교과", "합성 발표 모임", "", "", "20"],
        ["4", "1", "전공선택", "합성 공통 선택", "", "", ""], ["2", "졸업", "졸업 후", "합성 대학원 진학", "", "", ""]]
LISTED = ["과목코드", "분반", "과목명", "학점", "이수구분", "트랙", "수업목표", "강의계획서"]
SPRING = [LISTED, ["V024901", "A", "합성 웹 필수 가", "3", "전공필수", "웹공학트랙", "합성 목표", "https://example.invalid/a"], ["V024901", "B", "합성 웹 필수 가", "3", "전필", "V024", "", ""],
          ["V022901", "A", "합성 데이터 필수", "3", "전공필수", "빅데이터", "", ""], ["V022901", "A", "합성 데이터 필수", "3", "전공선택", "웹공학트랙", "", ""],
          ["GEN9009", "A", "합성 새 교양", "1.5", "일반교양", "웹공학트랙", "", ""]]


def text(rows, encoding="utf-8-sig"):
    out = io.StringIO()
    csv.writer(out).writerows(rows)
    return out.getvalue().encode(encoding)


def book(*sheets):
    made = Workbook()
    made.remove(made.active)
    for rows in sheets:
        sheet = made.create_sheet()
        for row in rows:
            sheet.append([None if cell == "" else int(cell) if str(cell).isdigit() else cell for cell in row])
    out = io.BytesIO()
    made.save(out)
    return out.getvalue()


class MaterialsCase(RealAccountCase):
    """가입한 계정 하나(student1, 웹공학트랙과 빅데이터트랙 3학년)와 운영자 둘."""
    operators = frozenset({"center", "center2"})

    def setUp(self):
        super().setUp()
        self.center = self.register("center", year=1, cohortYear=2026, trackNames=[])

    def send(self, path, rows, client=None, name=None, status=200, code=None, **about):
        data = rows if isinstance(rows, bytes) else text(rows)
        reply = (client or self.center).post(path, files={"file": (name or "합성 파일.csv", data)}, data={key: value for key, value in about.items() if value is not None})
        return self.fails(reply, status, code) if code else self.ok(reply, status)

    def roadmap(self, rows=PLAN, **changes):
        return self.send(ROADMAPS, rows, **{**ABOUT, **changes})

    def sections(self, rows=SPRING, **changes):
        return self.send(CATALOGS, rows, **{"term": "2027-1", **changes})

    def wrong(self, found):
        """고칠 곳 {줄 번호: 글}. 고칠 곳이 있으면 미리보기도 저장도 없다."""
        self.assertEqual((False, None), (found["saved"], found.get("preview", found.get("changes"))))
        self.assertEqual(found["problemCount"], len(found["problems"]))
        return {problem["line"]: problem["message"] for problem in found["problems"]}

    def found(self, client=None, **query):
        return self.ok((client or self.client).get(LIST, params=query))

    def bring(self, share_id, client=None):
        client = client or self.client
        return self.ok(client.post(f"{LIST}/{share_id}/imports", json={"studentId": self.me(client)["studentId"]}), 201)


class WhoTests(MaterialsCase):
    def test_only_operators_and_the_demo_may_upload(self):
        before = self.dump()
        for client, status, code in ((self.client, 403, "OPERATOR_ONLY"), (self.guest(), 401, "SESSION_REQUIRED")):
            self.fails(client.get(HOME), status, code)
            self.fails(client.delete(f"{ROADMAPS}/none"), status, code)
            self.fails(client.get(f"{CATALOGS}/TEST-TIMETABLE.csv"), status, code)
            self.roadmap(client=client, save="true", status=status, code=code)
            self.sections(client=client, save="true", status=status, code=code)
        self.assertEqual(before, self.dump())
        self.assertEqual((False, True), (self.ok(self.center.get(HOME))["sample"], self.ok(self.session().get(HOME))["sample"]))

    def test_the_templates_can_be_uploaded_as_they_are(self):
        demo = self.session()
        plan, listed = (demo.get(f"/api/operations/templates/{name}.csv") for name in ("roadmap", "catalog"))
        self.assertEqual((200, "text/csv; charset=utf-8", 'attachment; filename="trackfit-roadmap.csv"'), (plan.status_code, plan.headers["content-type"], plan.headers["content-disposition"]))
        for client in (self.center, demo):
            found = self.roadmap(plan.content, client=client, primary="V021", secondary="")
            self.assertEqual((0, [], [], []), (found["problemCount"], found["unmatched"], found["renamed"], found["unread"]))
            self.assertEqual((13, 3, 1), (found["preview"]["courseCount"], found["preview"]["activityCount"], len(found["preview"]["after"])))
            self.assertEqual({"모바일소프트웨어트랙"}, {course["track"] for term in found["preview"]["terms"] for course in term["courses"]})
            changes = self.sections(listed.content, client=client)["changes"]
            self.assertEqual((3, 6, 6, 3), tuple(changes[key] for key in ("courses", "sections", "added", "missingObjective")))
        places = {course["title"]: course["track"] for term in self.roadmap(plan.content, primary="V021", secondary="V022")["preview"]["terms"] for course in term["courses"]}
        self.assertEqual(["모바일소프트웨어트랙", "모바일소프트웨어트랙", None], [places[title] for title in ("모바일&스마트시스템", "안드로이드프로그래밍", "프로그래밍랩")])  # 한 트랙에만 있거나 이수구분이 한쪽만 맞으면 그 트랙이다.
        self.fails(demo.get("/api/operations/templates/other.csv"), 400, "INVALID_INPUT")


class RoadmapFileTests(MaterialsCase):
    def test_the_preview_shows_what_students_will_see_and_saves_nothing(self):
        before = self.dump()
        found = self.roadmap()
        shown = found["preview"]
        self.assertEqual((0, [], False), (found["problemCount"], found["unread"], found["saved"]))
        self.assertEqual(("center", "우수 졸업생", "합성 졸업생의 로드맵", "합성 웹 개발자", "합성 소개", ["웹공학트랙", "빅데이터트랙"], 2, 6, 1),
                         tuple(shown[key] for key in ("kind", "label", "title", "job", "intro", "tracks", "courseCount", "credits", "activityCount")))
        # 과목코드가 없으면 이름으로 찾고, 두 트랙에 모두 있는 전공선택은 어느 트랙인지 정하지 않는다.
        self.assertEqual([{"level": "4-1", "activities": [], "courses": [{"courseId": "V020901", "title": "합성 공통 선택", "credits": 3, "category": "major_elective", "track": None}]},
                          {"level": "4-2", "activities": [{"kind": "program", "title": "합성 발표 모임", "points": 20}],
                           "courses": [{"courseId": "V024901", "title": "합성 웹 필수 가", "credits": 3, "category": "major_required", "track": "웹공학트랙"}]}], shown["terms"])
        self.assertEqual([{"term": "G2", "title": "합성 대학원 진학"}], shown["after"])
        self.assertEqual(before, self.dump())

    def test_excel_korean_windows_files_and_a_title_above_the_table_read_the_same(self):
        expected = {**self.roadmap()["preview"], "shareId": None}
        extra = [[*PLAN[0], "성명", "평점"], *([*row, "합성 이름", "4.5"] for row in PLAN[1:])]
        wordy = [PLAN[0], *([f"{row[0]}학년" if row[2] != "졸업 후" else "2년 차", f"{row[1]}학기", *row[2:]] for row in PLAN[1:])]
        for name, data, unread in (("a.csv", text(PLAN, "cp949"), []), ("a.xlsx", book(PLAN), []), ("a.XLSX", book([["안내"], ["다른 표"]], [["합성 센터"], [], *PLAN]), []),
                                   ("a.csv", text([["합성 센터의 표"], [], *extra, ["", ""]]), ["성명", "평점"]), ("a.csv", text(wordy), [])):
            with self.subTest(name=name, unread=unread):
                found = self.roadmap(data, name=name)
                self.assertEqual((expected, unread), ({**(found["preview"] or {}), "shareId": None}, found["unread"]))
        self.assertNotIn("합성 이름", json.dumps(self.roadmap(extra), ensure_ascii=False))
        rows = [*PLAN, ["4", "1", "비교과", "'26 합성 설명회", "", "", ""], ["1", "", "졸업 후", "합성 취업 준비", "", "", ""]]
        for data, name in ((text(rows), "a.csv"), (book(rows), "a.xlsx")):  # 작은따옴표로 시작하는 이름도 그대로 남고, 졸업 후 계획은 연차 순서다.
            shown = self.roadmap(data, name=name)["preview"]
            self.assertEqual((["'26 합성 설명회"], ["G1", "G2"]), ([activity["title"] for activity in shown["terms"][0]["activities"]], [plan["term"] for plan in shown["after"]]))

    def test_every_line_to_fix_is_told_and_nothing_is_published(self):
        rows = [PLAN[0], ["7", "1", "전공필수", "합성 웹 필수 가", "V024901", "", ""], ["3", "3", "전공필수", "합성 웹 필수 가", "V024901", "", ""], ["3", "1", "전공", "합성 웹 필수 가", "", "", ""],
                ["3", "1", "비교과", "", "", "", ""], ["3", "1", "비교과", "합성 모임", "", "", "0"], ["3", "1", "교외 활동", "합성 대회", "", "", "10"], ["6", "", "졸업 후", "합성 계획", "", "", ""],
                ["3", "1", "전공선택", "합성 없는 과목", "", "", ""], ["3", "1", "전공선택", "합성 웹 필수 나", "V999999", "31", ""], ["3", "1", "전공필수", "합성 웹 필수 가", "V024901", "", ""],
                ["3", "2", "전공필수", "합성 웹 필수 가", "v024901", "", ""], ["3", "2", "비교과", "합성, 쉼표", "", "", "", "밀림"]]
        before = self.dump()
        shifted = self.wrong(self.roadmap(rows, save="true"))
        self.assertEqual([13], list(shifted))
        self.assertIn("큰따옴표", shifted[13])
        told = self.wrong(self.roadmap(rows[:-1], save="true"))
        self.assertEqual(list(range(2, 11)) + [12], sorted(told))  # 11번째 줄은 맞고, 12번째 줄이 그 줄과 같은 과목이다.
        for line, word in ((2, "학년"), (3, "학기"), (4, "구분"), (5, "이름"), (6, "포인트"), (7, "포인트"), (8, "학년"), (9, "학점"), (10, "학점"), (12, "11번째 줄")):
            self.assertIn(word, told[line])
        self.assertEqual(told, self.wrong(self.roadmap(book(rows[:-1]), name="a.xlsx", save="true")))
        tall = [PLAN[0], ["3", "1", "비교과", "합성\n두 줄 모임", "", "", ""], ["3", "1", "비교과", "가" * 201, "", "", ""]]
        self.assertEqual(([4], [3]), (list(self.wrong(self.roadmap(tall))), list(self.wrong(self.roadmap(book(tall), name="a.xlsx")))))  # CSV는 파일의 줄, 엑셀은 표의 줄이다.
        for bad, word in (([PLAN[0]], "내용이 없습니다"), ([["합성"]], "학년, 학기, 구분, 과목·활동"), ([PLAN[0], PLAN[4]], "과목이나 활동이 없습니다"),
                          ([PLAN[0], *([["1", "1", "비교과", f"합성 {n}", "", "", ""] for n in range(201)])], "200줄")):
            self.assertIn(word, self.wrong(self.roadmap(bad, save="true"))[None])
        many = self.roadmap([PLAN[0], *([["", "1", "비교과", "합성", "", "", ""]] * 200)])
        self.assertEqual((200, 50), (many["problemCount"], len(many["problems"])))
        self.assertEqual(before, self.dump())

    def test_courses_are_matched_by_code_then_by_a_single_name(self):
        spare = {**TIMETABLE, "catalogId": "TEST-OTHER", "term": "2026-1", "offerings": [
            {**TIMETABLE["offerings"][0], "courseCode": code, "title": title, "allocations": [{"trackCode": track, "category": "major_elective"}] if track else []}
            for code, title, track in (("V021801", "합성 같은 이름", "V021"), ("V024801", "합성 같은 이름", "V024"), ("GEN8001", "합성 교양 둘", None), ("GEN8002", "합성 교양 둘", None))]}
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            catalog.load(conn, catalog.parse(spare), self.clock())
        line = lambda title, code="", credits="", kind="전공선택": ["3", "1", kind, title, code, credits, ""]
        found = self.roadmap([PLAN[0], line("합성  공통선택"), line("합성 옛 이름", "v024902"), line("합성 같은 이름"), line("합성 교양 둘", credits="2학점", kind="일반교양"),
                              line("합성 다른 학교 과목", "X1", "1.5", "일반선택"), line("시연 서비스 기획", "syn-major-21"), line("시연 서비스 기획", credits="3")])
        courses = found["preview"]["terms"][0]["courses"]
        self.assertEqual([("V020901", "합성 공통 선택", 3, None), ("V024902", "합성 웹 필수 나", 3, "웹공학트랙"), ("V024801", "합성 같은 이름", 3, "웹공학트랙"), (None, "합성 교양 둘", 2, None),
                          (None, "합성 다른 학교 과목", 1.5, None)], [(c["courseId"], c["title"], c["credits"], c["track"]) for c in courses[:5]])
        self.assertEqual(["SYN-MAJOR-21", None], [c["courseId"] for c in courses[5:]])
        self.assertEqual(["합성 교양 둘", "합성 다른 학교 과목", "시연 서비스 기획"], found["unmatched"])  # 시연용 과목은 과목코드를 적었을 때만 잇는다.
        self.assertEqual([{"written": "합성 옛 이름", "course": "합성 웹 필수 나"}], found["renamed"])  # 띄어쓰기만 다른 이름은 알리지 않는다.
        alone = self.roadmap([PLAN[0], line("합성 공통 선택"), line("합성 교양", kind="일반교양")], primary="V022", secondary="")["preview"]
        self.assertEqual((["빅데이터트랙"], ["빅데이터트랙", None]), (alone["tracks"], [course["track"] for course in alone["terms"][0]["courses"]]))
        self.assertEqual("웹공학트랙", self.roadmap([PLAN[0], line("합성 데이터 필수")])["preview"]["terms"][0]["courses"][0]["track"])  # 전공선택으로 적었으므로 전공선택인 쪽

    def test_files_and_words_that_cannot_be_used(self):
        before = self.dump()
        for data, name, status, code in ((b"%PDF-1.4", "a.pdf", 415, "FILE_TYPE"), (text(PLAN), "a", 415, "FILE_TYPE"), (b"", "a.csv", 413, "FILE_SIZE"), (b"not a workbook", "a.xlsx", 422, "FILE_UNREADABLE"),
                                         ("학년,학기\n\"닫지 않음".encode(), "a.csv", 422, "FILE_UNREADABLE"), (b"\xff\xfe\x00\x81\x20", "a.csv", 422, "FILE_UNREADABLE")):
            with self.subTest(name=name, code=code):
                self.roadmap(data, name=name, save="true", status=status, code=code)
        with patch.object(history_import, "MAX_BYTES", 10):
            self.roadmap(save="true", status=413, code="FILE_SIZE")
        with patch.object(history_import, "MAX_BYTES", 20000):  # 작게 눌러 담아 펼치면 커지는 엑셀
            self.roadmap(book([["가" * 100] * 50] * 50), name="a.xlsx", save="true", status=422, code="FILE_UNREADABLE")
        for path in (ROADMAPS, CATALOGS):  # 표 파일은 다른 요청보다 커도 받는다.
            self.assertIn("꼭 있어야 하는 열", self.wrong(self.send(path, text([["가" * 1000] * 400]), **ABOUT, term="2027-1"))[None])
        for bad in ({"label": "아무 말"}, {"title": " 가 "}, {"title": "가" * 41}, {"job": "가" * 41}, {"intro": "가" * 201}, {"title": None}):
            with self.subTest(bad):
                self.roadmap(save="true", status=400, code="INVALID_INPUT", **bad)
        for primary, secondary in (("V024", "V024"), ("", "V024"), ("X999", ""), ("V024", "X999")):
            with self.subTest(primary=primary, secondary=secondary):
                self.roadmap(save="true", primary=primary, secondary=secondary, status=400, code="TRACKS_INVALID")
        self.assertEqual(before, self.dump())


class CenterRoadmapTests(MaterialsCase):
    def publish(self, client=None, **changes):
        self.clock.advance(minutes=1)
        found = self.roadmap(client=client, save="true", **changes)
        self.assertEqual((0, True), (found["problemCount"], found["saved"]))
        return found["preview"]["shareId"]

    def test_students_find_open_and_take_what_the_center_uploaded(self):
        other, demo = self.register("student2", trackNames=["모바일소프트웨어트랙", "디지털콘텐츠·가상현실트랙"]), self.session()
        whole, phone, none = self.publish(), self.publish(title="합성 모바일 로드맵", label="센터 추천", primary="V021", secondary=""), self.publish(title="합성 1학년 로드맵", label="취업한 졸업생", primary="", secondary="")
        self.assertEqual([whole, none, phone], [card["shareId"] for card in self.found()["center"]])  # 내 트랙의 로드맵부터, 나머지는 새로 올린 것부터
        self.assertEqual([phone, none, whole], [card["shareId"] for card in self.found(other)["center"]])
        self.assertEqual((3, 0, {"center"}), (self.found(demo)["centerTotal"], self.found(demo)["total"], {card["kind"] for card in self.found(demo)["center"]}))
        for query, expected in (({"q": "졸업생"}, {whole, none}), ({"q": "우수졸업생 대학원"}, set()), ({"q": "발표 모임 모바일"}, {phone}), ({"primary": "V024", "secondary": "V022"}, {whole}), ({"secondary": "V022"}, {whole}), ({"primary": "V022"}, set())):
            with self.subTest(query):
                self.assertEqual(expected, {card["shareId"] for card in self.found(**query)["center"]})

        for client in (self.client, self.client, other, self.center, demo):  # 올린 운영자와 시연은 세지 않는다.
            shown = self.ok(client.get(f"{LIST}/{whole}"))
        self.assertEqual((2, 0, False, None, False), tuple(shown[key] for key in ("views", "imports", "popular", "roadmapId", "hidden")))
        made = self.bring(whole)["roadmap"]
        self.assertEqual((["V020901", "V024901"], ["합성 대학원 진학", "합성 발표 모임"]), (sorted(item["courseId"] for item in made["items"]), sorted(activity["title"] for activity in made["activities"])))
        self.bring(whole)
        self.assertEqual([(2, 1, whole), (0, 0, none), (0, 0, phone)], [(card["views"], card["imports"], card["shareId"]) for card in self.found()["center"]])
        self.assertEqual([whole, none, phone], [card["shareId"] for card in self.ok(self.center.get(HOME))["roadmaps"]])
        owner = self.sql("SELECT owner_id FROM accounts WHERE username = 'center'")[0]["owner_id"]
        self.assertNotIn(owner, json.dumps(self.found(), ensure_ascii=False))

    def test_courses_the_app_does_not_know_are_left_out_when_taken(self):
        share = self.publish(rows=[*PLAN, ["4", "1", "일반선택", "합성 다른 학교 과목", "", "2", ""]])
        self.assertEqual([{"title": "합성 다른 학교 과목", "reason": "앱의 과목 목록에 없는 과목"}], self.bring(share)["left"])

    def test_the_demo_keeps_its_uploads_to_itself(self):
        mine, another = self.session(), self.session()
        real, shown = self.publish(), self.publish(client=mine)
        for client, expected in ((mine, {real, shown}), (another, {real}), (self.client, {real}), (self.center, {real})):
            self.assertEqual(expected, {card["shareId"] for card in self.found(client)["center"]})
        self.assertEqual(([shown], [], [real]), tuple([card["shareId"] for card in self.ok(client.get(HOME))["roadmaps"]] for client in (mine, another, self.center)))
        for client, share in ((another, shown), (mine, real), (self.center, shown)):
            self.fails(client.get(f"{LIST}/{share}") if client is not mine else client.delete(f"{ROADMAPS}/{share}"), 404, "SHARED_ROADMAP_NOT_FOUND")
            self.fails(client.delete(f"{ROADMAPS}/{share}"), 404, "SHARED_ROADMAP_NOT_FOUND")
        self.ok(mine.delete(f"{ROADMAPS}/{shown}"), 204)
        self.assertEqual({real}, {card["shareId"] for card in self.found(mine)["center"]})

    def test_any_operator_can_take_a_roadmap_down_and_taken_plans_stay(self):
        second, share = self.register("center2", year=1, cohortYear=2026, trackNames=[]), self.publish()
        plan = self.bring(share)["roadmap"]
        self.ok(self.client.post(f"{LIST}/{share}/reports", json={"studentId": self.me()["studentId"]}), 204)
        self.assertEqual(1, self.found()["centerTotal"])  # 센터가 올린 것은 신고로 내려가지 않는다.
        self.ok(second.delete(f"{ROADMAPS}/{share}"), 204)
        self.assertEqual((0, [], []), (self.found()["centerTotal"], self.sql("SELECT * FROM center_roadmaps"), self.sql("SELECT * FROM center_roadmap_uses")))
        self.fails(self.client.get(f"{LIST}/{share}"), 404, "SHARED_ROADMAP_NOT_FOUND")
        self.fails(second.delete(f"{ROADMAPS}/{share}"), 404, "SHARED_ROADMAP_NOT_FOUND")
        self.assertEqual([plan["roadmapId"]], [row["roadmapId"] for row in self.ok(self.client.get("/api/roadmaps"))])

    def test_there_is_a_limit_to_how_many_stay_up(self):
        demo = self.session()
        with patch.object(materials, "MAX_DEMO_ROADMAPS", 1), patch.object(materials, "MAX_ROADMAPS", 2):
            self.publish(client=demo)
            self.roadmap(client=demo, save="true", status=409, code="ROADMAP_LIMIT")
            self.publish(), self.publish()
            self.roadmap(save="true", status=409, code="ROADMAP_LIMIT")
            self.assertEqual(0, self.roadmap()["problemCount"])


class CatalogFileTests(MaterialsCase):
    def offered(self, code, client=None):
        course = next(course for course in self.ok((client or self.client).get("/api/catalog"))["courses"] if course["courseId"] == code)
        return {offering["term"]: offering["status"] for offering in course["offerings"]}, course["category"], course["trackSlots"]

    def test_the_changes_are_counted_first_and_saved_only_when_asked(self):
        before = self.dump()
        found = self.sections()
        self.assertEqual((0, False, []), (found["problemCount"], found["saved"], found["unread"]))
        self.assertEqual({"term": "2027-1", "courses": 3, "sections": 4, "added": 4, "updated": 0, "unchanged": 0, "unlisted": 0, "missingObjective": 3, "renamed": []}, found["changes"])
        self.assertEqual(before, self.dump())
        self.assertEqual(({"2026-2": "needs_review"}, "major_required", [1]), self.offered("V024901"))
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):  # 다른 사람이 저장하는 동안에도 미리 볼 수 있다.
            conn.execute("UPDATE catalogs SET version = version")
            self.assertEqual(found, self.sections())

        self.assertEqual({**found, "saved": True}, self.sections(sourceUrl="https://example.invalid/2027-1", save="true"))
        self.assertEqual(({"2026-2": "needs_review", "2027-1": "confirmed"}, "major_required", [1]), self.offered("V024901"))
        self.assertEqual(({"2027-1": "confirmed"}, "liberal_elective", []), self.offered("GEN9009"))  # 교양은 트랙을 적어 두었어도 어느 트랙의 과목도 아니다.
        listed = {(row["courseId"], row["section"]): row for row in self.ok(self.client.get("/api/offerings", params={"term": "2027-1"}))}
        self.assertEqual([{"trackCode": "V022", "category": "major_required"}, {"trackCode": "V024", "category": "major_elective"}], listed["V022901", "A"]["allocations"])
        self.assertEqual(("합성 목표", "https://example.invalid/a", None), (listed["V024901", "A"]["objective"], listed["V024901", "A"]["syllabusUrl"], listed["V024901", "B"]["objective"]))
        self.assertEqual([("HSU-2027-1", "2027-1", 3, 4, True, "2026-12-15"), ("TEST-TIMETABLE", "2026-2", 6, 6, False, "2026-12-26")],
                         [tuple(row[key] for key in ("catalogId", "term", "courses", "sections", "verified", "checkedOn")) for row in self.ok(self.center.get(HOME))["catalogs"]])

    def test_a_loaded_term_is_downloaded_fixed_and_uploaded_again(self):
        self.clock.advance(days=20)
        self.ok(self.center.post("/api/auth/login", json={"username": "center", "password": "fixture-password-123"}))
        facts = {"objective": "- 합성, 목표\r\n둘째 줄 \"따옴표\"", "syllabusUrl": "https://example.invalid/b"}
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):  # 줄바꿈, 수식처럼 보이는 글자, 이름을 모르는 트랙이 있어도 그대로 돌아온다.
            for code, changes in (("GEN9001", facts), ("V022901", facts), ("V021901", {"objective": "'합성' 목표", "allocations": []}), ("V024902", {"allocations": [{"trackCode": "V099", "category": "major_elective"}]})):
                row = json.loads(conn.execute("SELECT record_json FROM offerings WHERE course_id = ?", (code,)).fetchone()[0])
                conn.execute("UPDATE offerings SET record_json = ? WHERE course_id = ?", (json.dumps({**row, **changes}, ensure_ascii=False), code))
        table = self.center.get(f"{CATALOGS}/TEST-TIMETABLE.csv")
        self.assertEqual((200, 'attachment; filename="trackfit-catalog-TEST-TIMETABLE.csv"'), (table.status_code, table.headers["content-disposition"]))
        rows = list(csv.reader(io.StringIO(table.text.removeprefix("\ufeff"))))
        self.assertEqual((LISTED, 9), (rows[0], len(rows)))  # 트랙이 둘인 분반 둘은 두 줄씩이고, 수업목표는 첫 줄에만 적는다.
        self.assertEqual([("빅데이터트랙", True), ("웹공학트랙", False)], [(row[5], bool(row[6] and row[7])) for row in rows if row[0] == "V022901"])
        for again, name in ((table.content, "now.csv"), (book([["2026-2 개설 과목"], *rows]), "now.xlsx")):
            same = self.sections(again, name=name, term="2026-2")["changes"]
            self.assertEqual((0, 0, 6, 0), tuple(same[key] for key in ("added", "updated", "unchanged", "unlisted")), name)

        fixed = [[*row[:2], "합성 새 이름", *row[3:]] if row[0] == "V024901" else row for row in rows if row[0] != "V021901"]
        changes = self.sections(fixed, term="2026-2", save="true")["changes"]
        self.assertEqual((0, 1, 4, 1, ["합성 새 이름(V024901)"]), tuple(changes[key] for key in ("added", "updated", "unchanged", "unlisted", "renamed")))
        self.assertEqual([("TEST-TIMETABLE", 5)], [(row["catalogId"], row["sections"]) for row in self.ok(self.center.get(HOME))["catalogs"]])
        self.assertEqual("합성 새 이름", next(c["title"] for c in self.ok(self.client.get("/api/catalog"))["courses"] if c["courseId"] == "V024901"))
        self.assertNotIn("V021901", self.center.get(f"{CATALOGS}/TEST-TIMETABLE.csv").text)  # 빠진 분반은 다시 내려받는 표에도 없다.

    def test_values_the_app_does_not_know_are_told_and_left_out(self):
        rows = [[*LISTED[:6], "교수명"], ["V024901", "A", "합성 웹 필수 가", "3", "교직", "웹공학트랙", "합성 이름"], ["V024901", "B", "합성 웹 필수 가", "3", "전공선택", "합성 새 트랙", "합성 이름"],
                ["V024901", "C", "합성 웹 필수 가", "3", "전공선택", "합성 새 트랙", "합성 이름"], ["V024901", "D", "합성 웹 필수 가", "3", "", "", ""]]
        found = self.sections(rows, save="true")
        self.assertEqual((["교수명"], [{"column": "이수구분", "value": "교직", "rows": 1}, {"column": "트랙", "value": "합성 새 트랙", "rows": 2}], 4), (found["unread"], found["unknown"], found["changes"]["sections"]))
        stored = self.sql("SELECT record_json FROM offerings WHERE term = '2027-1'")
        self.assertEqual([[]] * 4, [json.loads(row["record_json"])["allocations"] for row in stored])
        self.assertNotIn("합성 이름", str(stored))
        self.assertEqual(4, self.sections([*SPRING, SPRING[1]], term="2027-2", save="true")["changes"]["sections"])  # 같은 줄을 두 번 적어도 한 번만 센다.
        listed = self.ok(self.client.get("/api/offerings", params={"term": "2027-2"}))
        self.assertEqual([1], [len(row["allocations"]) for row in listed if (row["courseId"], row["section"]) == ("V024901", "A")])

    def test_every_wrong_line_stops_the_whole_file(self):
        before = self.dump()
        told = self.wrong(self.sections([*SPRING, ["V024901", "C", "합성 다른 이름", "3", "", "", "", ""], ["V099001", "A", "합성", "셋", "", "", "", ""]], save="true"))
        self.assertEqual([7, 8], sorted(told))
        self.assertIn("2번째 줄", told[7])
        told = self.wrong(self.sections([*SPRING, ["V099001", "", "합성 하나", "3", "", "", "", ""], ["V099002", "A", "합성 둘", "2.3", "", "", "", ""], ["V099003", "A", "합성 셋", "3", "", "", "", "example"]], save="true"))
        self.assertEqual({7: "분반", 8: "학점", 9: "강의계획서"}, {line: message.split()[0] for line, message in told.items()})
        self.assertIn("SYN-MAJOR-21", self.wrong(self.sections([LISTED, ["SYN-MAJOR-21", "Z", "합성", "3", "", "", "", ""]], save="true"))[None])
        self.assertIn("과목코드, 분반, 과목명, 학점", self.wrong(self.sections(PLAN, save="true"))[None])
        for bad in ({"term": "2027"}, {"sourceUrl": "http://example.invalid"}):
            self.sections(save="true", status=400, code="INVALID_INPUT", **bad)
        self.assertEqual(before, self.dump())

    def test_the_demo_only_sees_what_would_change(self):
        demo, before = self.session(), None
        before = self.dump()
        self.assertEqual(4, self.sections(client=demo)["changes"]["added"])
        self.sections(client=demo, save="true", status=403, code="DEMO_PREVIEW_ONLY")
        self.fails(demo.get(f"{CATALOGS}/TEST-TIMETABLE.csv"), 403, "OPERATOR_ONLY")
        self.fails(self.center.get(f"{CATALOGS}/SYN-2026-2.csv"), 404, "CATALOG_NOT_FOUND")
        self.assertEqual(before, self.dump())


class StateTests(MaterialsCase):
    def test_what_the_app_has_and_what_is_missing(self):
        with db.opened(self.settings.db_path) as conn, db.transaction(conn):
            conn.executemany("INSERT INTO ai_ledger (job_id, owner_id, kst_date, status, charged_nano, created_at) VALUES (?, 'x', ?, ?, 0, '')",
                             [("a", "2026-12-15", "settled"), ("b", "2026-12-15", "released"), ("c", "2026-12-14", "settled"), ("d", "2026-12-15", "reserved")])
        shown = self.ok(self.center.get(HOME))
        self.assertEqual(("2027-1", [2016, 2026], {"today": 2, "limit": 50, "perAccount": 10}, 300), tuple(shown[key] for key in ("nextTerm", "cohorts", "ai", "reservedMb")))
        self.assertGreater(shown["freeMb"], 0)
        self.assertEqual([False, True], sorted({rule["verified"] for rule in shown["rules"]}))
        self.assertEqual([rule["verified"] for rule in shown["rules"]], sorted(rule["verified"] for rule in shown["rules"]))  # 확인이 더 필요한 기준이 앞에 온다.
        self.assertIn({"label": "교양 전체 학점", "metric": "credits", "minimum": 31, "cohorts": [2024, 2026], "verified": True}, [{key: value for key, value in rule.items() if key != "sourceUrl"} for rule in shown["rules"]])
        self.assertNotIn("시연", str(shown["rules"]))
        self.assertEqual(["트랙 교육과정", "학기당 신청 학점", "학사제도", "강의 평가 비율"], [source["name"] for source in shown["sources"]])
        self.assertTrue(all(source["url"] is None or source["url"].startswith("https://www.hansung.ac.kr/") for source in shown["sources"]))
