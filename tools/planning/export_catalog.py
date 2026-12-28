"""Build a private W2-JG-01 catalog from the locally held 2026-2 exports."""

import argparse
import csv
from collections import Counter, defaultdict
from datetime import date
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
MAJOR = {"전필": "major_required", "전선": "major_elective", "전기": "major_basic"}
LIBERAL = {"교필": "liberal_required", "일교": "liberal_elective"}
SYLLABUS = "https://info.hansung.ac.kr/jsp_21/student/kyomu/suupplan_main_view.jsp?code="


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def build(index, timetable, codes):
    """Only export selected columns. Never infer an allocation from a course prefix."""
    by_section = defaultdict(list)
    for entry in timetable:
        by_section[entry["kwamokcode"], entry["bunban"], entry["plan"]].append(entry)

    seen, titles, offerings = set(), {}, []
    plans = set()
    skipped = Counter()
    dates = set()
    for row in index:
        code, section, plan = row["과목코드"], row["분반"], row["계획서ID"]
        key = code, section, plan
        if row["학기"] != "2026-2" or not plan.startswith("20262") or key not in by_section:
            raise ValueError(f"학기 또는 시간표 대조 실패: {code}-{section}")
        if (code, section) in seen or plan in plans or not code or not section:
            raise ValueError(f"분반 식별자 누락 또는 중복: {code}-{section}")
        seen.add((code, section))
        plans.add(plan)
        title, credits = row["과목명"], float(row["학점"])
        url = row["출처"]
        if url != SYLLABUS + plan or not re.fullmatch(r"[a-zA-Z0-9_@-]+", plan):
            raise ValueError(f"계획서 출처 불일치: {code}-{section}")
        dates.add(date.fromisoformat(row["확인시각"][:10]))
        allocations = set()
        for entry in by_section.pop(key):
            if (entry["kwamokname"], float(entry["hakjum"]), entry["planurl"]) != (title, credits, url):
                raise ValueError(f"분반명·학점·원문 충돌: {code}-{section}")
            category, track = entry["isugubun"], entry["tcd"]
            if category in MAJOR and track in codes:
                allocations.add((track, MAJOR[category]))
            elif category in LIBERAL:
                allocations.add((None, LIBERAL[category]))
            else:
                skipped[category] += 1
        # The W2 DB has one title per code. Keep the original section title in the private index.
        base = title.removesuffix("(상상더학기)").strip()
        previous, previous_credits = titles.setdefault(code, (title, credits))
        if previous.removesuffix("(상상더학기)").strip() != base or previous_credits != credits:
            raise ValueError(f"과목코드별 명칭·학점 충돌: {code}")
        if title == base:
            titles[code] = title, credits
        objective = row["수업목표"].strip()
        if "@" in objective or re.search(r"01[016789][- ]?\d{3,4}[- ]?\d{4}", objective):
            raise ValueError(f"수업목표에 연락처 점검 필요: {code}-{section}")
        offerings.append(dict(courseCode=code, section=section, credits=credits,
                              objective=objective or None, syllabusUrl=url,
                              allocations=[dict(trackCode=t, category=k) for t, k in
                                           sorted(allocations, key=lambda item: (item[0] or "", item[1]))]))
    if by_section or not offerings or len(dates) != 1:
        raise ValueError("색인과 시간표의 분반 또는 수집일이 일치하지 않습니다.")
    for item in offerings:
        item["title"] = titles[item["courseCode"]][0]
    offerings.sort(key=lambda x: (x["courseCode"], x["section"]))
    payload = dict(catalogId="HSU-2026-2", term="2026-2", sourceStatus="needs_review",
                   checkedOn=dates.pop().isoformat(), offerings=offerings)
    payload["version"] = "local-" + hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:16]
    return payload, dict(skipped)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    if output.is_relative_to(ROOT):
        parser.error("학사자료는 저장소 밖의 비공개 폴더에만 저장하세요.")
    registry = json.loads((ROOT / "data/academic/programs-2026.json").read_text(encoding="utf-8"))
    data, skipped = build(rows(args.directory / "2026-2_수업목표_색인.csv"),
                          rows(args.directory / "2026-2_시간표_전체행.csv"),
                          {p["code"] for p in registry if p["code"]})
    with output.open("x", encoding="utf-8") as stream:
        json.dump(data, stream, ensure_ascii=False)
    print(data["version"], len(data["offerings"]), "분반, 자동 분류 제외 행", skipped)


if __name__ == "__main__":
    main()
