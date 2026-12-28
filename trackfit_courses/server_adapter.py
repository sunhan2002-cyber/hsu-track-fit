"""Read-only bridge for the existing course_engine injection contract."""
from .engine import ObjectiveIndex, recommend


def create_course_engine(db_path, index_path=None):
    from server import catalog, db
    index = ObjectiveIndex(index_path)

    def engine(**inputs):
        courses = []
        with db.opened(db_path) as conn:
            for original in inputs["courses"]:
                course = dict(original)
                offerings = course.get("offerings", [])
                latest = max((o["term"] for o in offerings), default=None)
                rows = catalog.sections(conn, latest, course["courseId"]) if latest else []
                course["objectives"] = "\n".join(sorted({r["objective"] for r in rows if r.get("objective")}))
                courses.append(course)
        return recommend(**{**inputs, "courses": courses}, index=index)

    return engine
