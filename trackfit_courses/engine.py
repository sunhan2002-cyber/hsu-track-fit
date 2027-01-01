import hashlib
import json
import re
import threading
from pathlib import Path

# Existing UI skill IDs. Further skills require a consumer agreement.
SKILLS = {
    "presentation": ("발표", "토론", "presentation", "debate"),
    "writing": ("글쓰기", "논문 작성", "writing"),
    "research": ("자료 조사", "자료조사", "데이터 분석", "research"),
    "collaboration": ("협업", "팀 프로젝트", "collaboration"),
    "portfolio": ("포트폴리오", "portfolio"),
}
SKILL_LABELS = {"presentation": "발표", "writing": "글쓰기", "research": "자료 조사", "collaboration": "협업", "portfolio": "포트폴리오"}
TAG_VERSION = "proposal-1"


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


class ObjectiveIndex:
    def __init__(self, path=None):
        self.lock = threading.RLock()
        self.entries = {}
        self.updates = 0
        self.path = Path(path) if path else None
        if self.path and self.path.exists():
            for entry in json.loads(self.path.read_text(encoding="utf-8")):
                self.entries[tuple(entry["key"])] = entry["value"]

    def index(self, course):
        with self.lock:
            return self._index(course)

    def _index(self, course):
        text = course.get("objectives") or ""
        key = (course["courseId"], digest(text), TAG_VERSION)
        if key not in self.entries:
            evidence = []
            # Only explicit positive objective statements; titles are never used.
            for sentence in re.split(r"[.!?\n]", text):
                if any(word in sentence for word in ("무관", "않", "제외", "not ")):
                    continue
                for skill, words in SKILLS.items():
                    if any(word in sentence.lower() for word in words):
                        evidence.append({"tag": skill, "quote": sentence.strip()})
            self.entries[key] = {"objectiveHash": key[1], "tagVersion": TAG_VERSION,
                                 "status": "indexed" if evidence else "insufficient_evidence",
                                 "evidence": evidence}
            self.updates += 1
            if self.path:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                temporary = self.path.with_suffix(".tmp")
                temporary.write_text(json.dumps([{"key": k, "value": v} for k, v in self.entries.items()],
                                               ensure_ascii=False), encoding="utf-8")
                temporary.replace(self.path)
        return json.loads(json.dumps(self.entries[key]))


def area_ids(course):
    """이 과목이 채울 수 있는 졸업 영역. 제1·제2트랙에 모두 속하면 두 영역 모두다."""
    if (course.get("category") or "").startswith("liberal"):
        return ["liberal"]
    return [f"major{slot}" for slot in ([course["trackSlot"]] if course.get("trackSlot") else course.get("trackSlots") or [])]


def shortage(area):
    """졸업 영역이 얼마나 남았는지. 숫자가 확인되지 않았으면 졸업 점검의 이유를 그대로 쓴다."""
    if area.get("minimum") is None or area.get("remaining") is None:
        return area["reason"]
    return f"{area['label']} {area['minimum']:g}학점 가운데 {area['remaining']:g}학점이 남았습니다."


