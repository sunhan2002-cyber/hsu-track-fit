"""진로 검사 API. 계정은 합성이고 트랙과 진로 이름은 학교가 공개한 안내의 것이다."""
from tests.server.support import STUDENT_2
from tests.server.test_real_account_checks import RealAccountCase

URL = "/api/interest-test"
GLOBAL = "글로벌인재대학"


class InterestTests(RealAccountCase):
    def answer(self, liked, disliked=(), client=None, **extra):
        client = client or self.client
        return client.post(URL, json={"studentId": self.me(client)["studentId"], "liked": list(liked), "disliked": list(disliked), **extra})

    def tracks(self, *args, **kwargs):
        return {track["name"]: track for track in self.ok(self.answer(*args, **kwargs))["tracks"]}

    def test_the_statements_come_without_the_jobs_behind_them(self):
        shown = self.ok(self.client.get(URL))
        self.assertEqual(self.me()["studentId"], shown["studentId"])
        self.assertEqual({"id": "data", "text": "숫자와 자료에서 규칙을 찾아 설명하기", "interest": "데이터 분석"}, shown["items"][0])
        self.assertEqual({"id", "text", "interest"}, {key for item in shown["items"] for key in item})
        self.assertEqual((31, 3), (len(shown["items"]), shown["minLiked"]))
        self.assertTrue(shown["checkedOn"] and shown["official"]["url"].startswith("https://www.work24.go.kr/") and shown["official"]["message"])

    def test_tracks_come_with_the_official_jobs_that_link_them(self):
        answer = self.ok(self.answer(["data", "code", "money"], ["stage", "ai"]))
        self.assertEqual([{"code": "V024", "name": "웹공학트랙"}, {"code": "V022", "name": "빅데이터트랙"}], answer["held"])
        big = next(track for track in answer["tracks"] if track["code"] == "V022")
        self.assertEqual({"code": "V022", "name": "빅데이터트랙", "college": "IT공과대학", "introUrl": big["introUrl"], "interests": ["데이터 분석", "소프트웨어 개발"], "total": 5,
                          "liked": ["데이터베이스 개발자", "데이터베이스 관리자", "데이터 마이닝 개발자", "데이터 사이언티스트", "인공지능 소프트웨어 전문가"], "disliked": []}, big)
        self.assertTrue(big["introUrl"].startswith("https://www.hansung.ac.kr/"))
        self.assertEqual(["빅데이터트랙", "경제금융투자트랙"], [track["name"] for track in answer["tracks"]][:2])  # 끌리는 일 두 가지를 함께 살리는 트랙이다.
        self.assertEqual(["자율주행차 개발자", "기업 전산실 직원"], self.tracks(["circuit", "trade", "startup"], ["ai", "code"])["전자트랙"]["disliked"])

    def test_tracks_i_can_never_choose_are_left_out_and_named(self):
        mine = self.ok(self.answer(["language", "teach", "beauty"]))
        self.assertEqual(6, len(mine["closed"]))
        self.assertIn("한국언어문화교육학과", mine["closed"])
        self.assertFalse({track["name"] for track in mine["tracks"]} & set(mine["closed"]))
        self.assertEqual(["자기설계전공"], mine["unlisted"])  # 안내에 진로가 적혀 있지 않아 나올 수 없다.
        self.assertIn("창업트랙", self.tracks(["startup", "data", "manage"]))  # 한쪽 자리로는 고를 수 있다.

    def test_a_student_of_the_global_college_sees_its_departments(self):
        """소속 대학으로 알 수도 있고, 지금 쓰는 트랙으로 알 수도 있다."""
        for name, profile in (("student2", {"collegeId": GLOBAL}), ("student3", {"trackNames": ["SW융합학과", "웹공학트랙"]})):
            with self.subTest(profile):
                answer = self.ok(self.answer(["language", "teach", "beauty"], client=self.register(name, **profile)))
                self.assertEqual([], answer["closed"])
                self.assertIn("한국언어문화교육학과", [track["name"] for track in answer["tracks"]])

    def test_a_demo_student_without_official_tracks_can_take_it(self):
        answer = self.ok(self.answer(["data", "code", "ai"], client=self.session(STUDENT_2)))
        self.assertEqual([], answer["held"])
        self.assertTrue(answer["tracks"])

    def test_answers_are_checked_and_never_stored(self):
        before = self.dump()
        for liked, disliked, code in ((["data", "code"], [], "TOO_FEW_LIKED"), (["data", "code", "없는 문항"], [], "UNKNOWN_ITEM"), (["data", "code", "ai"], ["ai"], "BOTH_ANSWERS")):
            with self.subTest(code=code):
                self.assertRegex(self.fails(self.answer(liked, disliked), 400, code)["message"], "[가-힣]")
        self.fails(self.answer(["data"] * 61), 400, "INVALID_INPUT")
        self.fails(self.answer(["data", "code", "ai"], studentId="SYN-STU-01"), 409, "STUDENT_CHANGED")
        self.ok(self.answer(["data", "code", "ai"]))
        self.assertEqual(before, self.dump())

    def test_a_session_is_required(self):
        for method in ("get", "post"):
            self.fails(getattr(self.guest(), method)(URL), 401, "SESSION_REQUIRED")
