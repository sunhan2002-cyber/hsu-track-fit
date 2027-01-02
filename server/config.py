"""실행 설정. 정책 숫자는 config/development-policy.json 한 곳에서만 읽는다."""
from dataclasses import dataclass, field
from datetime import date, timedelta, timezone
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POLICY = json.loads((ROOT / "config/development-policy.json").read_text(encoding="utf-8"))

# 한국은 서머타임이 없다. 고정 오프셋이면 시간대 자료가 없는 Windows에서도 같다.
KST = timezone(timedelta(hours=9), "Asia/Seoul")

# 정책 파일에는 기간이 없어 과제 문서(README·THREE_WEEK_PLAN)의 1주차 날짜를 쓴다.
WEEK1 = (date(2026, 12, 15), date(2026, 12, 21))

# 새 계획을 시작할 수 있는 첫 학기(2주차 과제). 그 앞 학기는 이력에 적는다. 화면의 terms.ts와 같은 값이다.
FIRST_PLAN_TERM = "2027-1"
# 성적이 확정된 가장 최근 정규학기. 학교 자료에 이 학기 성적이 있는지 확인해 학생에게 알린다.
CURRENT_TERM = "2026-2"


def _env_list(name):
    return [v.strip() for v in os.environ.get(name, "").split(",") if v.strip()]


def _commit_sha():
    configured = os.environ.get("TRACKFIT_COMMIT_SHA", "")
    if configured and configured != "unknown":
        return configured
    return os.environ.get("RENDER_GIT_COMMIT") or "unknown"


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("TRACKFIT_DATA_DIR") or ROOT / ".data"))
    cors_origins: list = field(default_factory=lambda: _env_list("TRACKFIT_CORS_ORIGINS"))
    cookie_secure: bool = field(default_factory=lambda: os.environ.get("TRACKFIT_COOKIE_SECURE", "").lower() == "true")
    frontend_dist: Path | None = field(
        default_factory=lambda: Path(v) if (v := os.environ.get("TRACKFIT_FRONTEND_DIST")) else None)
    commit_sha: str = field(default_factory=_commit_sha)
    # 운영 화면을 볼 계정의 아이디. 아직 가입하지 않은 아이디를 적으면 누구나 그 아이디로 가입해 볼 수 있으므로 가입한 뒤에 적는다.
    operators: frozenset = field(default_factory=lambda: frozenset(name.lower() for name in _env_list("TRACKFIT_OPERATORS")))
    # 켜면 학교의 공개 비교과 공고를 하루에 한 번 새로 읽는다. 배포 이미지에서만 켜고 개발·검사는 저장소에 담긴 목록을 쓴다.
    program_refresh: bool = field(default_factory=lambda: os.environ.get("TRACKFIT_PROGRAM_REFRESH", "").lower() == "true")
    policy: dict = field(default_factory=lambda: POLICY)

    @property
    def db_path(self):
        return self.data_dir / "trackfit.sqlite3"

    @property
    def files_dir(self):
        return self.data_dir / "files"

    @property
    def upload_tmp_dir(self):
        return self.data_dir / "upload-tmp"

    def pdf_path(self, document_id):
        # document_id는 서버가 발급한 UUID다. 업로드 파일 이름은 경로에 쓰지 않는다.
        return self.files_dir / f"{document_id}.pdf"
