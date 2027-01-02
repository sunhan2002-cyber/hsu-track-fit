"""직업 카드(확정기준 5). 직무마다 필요한 역량을 준비한 것, 계획한 것, 부족한 경험으로 나누고 채울 과목과 비교과를 붙인다.

AI는 역량의 이름을 쓰고, 보낸 목록에서 그 역량을 연습하게 하는 과목과 활동을 고르기만 한다. 상태와 채울 것은 볼 때마다 저장한 이력과 대표 계획에서
다시 정하므로, 계획을 고쳐도 AI를 다시 부르지 않는다.
"""
from domain.planning import careers as rules
from domain.planning.mentions import mention
from domain.planning.tracks import load_facts
from trackfit_courses.engine import SKILLS

from . import catalog, course_facts, graduation, program_catalog, recommendations, roadmaps, schemas as s, topics
from .config import KST

MAX_MAJOR, MAX_GENERAL, MAX_PROGRAMS = 70, 16, 10  # AI에 보내는 목록의 크기
MAX_NEEDS, MAX_COURSES, MAX_TRACKS = 4, 2, 3
SKILL_WORDS = [word for words in SKILLS.values() for word in words]


def my_tracks(student):
    """내 트랙의 학교 공식 안내. 공식 자료가 없는 가상 트랙은 뺀다."""
    return [load_facts()["byCode"][code] for code in catalog.slots(student) if code in load_facts()["byCode"]]


def _open(program, now):
    closes = (program["application"] or {}).get("closesAt")
    return not closes or closes > now.astimezone(KST).isoformat()


def _today(now):
    return now.astimezone(KST).date().isoformat()


def menu(conn, scope, mine, facts, now):
    """AI가 역량마다 고를 수 있는 것 {번호: (종류, 과목코드나 공고 번호, 이름)}.

    내 트랙의 과목, 목표·관심이나 기본 역량이 이름에 있는 교양, 지금 신청할 수 있는 비교과다. 이미 facts로 보낸 이수 과목은 다시 보내지 않는다.
    """
    sent = {course_facts.plain(title) for f in facts if f["kind"] == "course" for title, _, status in [f["text"].rsplit(" · ", 2)]
            if status in ("completed", "registered")}
    listed = {}
    for c in sorted(roadmaps.catalog(conn, scope, _today(now))["courses"], key=lambda c: not c["offerings"]):  # 이름이 같은 과목은 시간표에 나온 쪽만 보낸다.
        if not c.get("custom") and course_facts.plain(c["title"]) not in sent:
            listed.setdefault(course_facts.plain(c["title"]), c)
    liked = topics.words(" ".join([mine["goal"] or "", *mine["interests"]]))
    general = [(2 * sum(mention(c["title"], w) is not None for w in liked) + any(mention(c["title"], w) for w in SKILL_WORDS), c)
               for c in listed.values() if s.trackless(c["category"])]
    general = sorted((row for row in general if row[0]), key=lambda row: (-row[0], row[1]["courseId"]))
    courses = [c for c in listed.values() if c["trackSlots"]][:MAX_MAJOR] + [c for _, c in general[:MAX_GENERAL]]
    programs = sorted((p for p in program_catalog.recommend(mine, [], program_catalog.listing(conn)) if _open(p, now)), key=lambda p: (-p["relevanceScore"], p["id"]))
    return {**{f"C{n}": ("course", c["courseId"], c["title"]) for n, c in enumerate(courses, 1)},
            **{f"P{n}": ("program", p["id"], p["title"][:60]) for n, p in enumerate(programs[:MAX_PROGRAMS], 1)}}


def payload(student, facts, choices):
    """AI에 보내는 것 전부. 과목과 비교과는 이름만 보내고 학점, 성적, 계획은 보내지 않는다."""
    rows = {kind: [f"{key}|{title}" for key, (own, _, title) in choices.items() if own == kind] for kind in ("course", "program")}
    return {"facts": facts, "tracks": [{key: track[key] for key in ("name", "jobs", "skills")} for track in my_tracks(student)],
            "courses": rows["course"], "programs": rows["program"]}


def needs(found, facts, choices, clean):
    """AI가 적은 역량에서 저장할 것. 보낸 적 없는 번호는 버린다."""
    known, kept = {**{f["id"]: ("fact", f["id"]) for f in facts}, **{key: row[:2] for key, row in choices.items()}}, {}
    for need in found:
        if name := clean(need.ability, 40):
            kept.setdefault(name.casefold(), {"ability": name, "links": [known[i] for i in need.ids if i in known]})
    return list(kept.values())[:MAX_NEEDS]


