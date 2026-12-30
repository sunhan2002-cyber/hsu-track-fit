"""성적조회(현학기) 화면 해석. 화면은 모두 합성이다. 실제 학교 화면을 읽었다는 근거가 아니다."""
import unittest

from server import school_records, school_term

TERM = "2026-2"
NOW_PATH = "/jsp_21/student/grade/synthetic_now.jsp"
MENU_PAGE = """<ul><li><a href="/jsp_21/student/season/h_sungjeok_season_s01_h.jsp"><span>계절학기성적조회</span></a></li>
 <li><a href="/jsp_21/student/grade/total_grade.jsp"><span>성적조회(누적)</span></a></li>
 <li><a href="http://info.hansung.ac.kr{0}"><span>성적조회(현학기) 및 이의신청</span></a></li>
 <li><a href="/jsp_21/student/kyomu/dae_h_siganpyo.jsp">개인시간표</a></li>
 <li><a href="https://evil.example/grade.jsp">성적조회(현학기)</a></li></ul>""".format(NOW_PATH)
OLD_COURSES = [{"term": "2026-1", "courseCode": code, "title": "합성 지난 과목", "credits": 3.0, "category": None, "trackSlot": None,
                "status": "completed", "grade": "A+"} for code in ("V024101", "V024102", "V024103")]


def cells(*values, tag="td"):
    return "<tr>" + "".join(f"<{tag}>{value}</{tag}>" for value in values) + "</tr>"


def site(page, menu=MENU_PAGE, **others):
    """주소마다 화면을 준다. 문자열이 아니면 그 예외를 낸다."""
    asked = []

    def get(path):
        asked.append(path)
        value = {school_term.MENU: menu, NOW_PATH: page, **others}.get(path, OSError("404"))
        if isinstance(value, Exception):
            raise value
        return value
    return get, asked


def find(page, menu=MENU_PAGE, courses=OLD_COURSES, **others):
    get, asked = site(page, menu, **others)
    return school_term.find(get, TERM, courses, school_records.read_courses), asked


def grades(result):
    return {c["courseCode"]: (c["grade"], c["status"], c["category"], c["credits"]) for c in result["courses"]}


# 공개 소스(pressogh/archive)가 읽던 옛 현학기 화면의 칸 순서: 번호·코드·과목명·분반·이수구분·학점·…·성적(열 번째)·이의신청
ROWS = [("1", "V024201", "합성 모바일", "A", "전선", "3", "김합성", "98", "", "A+", "<input type=button value=이의신청>"),
        ("2", "M02A011", "합성 교양", "N", "선필교", "3", "이합성", "80", "", "B0", ""),
        ("3", "CTA0009", "합성 특강", "B", "일선", "1.0", "박합성", "", "", "P", "")]
HEAD = ("번호", "과목코드", "과목명", "분반", "이수구분", "학점", "담당교수", "점수", "비고", "성적", "이의신청")
EXPECTED = {"V024201": ("A+", "completed", "major_elective", 3.0), "M02A011": ("B0", "completed", "liberal_distribution", 3.0),
            "CTA0009": ("P", "completed", "free_elective", 1.0)}
INFO = "<table><tr><td>학번</td><td>0000000</td><td>{0}</td></tr></table>"


