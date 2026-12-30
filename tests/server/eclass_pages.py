"""합성 e-Class 화면. 공개된 화면 구조(@dotbugi/lms-parser)를 따라 만든 HTML이며 실제 강좌나 학생의 자료가 아니다.

서버 검사(test_eclass)와 E2E(frontend/e2e/fixture_app.py)가 함께 쓴다. 날짜는 2026-12-14(월)이 든 주에 맞췄다.
"""


HOME = """<ul class="my-course-lists">
 <li class="course_label_re_02"><a class="course_link" href="https://learn.hansung.ac.kr/course/view.php?id=101">
  <div class="course-title"><h3>합성 자료구조 [A]<span class="new">NEW</span></h3><p>합성 교수</p></div></a></li>
 <li class="course_label_ec"><a class="course_link" href="/course/view.php?id=102"><div class="course-title"><h3>합성 비교과</h3></div></a></li>
 <li><a class="course_link" href="https://evil.example/course/view.php?id=103"><div class="course-title"><h3>바깥 주소</h3></div></a></li>
</ul>"""


def vod(number, title, period, extra=""):
    return (f'<li class="activity vod modtype_vod {extra}"><div class="activityinstance"><a href="/mod/vod/view.php?id={number}">'
            f'<span class="instancename">{title}<span class="accesshide"> 동영상</span></span></a>'
            f'<span class="text-ubstrap">{period}</span><span class="text-info">, 30:00</span></div></li>')


CONTENT = f"""<ul><li id="section-14"><span class="sectionname">14주차 [12월7일 - 12월13일]</span><ul>
 {vod(1, '지난 영상', '2026-12-07 00:00:00 ~ 2026-12-13 23:59:59')}
 {vod(2, '숨긴 영상', '2026-12-07 00:00:00 ~ 2026-12-13 23:59:59', 'dimmed')}</ul></li>
<li id="section-15"><span class="sectionname">15주차 [12월14일 - 12월20일]</span><ul>
 {vod(3, '같은 제목', '2026-12-14 00:00:00 ~ 2026-12-20 23:59:59')}
 {vod(4, '같은 제목', '2026-12-14 00:00:00 ~ 2026-12-20 23:59:59')}
 {vod(5, '출석부에 없는 영상', '2026-12-14 00:00:00 ~ 2026-12-27 23:59:59')}
 {vod(3, '같은 제목', '2026-12-14 00:00:00 ~ 2026-12-20 23:59:59')}</ul></li></ul>"""
ATTENDANCE = """<table class="user_progress_table"><thead><tr><th></th><th>강의 자료</th><th>출석인정 요구시간</th><th>총 학습시간</th>
<th>출석</th><th>주차 출석</th></tr></thead><tbody>
<tr><td rowspan="1">14</td><td>지난 영상</td><td>27:00</td><td>-</td><td>X</td><td rowspan="1">X</td></tr>
<tr><td rowspan="2">15</td><td>같은 제목</td><td>27:00</td><td>30:10 <button>상세보기</button></td><td>O</td><td rowspan="2">X</td></tr>
<tr><td>같은 제목</td><td>27:00</td><td>1:02</td><td>X</td></tr></tbody></table>"""
ASSIGN = """<table class="generaltable"><tbody>
<tr><td class="cell c0">15주차</td><td class="cell c1"><a href="view.php?id=5">과제 가</a></td><td class="cell c2">2026-12-18 23:59</td><td class="cell c3">미제출</td></tr>
<tr><td class="cell c0"></td><td class="cell c1"><a href="view.php?id=6">과제 나</a></td><td class="cell c2">-</td><td class="cell c3">제출 완료</td></tr>
<tr><td class="cell c0"></td><td class="cell c1"><a href="view.php?id=7">과제 다</a></td><td class="cell c2">다음 수업 전</td><td class="cell c3">미제출</td></tr>
</tbody></table>"""
QUIZ = """<table class="generaltable"><tbody>
<tr><td class="cell c0">15주차</td><td class="cell c1"><a href="view.php?id=9">퀴즈 가</a></td><td class="cell c2">2026-12-16 18:00</td></tr>
<tr><td class="cell c0">15주차</td><td class="cell c1"><a href="view.php?id=10">퀴즈 나</a></td><td class="cell c2">2026-12-22 18:00</td></tr>
<tr><td class="cell c0">3주차</td><td class="cell c1"><a href="view.php?id=11">옛 퀴즈</a></td><td class="cell c2">2026-09-20 18:00</td></tr></tbody></table>"""
PAGES = {"/login.php": '<form class="form-login"></form>', "/login/index.php": "", "/": HOME,
         "/course/view.php?id=101": CONTENT, "/report/ubcompletion/user_progress_a.php?id=101": ATTENDANCE,
         "/mod/assign/index.php?id=101": ASSIGN, "/mod/quiz/index.php?id=101": QUIZ,
         "/mod/quiz/view.php?id=9": "<p>응시 전</p>",
         "/mod/quiz/view.php?id=10": '<table class="quizattemptsummary"><tbody><tr><td>1</td></tr></tbody></table>'}