class _Standing:
    """이 학생의 과목과 활동이 지금 어떤 상태인지. 코드가 달라도 이름이 같으면 같은 것으로 본다."""

    def __init__(self, conn, scope, mine, facts, activity_text, now):
        case = graduation.Case(conn, scope)
        plan = case.actual(roadmaps.main(conn, scope)) or {"items": [], "activities": []}
        self.now, self.facts, self.found = now, {f["id"]: f for f in facts}, {}
        self.listed = {c["courseId"]: c for c in roadmaps.catalog(conn, scope, _today(now))["courses"]}
        self.programs = {p["id"]: p for p in program_catalog.listing(conn)}
        self.activities = {activity_text(a): a["title"] for a in mine["activities"]}
        # 먼저 적은 것이 남는다. 마친 것, 수강 중인 것, 계획한 것 순서로 적는다.
        for status in ("completed", "registered"):
            for course in mine["courses"]:
                if course["status"] == status:
                    self._add("course", course["title"], course["term"], status, course["courseCode"])
        for activity in mine["activities"]:
            if activity.get("level") != "needs-practice":  # 더 연습하고 싶다고 적은 활동은 준비한 근거로 세지 않는다.
                self._add("activity", activity["title"], activity.get("term"), "completed")
        for item in plan["items"]:
            if item["status"] in ("planned", "registered"):
                self._add("course", case.courses[item["courseId"]]["title"], item["term"], "planned", item["courseId"])
        for activity in plan["activities"]:
            self._add("activity", activity["title"], activity["term"], "planned")

    def _add(self, kind, title, term, state, code=""):
        for name in {course_facts.plain(title), code.upper()}:
            self.found.setdefault((kind, name), {"kind": kind, "title": title, "term": term, "state": state})

    def find(self, kind, key):
        """저장한 번호 하나가 지금 가리키는 것. 목표처럼 경험이 아닌 것과 이제 없는 것은 None이다."""
        if kind == "fact":
            fact = self.facts[key]
            title = self.activities[fact["text"]] if fact["kind"] == "activity" else fact["text"].rsplit(" · ", 2)[0]
            return self.found.get((fact["kind"], course_facts.plain(title)))
        if kind == "course":
            course = self.listed.get(key)
            return course and (self.found.get(("course", key.upper())) or self.found.get(("course", course_facts.plain(course["title"])))
                               or {"state": "open", "course": _option(course)})
        program = self.programs.get(key)
        return program and (self.found.get(("activity", course_facts.plain(program["title"]))) or ({"state": "open", "program": program} if _open(program, self.now) else None))


def _option(course):
    """채울 과목 후보. 시간표에 나온 적이 없는 과목은 공식 교육과정을 근거로 적는다."""
    track = next((load_facts()["byCode"][code] for code in course["tracks"] if code in load_facts()["byCode"]), None)
    shown = recommendations._listing(course, course["offerings"][-1]) if course["offerings"] else {
        "title": course["title"], "term": None, "offering": "unverified",
        "source": track and {"label": f"{track['name']} 교육과정", "url": track["curriculumUrl"], "checkedOn": load_facts()["checkedOn"], "kind": "official"}}
    return {"id": f"course:{course['courseId']}", "courseId": course["courseId"], "kind": "general" if s.trackless(course["category"]) else "major",
            "category": course["category"], "credits": course["credits"], "curriculumTerms": course["curriculumTerms"], **shown}


def _need(need, standing):
    links = []
    for link in (standing.find(*found) for found in need["links"]):
        if link and link not in links:
            links.append(link)
    state, about = rules.standing(links)
    return {"ability": need["ability"], "state": state, "evidence": [link for link in about if link["state"] != "open"],
            "courses": [link["course"] for link in about if "course" in link][:MAX_COURSES], "programs": [link["program"] for link in about if "program" in link][:1]}


def cards(conn, scope, student, careers, mine, facts, activity_text, now):
    """저장된 직무에 지금 상태와 공식 트랙을 붙인 것."""
    standing, guide, slots = _Standing(conn, scope, mine, facts, activity_text, now), load_facts()["byCode"], catalog.slots(student)
    return [{**career, "needs": [_need(need, standing) for need in career["needs"]],
             "tracks": [{"name": guide[code]["name"], "slot": slots.get(code), "jobs": names, "introUrl": guide[code]["introUrl"]}
                        for code, names in rules.tracks_for(career["title"], load_facts()["tracks"], slots)[:MAX_TRACKS]]} for career in careers]
