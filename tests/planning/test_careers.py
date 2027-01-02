"""직업 카드의 규칙: 역량의 상태와 공식 트랙 찾기. 직무 이름은 학교가 공개한 트랙 안내의 것이거나 합성이다."""
import unittest

from domain.planning.careers import standing, tracks_for
from domain.planning.tracks import load_facts

DONE, NOW, PLAN, OPEN = ({"state": state} for state in ("completed", "registered", "planned", "open"))


class StandingTests(unittest.TestCase):
    def test_a_finished_record_outweighs_a_plan_and_a_plan_outweighs_nothing(self):
        for links, expected in (([], ("missing", [])), ([OPEN], ("missing", [OPEN])), ([OPEN, PLAN, NOW], ("planned", [PLAN, NOW])),
                                ([PLAN, OPEN, DONE], ("ready", [DONE])), ([DONE, NOW, {**DONE, "title": "둘째"}], ("ready", [DONE, {**DONE, "title": "둘째"}]))):
            with self.subTest(links=links):
                self.assertEqual(expected, standing(links))


class TrackTests(unittest.TestCase):
    TRACKS = [{"code": "A", "jobs": ["합성 분석가", "패션디자이너"]}, {"code": "B", "jobs": ["공간 합성 분석가", "편사연구원"]}, {"code": "C", "jobs": ["합성·분석가", "연구원", "UX 합성 기획자"]}]

    def found(self, job, *mine):
        return tracks_for(job, self.TRACKS, mine)

    def test_spacing_and_a_short_extra_word_do_not_hide_the_same_job(self):
        self.assertEqual([("A", ["합성 분석가"]), ("C", ["합성·분석가"]), ("B", ["공간 합성 분석가"])], self.found("합성분석가"))  # 똑같은 이름이 먼저다.
        self.assertEqual([("B", ["공간 합성 분석가"]), ("A", ["합성 분석가"]), ("C", ["합성·분석가"])], self.found("합성 분석가", "B", "V999"))  # 내 트랙이 맨 앞이다.
        self.assertEqual([("C", ["UX 합성 기획자"])], self.found("ux합성기획자"))

    def test_a_short_or_mostly_different_name_is_another_job(self):
        self.assertEqual([("C", ["연구원"])], self.found("연구원"))  # '편사연구원'은 다른 직무다.
        self.assertEqual([], self.found("디자이너"))  # '패션디자이너'의 일부일 뿐이다.
        self.assertEqual([], self.found("합성 데이터 시각화 분석가"))
        self.assertEqual([], self.found("국제 금융 합성 분석가 전문 강사"))  # 절반이 넘게 다르다.
        self.assertEqual([], self.found("없는 직무"))

    def test_official_track_pages_name_the_jobs(self):
        names = {code: jobs for code, jobs in tracks_for("데이터 사이언티스트", load_facts()["tracks"], {"V022": 2})}
        self.assertEqual("V022", next(iter(names)))
        self.assertEqual(["데이터 사이언티스트"], names["V022"])


if __name__ == "__main__":
    unittest.main()
