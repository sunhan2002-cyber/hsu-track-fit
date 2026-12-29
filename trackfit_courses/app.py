"""Run the integrated local API: python -m uvicorn trackfit_courses.app:app."""
from server.app import create_app
from server.config import Settings
from .server_adapter import create_course_engine

settings = Settings()
app = create_app(settings, course_engine=create_course_engine(settings.db_path, settings.data_dir / "course-objectives.json"))
