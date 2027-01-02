"""화면을 언제 얼마나 쓰는지 센다(OT의 사용빈도와 사용시점). 가입한 계정만 하루에 화면마다 한 번 세고, 무엇을 보거나 적었는지는 남기지 않는다."""
import asyncio
from collections import deque
from datetime import timedelta
import logging
from threading import Lock

from starlette.concurrency import run_in_threadpool

from . import db
from .config import KST

log = logging.getLogger("trackfit.usage")
# 화면의 첫 주소(frontend/src/app/paths.ts)와 메뉴에 적힌 이름.
PAGES = {
    "home": "물어보기", "recommendations": "추천", "interests": "진로 검사", "roadmap": "로드맵", "explore": "로드맵 찾기", "tracks": "트랙 조합",
    "consultation": "상담 자료", "today": "이번 주 할 일", "progress": "로드맵 현황", "documents": "학습 자료", "quests": "문항 검수·풀이",
    "results": "결과·기록", "mypage": "마이페이지", "history": "내 이력", "review": "학기 돌아보기", "portfolio": "포트폴리오",
}
KEPT_DAYS = 30  # 누가 어느 화면을 썼는지는 이만큼만 둔다.


class Usage:
    """요청이 알린 화면을 모아 두었다가 1분마다 한꺼번에 적는다. 학생의 요청은 저장을 기다리지 않고, 저장하지 못해도 실패하지 않는다."""

    def __init__(self, db_path, clock):
        self.db_path, self.clock, self.day, self.seen, self.waiting, self.saving = db_path, clock, None, set(), deque(), Lock()

    def note(self, scope, page):
        if page not in PAGES:
            return
        day = self.clock().astimezone(KST).date().isoformat()
        if day != self.day:
            self.day, self.seen = day, set()
        if (scope.owner_id, page) not in self.seen:
            self.seen.add((scope.owner_id, page))
            self.waiting.append((day, scope.owner_id, page))

    def save(self):
        with self.saving:
            self._save(list(self.waiting))

    def _save(self, rows):
        if not rows:
            return
        with db.opened(self.db_path) as conn, db.transaction(conn):
            for day, owner, page in rows:
                for name in ("", page):
                    first = conn.execute("INSERT INTO usage_recent SELECT ?, owner_id, ? FROM accounts WHERE owner_id = ? ON CONFLICT DO NOTHING",
                                         (day, name, owner)).rowcount
                    if first:
                        conn.execute("INSERT INTO usage_days VALUES (?, ?, 1) ON CONFLICT (day, page) DO UPDATE SET people = people + 1", (day, name))
            oldest = (self.clock().astimezone(KST).date() - timedelta(days=KEPT_DAYS - 1)).isoformat()
            conn.execute("DELETE FROM usage_recent WHERE day < ?", (oldest,))
        for _ in rows:
            self.waiting.popleft()

    async def run(self):
        while True:
            await asyncio.sleep(60)
            try:
                await run_in_threadpool(self.save)
            except Exception as error:  # 다음 차례에 다시 적는다.
                log.warning("usage was not saved: %s", type(error).__name__)
