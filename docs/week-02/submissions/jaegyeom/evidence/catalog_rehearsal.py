"""팀장 인계 양식의 '가짜' 색인·시간표를 실제 규모로 만들어 변환 도구 → 두 번 적재 → 추천 API까지 확인한다. 실제 학교 자료가 아니다."""
import csv, json, pathlib, subprocess, sys, tempfile, time
from collections import Counter
root = pathlib.Path(sys.argv[1]); sys.path.insert(0, str(root))
from fastapi.testclient import TestClient
from server import catalog, db, seed
from server.app import create_app
from server.config import Settings
from trackfit_courses.server_adapter import create_course_engine
tmp = pathlib.Path(tempfile.mkdtemp())
codes = [p["code"] for p in json.loads((root / "data/academic/programs-2026.json").read_text()) if p["code"]]
URL = "https://info.hansung.ac.kr/jsp_21/student/kyomu/suupplan_main_view.jsp?code="
index, table, n = [], [], 0
WORDS = ["자료 조사와 데이터 분석을 연습한다.", "팀 프로젝트로 협업한다.", "발표와 토론을 한다.", "이론을 이해한다.", ""]
for c in range(778):
    code = f"TEST{c:04}"
    if c < 480:
        kinds = [(["전기", "전필", "전선"][c % 3], codes[c % len(codes)])]
        if c % 7 == 0: kinds.append(("전선", codes[(c + 1) % len(codes)]))
        if c % 11 == 0: kinds.append(("MD전선", "X"))
    else: kinds = [(["교필", "일교", "일교", "선필교"][c % 4], "")]
    for b in range(2 if c < 711 else 1):
        plan = f"20262{code}{b}"; n += 1
        row = {"학기": "2026-2", "과목코드": code, "분반": chr(65 + b), "과목명": f"검사 과목 {c}", "학점": "3", "계획서ID": plan, "수업목표": WORDS[(c + b) % 5], "출처": URL + plan, "확인시각": "2026-12-20T10:00:00"}
        index.append(row)
        for k, t in kinds: table.append({"kwamokcode": code, "bunban": row["분반"], "plan": plan, "kwamokname": row["과목명"], "hakjum": "3", "planurl": URL + plan, "isugubun": k, "tcd": t})
def write(name, rows):
    with (tmp / name).open("w", encoding="utf-8-sig", newline="") as f: w = csv.DictWriter(f, rows[0]); w.writeheader(); w.writerows(rows)
write("2026-2_수업목표_색인.csv", index); write("2026-2_시간표_전체행.csv", table)
out = subprocess.run([sys.executable, "-m", "tools.planning.export_catalog", str(tmp), str(tmp / "catalog.json")], cwd=root, capture_output=True, text=True); print("변환:", out.stdout.strip().split(" ", 1)[1], out.stderr.strip()[-200:])
file = catalog.parse(json.loads((tmp / "catalog.json").read_text())); s = Settings(data_dir=tmp / "data"); seed.seed(s.db_path)
with db.opened(s.db_path) as conn:
    for label in ("첫 적재", "두 번째"):
        with db.transaction(conn): r = catalog.load(conn, file, db.utcnow())
        print(label, {k: r[k] for k in ("added", "updated", "unchanged", "unlisted", "missingObjective")})
    rows = [x for x in catalog.sections(conn, "2026-2") if x["courseId"].startswith("TEST")]
    want = {(o.courseCode, o.section): o.objective for o in file.offerings}
    print("목표 불일치", sum(x["objective"] != want[x["courseId"], x["section"]] for x in rows), "상태", Counter(x["status"] for x in rows), "2027-1", len(catalog.sections(conn, "2027-1")))
    for sid, extra in (("TEST-DUAL", dict(primaryTrackCode="V021", secondaryTrackCode="Y040")),):
        rec = {"studentId": sid, "cohortYear": 2024, "collegeId": None, "trackIds": [], "goal": None, "isSynthetic": False, "programPath": "regular_dual", "admissionType": "freshman", "exceptionStatus": "standard", **extra}
        conn.execute("INSERT INTO students VALUES (?, 0, ?)", (sid, json.dumps(rec)))
with TestClient(create_app(s, course_engine=create_course_engine(s.db_path))) as c:
    for sid in ("TEST-DUAL", "SYN-STU-02", "SYN-STU-03"):
        c.post("/api/demo/sessions", json={"studentId": sid}); ts = []
        for _ in range(4):
            t = time.perf_counter(); r = c.get("/api/recommendations"); ts.append(time.perf_counter() - t)
        d = r.json(); k = d["courses"]
        print(sid, r.status_code, d.get("engineStatus"), f"{sorted(ts)[1]*1000:.0f}ms {len(r.content)//1024}KB 후보 {len(k)}", Counter((x["courseId"][:4], x["source"]["kind"], x["offering"]) for x in k), Counter(x["reason"][:22] for x in k).most_common(3))