class CurrentTermTests(unittest.TestCase):
    def assert_read(self, page, expected=EXPECTED, assumed=False, **others):
        result, asked = find(page, **others)
        self.assertEqual(expected, grades(result), result["checked"])
        self.assertEqual({TERM}, {c["term"] for c in result["courses"]})
        self.assertEqual(assumed, result["assumed"])
        return result, asked

    def test_menu_leads_to_the_current_term_page_and_nothing_is_submitted(self):
        page = "<table><tr><td>" + INFO.format("2026학년도 2학기") + "</td></tr></table><table>" + cells(*HEAD) + "".join(cells(*r) for r in ROWS) + "</table>"
        _, asked = self.assert_read(page)
        self.assertEqual([school_term.MENU, NOW_PATH], asked)

    def test_the_same_page_without_known_column_names(self):
        page = INFO.format("2026 학년도 2 학기") + "<table>" + cells(*["항목"] * 11) + "".join(cells(*r) for r in ROWS) + "</table>"
        self.assert_read(page)
        # 이수구분 앞뒤가 모두 숫자면 뒤 칸을 학점으로 읽는다.
        self.assert_read(INFO.format("2026-2학기") + "<table>" + "".join(cells(*r[:3], "1", *r[4:5], r[5] + "/3", *r[6:]) for r in ROWS) + "</table>")
        # 등급이 하나도 없으면 분반 A·N·B를 성적으로 읽지 않는다.
        blank = INFO.format("2026 학년도 2 학기") + "<table>" + "".join(cells(*r[:9], "", "") for r in ROWS) + "</table>"
        self.assertEqual({(None, "registered")}, {v[:2] for v in grades(find(blank)[0]).values()})

    def test_card_page_like_the_cumulative_one_and_term_in_choices(self):
        table = "<table class='table_1'><thead>" + cells("구분", "교과명", "교과코드", "학점", "성적", "트랙", tag="th") + "</thead><tbody>" + "".join(
            cells(r[4], r[2], r[1], r[5], r[9], "제2트랙" if r[4] == "전선" else "") for r in ROWS) + "</tbody></table>"
        result, _ = self.assert_read("<div class='card'><div class='card-header'>2026 학년도 2 학기</div>" + table + "</div>")
        self.assertEqual([2, None, None], [c["trackSlot"] for c in result["courses"]])
        choices = ("<select name=yy><option>2027</option><option selected>2026</option><option>2025</option></select> 년도 "
                   "<select name=hakgi><option>1학기</option><option selected>2학기</option><option>하계학기</option></select>")
        self.assert_read(choices + table)

    def test_merged_headers_and_missing_end_tags(self):
        head = ("<tr><th rowspan=2>No<th rowspan=2>교과목코드<br>(분반)<th rowspan=2>교과목명<th rowspan=2>이수구분<th rowspan=2>학점<th colspan=2>성적"
                "<tr><th>점수<th>등급")
        rows = "".join(f"<tr><td>{r[0]}<td>{r[1]}-{r[3]}<td>{r[2]}<td>{r[4]}<td>{r[5]}<td>{r[7]}<td><font color=red>{r[9]}</font>" for r in ROWS)
        self.assert_read("<h3>2026학년도 제2학기 성적</h3><table>" + head + rows + "</table>")

    def test_notice_with_another_term_does_not_hide_the_table(self):
        page = ("<h3>2026 학년도 2 학기</h3><p>2026학년도 1학기부터 이의신청 사유를 고릅니다. 기간 2026.12.29 ~ 2027.1.2</p><table>"
                + cells(*HEAD) + "".join(cells(*r) for r in ROWS) + "</table>")
        self.assert_read(page)

    def test_page_without_a_term_is_flagged_for_the_student(self):
        table = "<table>" + cells(*HEAD) + "".join(cells(*r) for r in ROWS) + "</table>"
        self.assert_read(table, assumed=True)
        self.assert_read("<p>2026학년도 1학기 안내</p>" + table, assumed=True)  # 1학기에 없던 과목뿐이면 안내문의 학기다
        past = "<table>" + cells(*HEAD) + "".join(cells("1", c["courseCode"], c["title"], "A", "전선", "3", "", "", "", "A+", "") for c in OLD_COURSES) + "</table>"
        for page in (past, "<h3>2026 학년도 2 학기</h3>" + past):  # 지난 학기 과목을 이번 학기로 옮기지 않는다
            result, _ = find(page)
            self.assertEqual([], result["courses"])
            self.assertIn("지난 학기 과목", " ".join(result["checked"]))
        winter, _ = find("<h3>2026 학년도 동계 계절학기</h3>" + table)
        self.assertEqual([], winter["courses"])
        self.assertIn("적힌 학기 2026-W", " ".join(winter["checked"]))

    def test_unverified_text_stays_registered_and_withdrawn_rows_are_left_out(self):
        page = "<h3>2026 학년도 2 학기</h3><table>" + cells(*HEAD) + cells(*ROWS[0]) + cells(*ROWS[1][:9], "수업평가 미실시", "") + cells(
            "3", "V024301", "합성 포기", "A", "전선", "3", "", "", "포기", "", "") + cells("", "합계", "", "", "", "6", "", "", "", "", "") + "</table>"
        self.assertEqual({"V024201": ("A+", "completed", "major_elective", 3.0), "M02A011": (None, "registered", "liberal_distribution", 3.0)},
                         grades(find(page)[0]))
        failed = "<h3>2026 학년도 2 학기</h3><table>" + cells(*HEAD) + cells(*ROWS[0][:9], "F0", "") + "</table>"
        self.assertEqual({"V024201": ("F", "failed", "major_elective", 3.0)}, grades(find(failed)[0]))

    def test_frame_inside_the_page_is_opened(self):
        inner = "<h3>2026 학년도 2 학기</h3><table>" + cells(*HEAD) + "".join(cells(*r) for r in ROWS) + "</table>"
        _, asked = self.assert_read("<iframe src='synthetic_list.jsp?p=1'></iframe><iframe src='https://evil.example/x.jsp'></iframe>",
                                    **{"/jsp_21/student/grade/synthetic_list.jsp?p=1": inner})
        self.assertEqual([school_term.MENU, NOW_PATH, "/jsp_21/student/grade/synthetic_list.jsp?p=1"], asked)

    def test_school_reason_and_page_outline_without_personal_values(self):
        page = ("<script>alert('수업평가 기말조사에 참여하지 않아 조회할 수 없습니다.\\n(0000000)');</script><script>function send(){alert('저장');"
                "$.ajax({url:'synthetic_data.jsp?hakbun=0000000'})}</script><p>홍길동 (0000000) 합성학부 3 학년</p>"
                "<table>" + cells("학번", "성명", "학기") + cells("0000000", "홍길동", "2026학년도 1학기") + "</table>"
                "<form action='synthetic_save.jsp?id=0000000'><select name=yy></select><input type=hidden name=hakgi value=2></form>")
        result, _ = find(page)
        self.assertEqual("수업평가 기말조사에 참여하지 않아 조회할 수 없습니다. (…)", result["notice"])
        text = " ".join(result["checked"])
        for part in ("성적조회(현학기) 및 이의신청 · " + NOW_PATH, "적힌 학기 2026-1", "?|?|학기(2행)", "연결 synthetic_data.jsp", "synthetic_save.jsp(yy,hakgi)"):
            self.assertIn(part, text)
        for private in ("홍길동", "0000000"):
            self.assertNotIn(private, text + result["notice"])
        # 열 이름도 칸 순서도 모르는 표는 칸의 글자 종류만 남겨, 값을 보지 않고 고칠 수 있게 한다.
        odd, _ = find("<table>" + cells("가", "나", "다", "라", "마") + cells("홍길동", "V024201", "합성 모바일", "A+ (97)", "3.0") + "</table>")
        self.assertIn("표 1개 [?|?|?|?|?(2행) 예 가|A999999|가|등급(99)|9.9]", odd["checked"][-1])
        self.assertEqual(["", "등급", "등급", "A", "A99A999"], list(map(school_term.shape, ("", "Ａ＋", "b0", "P", "B02A123"))))
        plain, _ = find("<a href='x.jsp'>수업평가 기말조사 참여하기</a><p>수업평가 기말조사에 참여한 학생만 성적을 조회할 수 있습니다.</p>")
        self.assertIn("참여한 학생만", plain["notice"])

    def test_failures_are_recorded_and_never_raised(self):
        result, asked = find(OSError("down"), menu=OSError("down"))
        self.assertEqual([school_term.MENU, school_term.NOW_PAGE[1]], asked)  # 메뉴를 못 읽어도 알려진 주소는 열어 본다
        self.assertEqual(["학교 메뉴 · 열리지 않음", f"{school_term.NOW_PAGE[0]} · {school_term.NOW_PAGE[1]} · 열리지 않음"], result["checked"])
        blocked, _ = find("<title>Request Rejected</title>The requested URL was rejected.")
        self.assertIn(NOW_PATH + " · 학교 보안 장비가 막음", " ".join(blocked["checked"]))
        hidden, _ = find("", menu="<a href='#' onclick=\"go('grade_now',20260000)\">성적조회(현학기)</a>")
        self.assertIn("성적조회(현학기)(주소 모름: # go('grade_now',…))", hidden["checked"][0])


if __name__ == "__main__":
    unittest.main()
