"""시연에서 운영 화면을 보여 줄 가상 학생 1,400명의 기록. 2027학년도 1학기를 개강하고 둘째 주까지 썼다고 보고 만든다.

실제 학생의 기록은 쓰지 않으며 언제 만들어도 같은 값이 나온다. 트랙, 과목, 진로의 이름만 학교의 공개 교육과정에서 가져온다.
"""
from collections import Counter
from datetime import date, timedelta
from random import Random

from domain.planning import pathways
from domain.planning.tracks import check_pair, load_facts, minimums

TODAY, TERM, PEOPLE = date(2027, 3, 12), "2027-1", 1400
# 처음 만드는 학생은 수강신청을 앞둔 2월 초와 개강하는 3월 초에 몰린다고 보았다. 앞이 12주 전이다.
_MADE = (1, 1, 2, 2, 3, 4, 14, 20, 7, 6, 27, 13)
_EDITED = (1, 1, 2, 2, 3, 3, 9, 16, 9, 6, 24, 24)
_PAGES = {"roadmap": 60, "today": 34, "progress": 30, "tracks": 24, "recommendations": 22, "interests": 16, "history": 15, "mypage": 14, "explore": 12,
          "consultation": 6, "review": 5, "documents": 5, "quests": 4, "portfolio": 4, "results": 2}


def rows():
    """operations.Records의 값들."""
    rng, people, courses, saves, recent = Random(1400), {}, [], [], []
    plans = {track["code"]: pathways.pathway([track], minimums()) for track in load_facts()["tracks"] if track["code"][0] in "PRTV"}  # 서로 함께 고를 수 있는 트랙들
    tracks = [track for track in load_facts()["tracks"] if plans.get(track["code"])]
    rng.shuffle(tracks)
    liked = {track["code"]: 1 / (n + 3) for n, track in enumerate(tracks)}
    lately = [TODAY - timedelta(days=ago) for ago in range(30)]
    busy = [(3 if day >= date(2027, 3, 2) else 1) * (1 if day.weekday() < 5 else .5) for day in lately]  # 개강한 뒤와 평일에 더 쓴다고 보았다.
    monday = TODAY - timedelta(days=TODAY.weekday())

    def pick(among):
        return rng.choices(among, [liked[track["code"]] for track in among])[0]

    def saved(week, first):
        """그 주의 하루. 오늘보다 뒤면 오늘이다."""
        saves.append((number, min(TODAY, monday - timedelta(weeks=11 - week) + timedelta(days=rng.randrange(7))), first))

    for number in range(PEOPLE):
        year = rng.choices((1, 2, 3, 4), (62, 20, 11, 7))[0]
        first = pick(tracks)
        near = [track for track in tracks if track["unit"] == first["unit"]] if rng.random() < .7 else tracks
        second = next(track for track in iter(lambda: pick(near) if rng.random() < .9 else pick(tracks), None)
                      if track is not first and check_pair(first["code"], track["code"])["status"] != "blocked")
        mine = [first] if year == 1 else [first, second]
        people[number] = {"cohort": 2028 - year - (year > 2 and rng.random() < .3), "year": year, "tracks": [track["name"] for track in mine] if year > 1 else [],
                          "goal": rng.choices(first["jobs"][:4], (4, 3, 2, 1))[0] if rng.random() < .7 else None, "transfer": year > 2 and rng.random() < .08, "unmatched": False}
        if rng.random() < (.82, .78, .7, .58)[year - 1]:
            week = rng.choices(range(12), _MADE)[0]
            saved(week, True)
            for _ in range(min(6, int(rng.expovariate(.6)))):
                saved(rng.choices(range(week, 12), _EDITED[week:])[0], False)
            chosen = {course["code"]: (term["level"], course) for track in reversed(mine) for term in plans[track["code"]] for course in term["courses"]}
            for code, (level, course) in chosen.items():
                term = pathways.term_at(level, TERM, year, TERM)
                if pathways.level_of(term, TERM, year) == level and rng.random() < .8:
                    state = rng.choices(("applied", "failed", "cancelled", "planned"), (82, 7, 3, 8))[0] if term == TERM else "planned"
                    courses.append((number, term, code, course["title"], course["credits"], state))
        for day in sorted(set(rng.choices(lately, busy, k=int(rng.expovariate(.3))))):
            pages = {"home", *rng.choices(list(_PAGES), list(_PAGES.values()), k=rng.randrange(1, 4))}
            recent += [(number, day, page) for page in sorted(pages)]
    days = Counter((day, page) for _, day, page in recent) + Counter((day, "") for _, day in {(number, day) for number, day, _ in recent})
    return TODAY, people, courses, saves, recent, [(*key, count) for key, count in sorted(days.items())]