def recommend(*, student, history, graduation, courses, required, term="2027-1", index=None, limit=30):
    """Callable for server.recommendations.evaluate(engine=...). No storage mutation.

    course["notes"]는 학생의 과목 소감에서 나온 근거 [{"weight", "text"}]다. 필수, 재수강, 부족한 영역, 내 트랙의 순서는 그대로 두고 그 안에서만 앞뒤를 바꾼다.
    """
    index = index or ObjectiveIndex()
    completed = {c.get("courseCode") for c in history.get("courses", [])
                 if c.get("status") == "completed"}
    needs = {x["courseId"]: x for x in required}
    targets = set(student.get("desiredSkills", []))
    # Only declared goal/interest words drive matching; no inferred student weakness.
    preference = " ".join([history.get("goal") or student.get("goal") or "", *history.get("interests", [])]).lower()
    targets.update(skill for skill, words in SKILLS.items() if any(word in preference for word in words))
    career_skills = {"UX 리서처": ("research", "presentation"), "서비스 기획": ("collaboration", "presentation"),
                     "콘텐츠": ("writing", "portfolio"), "데이터 분석": ("research",)}
    targets.update(skill for name, skills in career_skills.items() if name.lower() in preference for skill in skills)
    targets.update(a.get("skill") for a in history.get("activities", [])
                   if a.get("level") == "needs-practice")
    experience_text=' '.join(a['title'] for a in history.get('activities',[]))
    experience_tags={tag for tag,words in SKILLS.items() if any(word.casefold() in experience_text.casefold() for word in words)}
    experience_tags.update(tag for c in history.get('courseExperience',[]) for tag in c['tags'])
    normalize=lambda text:re.sub(r'[\W_]+','',text).casefold()
    failed_codes={c['courseCode'].upper() for c in history.get('courses',[]) if c['status']=='failed'}
    failed_titles={normalize(c['title']) for c in history.get('courses',[]) if c['status']=='failed'}
    # 계획한 과목까지 더해 이미 다 채우는 영역은 부족하다고 하지 않는다.
    gaps = {a.get("areaId"): a for a in graduation.get("areas", [])
            if a.get("status") == "missing" and a.get("projectedRemaining") != 0}
    result = []
    for course in sorted(courses, key=lambda c: c["courseId"]):
        code = course.get("courseCode", course["courseId"])
        if code in completed or not course.get("category"):
            continue
        if course.get("eligibility") == "ineligible":
            continue
        prerequisites = course.get("prerequisites", [])
        if course.get("prerequisitesStatus") == "verified" and not set(prerequisites) <= completed:
            continue
        offerings = [o for o in course.get("offerings", []) if o["term"] <= term]
        if not offerings:
            continue
        offering = sorted(offerings, key=lambda o: (o["term"], o.get("section", "")))[-1]
        status = "past" if offering["term"] < term else "unverified"
        if (offering["term"] == term and offering.get("status") == "confirmed"
                and offering.get("sourceStatus") == "verified" and offering.get("sourceUrl")):
            status = "confirmed"
        uncertain = (course.get("eligibility", "unknown") == "unknown"
                     or course.get("prerequisitesStatus", "unknown") != "verified")
        if uncertain and status == "confirmed":
            status = "unverified"
        tags = sorted({e["tag"] for e in index.index(course)["evidence"]})
        need = needs.get(course["courseId"])
        area = next((gaps[name] for name in area_ids(course) if name in gaps), None)
        matched = sorted(targets.intersection(tags))
        related=sorted(experience_tags.intersection(tags))
        notes = course.get("notes") or []
        fit = sum(n["weight"] for n in notes)
        retry=code.upper() in failed_codes or normalize(course['title']) in failed_titles
        practice = "역량 연습: " + ", ".join(SKILL_LABELS[t] for t in matched)
        explore = '이수 과목의 수업목표·참여 활동과 관련된 주제 탐색: ' + ', '.join(SKILL_LABELS[t] for t in related) + ' · 역량 습득을 단정하지 않습니다.'
        if retry:
            reason = '미이수 과목 이력과 연결 · 재수강 또는 대체 이수 가능 여부를 확인하세요.'
        elif need or area:
            reason = need["reason"] if need else shortage(area)
            if matched:
                reason += " · " + practice
        else:
            reason = practice if matched else explore if related else (
                "선택한 트랙의 과목" if course.get("trackSlot") or course.get("trackSlots") else "탐색 후보")
        if uncertain:
            reason += " · 수강 조건 확인 필요"
        source = {"label": offering["term"] + " 과목 목록",
                  "url": offering.get("sourceUrl"), "checkedOn": offering.get("checkedOn", "미기재"),
                  "kind": "official" if offering.get("sourceStatus") == "verified" else "synthetic"}
        candidate = {"id": "course:" + course["courseId"], "courseId": course["courseId"],
                     "title": course["title"], "kind": "general" if course["category"].startswith("liberal") or course["category"] == "free_elective" else "major",
                     "term": offering["term"], "offering": status, "tags": tags, "reason": reason,
                     "source": source, "ruleId": need.get("ruleId") if need else area.get("ruleId") if area else None,
                     "notes": [{"effect": "up" if n["weight"] > 0 else "down", "text": n["text"]} for n in notes]}
        # 근거가 같으면 학생의 트랙 과목이 먼저다. 과목코드순으로만 자르면 GEN…이 상위 30개를 채워 전공이 사라진다.
        own = bool(course.get("trackSlot") or course.get("trackSlots"))
        close = own or bool(related) and fit >= 0  # 맞지 않았다고 한 방식의 과목은 들은 과목과 이어져도 앞세우지 않는다.
        priority = (not bool(need),not retry,not bool(area),-len(matched),not close,-len(related)-fit,not own,course["courseId"])
        result.append((priority, candidate))
    # Unique catalog course IDs; sections are represented by one stable offering.
    unique = {}
    for priority, candidate in sorted(result, key=lambda r: r[0]):
        unique.setdefault(candidate["courseId"], candidate)
    return list(unique.values())[:limit]  # deterministic bound; required candidates remain first


def explain(candidates, *, model_call=None, cache=None):
    """Optional, bounded evidence selection. Free text is not trusted as new facts.

    Provider returns [{id, reason}] using exactly the supplied reasons. This
    deliberately restricts the first contract to verified wording reuse.
    """
    baseline = {"courses": candidates, "status": "rules", "calls": 0}
    if model_call is None or not candidates:
        return baseline
    payload = [{"id": c["id"], "reason": c["reason"][:500]} for c in candidates[:5]]
    if len(json.dumps(payload).encode()) > 16000:
        return {**baseline, "status": "input_limit"}
    key = digest(payload)
    if cache is not None and key in cache:
        return {**baseline, "explanations": cache[key], "status": "cached"}
    try:
        response = model_call(payload)
        if response != payload:
            raise ValueError("unsupported evidence or candidate")
    except Exception:
        return {**baseline, "status": "fallback", "calls": 1}
    if cache is not None:
        cache[key] = response
    return {**baseline, "explanations": response, "status": "validated", "calls": 1}
