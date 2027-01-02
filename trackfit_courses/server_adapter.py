"""Read-only bridge for the existing course_engine injection contract."""
from .engine import ObjectiveIndex, recommend


def create_course_engine(db_path, index_path=None):
    import json,re
    from server import catalog, db
    index = ObjectiveIndex(index_path)

    def engine(**inputs):
        courses = []
        enriched=dict(inputs['history'])
        with db.opened(db_path) as conn:
            cache={}
            def hydrate(original):
                if original['courseId'] in cache:return cache[original['courseId']]
                course = dict(original)
                offerings = course.get("offerings", [])
                # 이미 들은 과목은 courses 표에서 와서 개설 학기가 붙어 있지 않다.
                latest = max((o["term"] for o in offerings), default=None) or conn.execute(
                    "SELECT max(term) FROM offerings WHERE course_id = ? AND listed = 1", (course["courseId"],)).fetchone()[0]
                rows = catalog.sections(conn, latest, course["courseId"]) if latest else []
                course["objectives"] = "\n".join(sorted({r["objective"] for r in rows if r.get("objective")}))
                cache[course['courseId']]=course
                return course
            for original in inputs['courses']:courses.append(hydrate(original))
            all_courses=[*catalog.shared(conn)['data']['courses'],*(c for c in inputs['courses'] if c.get('custom'))]
            by_code={c['courseId'].upper():c for c in all_courses}
            normalize=lambda text:re.sub(r'[\W_]+','',text).casefold()
            experiences=[]
            for h in inputs['history']['courses']:
                if h['status']!='completed':continue
                same=by_code.get(h['courseCode'].upper())
                if not same:
                    found=[c for c in all_courses if normalize(c['title'])==normalize(h['title'])]
                    same=found[0] if len(found)==1 else None
                if same:
                    tags=sorted({e['tag'] for e in index.index(hydrate(same))['evidence']})
                    if tags:experiences.append({'title':h['title'],'tags':tags})
            enriched['courseExperience']=experiences
        return recommend(**{**inputs, "courses": courses,'history':enriched}, index=index)

    return engine
