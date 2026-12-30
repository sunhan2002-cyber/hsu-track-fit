"""한성대 e-Class(learn.hansung.ac.kr) 읽기 전용 조회. 강의 영상·과제·퀴즈·온라인 출결만 읽는다.

비밀번호·쿠키·원본 HTML은 조회하는 동안 메모리에만 둔다. 영상을 재생하거나 제출하는 요청은 보내지 않는다.
e-Class는 API 없이 서버가 그린 HTML만 주므로 HTML을 읽는다. 주소와 표의 열 구조는 Apache-2.0으로 공개된
@dotbugi/lms-parser 0.1.1(https://github.com/hs-shell/dotbugi-lms-parser)을 참고해 Python으로 다시 썼다.
라이선스 사본: docs/third-party/dotbugi-lms-parser-LICENSE.txt
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time as clock_time, timedelta
import json
import re
import time
from urllib.parse import parse_qs, urljoin, urlsplit

from bs4 import BeautifulSoup

from . import db
from .config import KST
from .errors import ApiError
from .school_records import client

BASE = 'https://learn.hansung.ac.kr'
MAX_COURSES = 15
MAX_ITEMS = 500
MAX_QUIZ_DETAILS = 30
# e-Class 자체 언어 설정(한국어·영어·일본어·중국어)에 따라 표의 문구가 바뀐다.
NOT_SUBMITTED = ('미제출', 'Not submitted', '提出なし', '没有作业')
BULK_APPROVED = ('일괄출석인정', 'Batch attendance')
WEEK_ATTENDANCE = ('주차 출석', 'Week attendance')
REQUIRED_TIME = ('출석인정 요구시간', 'Required')
ATTENDANCE = ('출석', 'Attendance')
PARTS = {'content': '강의 영상·주차', 'attendance': '온라인 출결', 'assignment': '과제', 'quiz': '퀴즈'}


def text(node):
    return node.get_text(' ', strip=True) if node else ''


def link(node, page):
    """e-Class 안의 https 주소만 돌려준다. 읽은 주소로 다시 요청하고 화면에도 띄우기 때문이다."""
    href = node.get('href') if node else None
    if not href:
        return None
    url = urljoin(BASE + page, href)
    return url if urlsplit(url).scheme == 'https' and urlsplit(url).netloc == urlsplit(BASE).netloc else None


def moment(raw):
    """'2026-12-20 23:59(:00)'·'2026年12月20日 … 23:59'을 한국 시각 ISO로. 읽지 못하면 None."""
    raw = (raw or '').strip()
    found = re.match(r'(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{2}):(\d{2})(?::(\d{2}))?)?', raw) or \
        re.match(r'(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日.*?(\d{2}):(\d{2})', raw)
    if not found:
        return None
    values = [int(v) if v else 0 for v in found.groups()]
    try:
        return datetime(*values, tzinfo=KST).isoformat()
    except ValueError:
        return None


def parse_courses(html):
    """(정규 강좌, 비교과 강좌 수). 비교과(course_label_ec)는 온라인 출석부가 없어 조회하지 않는다."""
    courses, community = [], 0
    for li in BeautifulSoup(html, 'html.parser').select('.my-course-lists > li'):
        a = li.select_one('a.course_link')
        url = link(a, '/')
        course_id = parse_qs(urlsplit(url).query).get('id', [''])[0] if url else ''
        name = a.select_one('.course-title h1, .course-title h2, .course-title h3') if a else None
        title = re.sub(r'\[[^\]]*\]', '', re.sub('new', '', text(name), flags=re.I)).strip()
        if not re.fullmatch(r'\d{1,12}', course_id) or not title:
            continue
        if 'course_label_ec' in (li.get('class') or []):
            community += 1
            continue
        courses.append({'courseId': course_id, 'title': title[:200]})
    return courses, community


def section_period(name, now):
    """'16주차 [12월14일 - 12월20일]'의 기간. 연도가 없어 오늘이 들어가는 해를 고르고, 없으면 None."""
    found = re.search(r'\[\s*(\d{1,2})월\s*(\d{1,2})일\s*-\s*(\d{1,2})월\s*(\d{1,2})일\s*\]', name) or \
        re.search(r'\[\s*(\d{1,2})月\s*(\d{1,2})日\s*-\s*(\d{1,2})月\s*(\d{1,2})日\s*\]', name)
    if not found:
        return None
    m1, d1, m2, d2 = map(int, found.groups())
    today = now.astimezone(KST).date()
    for year in (today.year, today.year - 1):
        try:
            start = today.replace(year=year, month=m1, day=d1)
            end = today.replace(year=year + ((m2, d2) < (m1, d1)), month=m2, day=d2)
        except ValueError:
            continue
        if start <= today <= end:
            return start.isoformat(), end.isoformat()
    return None


def parse_content(html, page, now):
    """강좌 화면의 영상 목록과 오늘이 들어가는 주차."""
    videos, week, seen = [], None, set()  # '이번 주 강의' 칸이 같은 영상을 한 번 더 보여 줄 수 있어 주소로 거른다.
    for section in BeautifulSoup(html, 'html.parser').select('li[id^="section-"]'):
        number = re.match(r'section-(\d+)', section['id'])
        number = int(number[1]) if number else 0
        name = text(section.select_one('.sectionname')) or f'{number}주차'
        label = re.sub(r'\s*\[[^\]]*\]', '', name).strip() or f'{number}주차'
        if period := section_period(name, now):
            week = {'label': label[:100], 'start': period[0], 'end': period[1]}
        for activity in section.select('li.modtype_vod:not(.dimmed) .activityinstance'):
            title = activity.select_one('.instancename')
            if title and (hidden := title.select_one('.accesshide')):
                hidden.extract()
            url = link(activity.select_one('a'), page)
            if not text(title) or not url or url in seen:
                continue
            seen.add(url)
            period = [p.strip() for p in text(activity.select_one('.text-ubstrap')).split('~')]
            videos.append({'week': number, 'label': label[:100], 'title': text(title)[:300], 'url': url,
                           'opensAt': moment(period[0]) if len(period) == 2 else None,
                           'dueAt': moment(period[1]) if len(period) == 2 else None})
    return videos, week


def flat_rows(table):
    """rowspan·colspan을 펼친 행. 주차와 주차 출석 칸이 여러 줄에 걸쳐 있다."""
    pending = {}
    for tr in table.select('tbody > tr'):
        cells, row, col = tr.find_all('td', recursive=False), [], 0
        cells = list(cells)
        while cells or pending.get(col, (0, ''))[0] > 0:
            left, value = pending.get(col, (0, ''))
            if left > 0:
                pending[col] = (left - 1, value)
                row.append(value)
                col += 1
                continue
            cell = cells.pop(0)
            span = lambda key: min(200, int(cell[key])) if str(cell.get(key, '')).isdigit() else 1  # noqa: E731
            for _ in range(max(1, span('colspan'))):
                pending[col] = (span('rowspan') - 1, text(cell))
                row.append(text(cell))
                col += 1
        yield row


def attended(raw):
    """O·X만 판정한다. 지각 등 다른 표시는 None으로 두고 추측하지 않는다."""
    raw = raw.strip().upper()
    return True if raw == 'O' else False if raw.startswith('X') else None


def parse_attendance(html):
    table = BeautifulSoup(html, 'html.parser').select_one('.user_progress_table')
    heads = [text(th) for th in table.select('thead > tr > th')] if table else []
    # '출석인정 요구시간'과 '주차 출석'도 '출석'을 포함하므로 먼저 골라낸다.
    weekly = next((i for i, h in enumerate(heads) if any(k in h for k in WEEK_ATTENDANCE)), None)
    required = next((i for i, h in enumerate(heads) if i != weekly and any(k in h for k in REQUIRED_TIME)), None)
    own = next((i for i, h in enumerate(heads) if i not in (weekly, required) and any(k in h for k in ATTENDANCE)), None)
    if weekly is None or own is None or len(heads) < 5:
        raise ValueError('attendance table')
    rows, week = [], 0
    for cells in flat_rows(table):
        cells += [''] * (len(heads) - len(cells))
        if found := re.match(r'\d+', cells[0]):
            week = int(found[0])
        if not cells[1] or not cells[own]:
            continue
        bulk = any(k in cells[weekly] for k in BULK_APPROVED)
        watched = re.match(r'\d{1,2}:\d{2}(?::\d{2})?', cells[own - 1])
        rows.append({'week': week, 'title': cells[1][:300], 'done': bulk or attended(cells[own]), 'weekly': bulk or attended(cells[weekly]),
                     'requiredTime': cells[required][:20] or None if required is not None else None,
                     'watchedTime': watched[0] if watched else None})
    return rows


def parse_index(html, page, status_column):
    """과제·퀴즈 목록 표. 열은 주차(c0)·제목(c1)·종료 일시(c2)·과제의 제출 상태(c3) 순서다."""
    rows, label = [], ''
    for tr in BeautifulSoup(html, 'html.parser').select('table.generaltable tbody tr'):
        label = text(tr.select_one('.cell.c0')) or label
        a = tr.select_one('.cell.c1 a')
        url = link(a, page)
        if not text(a) or not url:
            continue
        due = text(tr.select_one('.cell.c2'))
        status = text(tr.select_one('.cell.c3')) if status_column else ''
        rows.append({'label': re.sub(r'\s*\[[^\]]*\]', '', label).strip()[:100], 'title': text(a)[:300], 'url': url, 'opensAt': None, 'dueAt': moment(due),
                     'dueText': due[:60] if due and due != '-' and moment(due) is None else None,
                     'done': None if not status else not any(k in status for k in NOT_SUBMITTED)})
    return rows


def with_attendance(videos, rows):
    """출석부에는 주소가 없어, 같은 주차·같은 제목끼리 나온 순서대로 짝짓는다. 짝이 없으면 출석 미확인이다."""
    waiting = {}
    for row in rows or []:
        waiting.setdefault((row['week'], row['title']), []).append(row)
    for video in videos:
        found = waiting.get((video.pop('week'), video['title']))
        row = found.pop(0) if found else {}
        yield {**video, 'done': row.get('done'), 'requiredTime': row.get('requiredTime'), 'watchedTime': row.get('watchedTime')}


def fetch(username, password, now):
    try:
        get = client(BASE, time.monotonic() + 80)
        get('/login.php')
        get('/login/index.php', {'username': username, 'password': password})
        home = get('/')
        page = BeautifulSoup(home, 'html.parser')
        if page.select_one('.my-course-lists') is None:
            if page.select_one('input[name=password]'):
                raise ApiError(401, 'ECLASS_LOGIN_FAILED', 'e-Class 로그인을 확인하지 못했습니다. 학번·비밀번호를 확인하세요.')
            raise ApiError(502, 'ECLASS_FORMAT', 'e-Class 강좌 목록을 찾지 못했습니다. 화면 구성이 바뀌었을 수 있습니다.')
        courses, community = parse_courses(home)
        with ThreadPoolExecutor(max_workers=4) as pool:
            return collect(get, courses[:MAX_COURSES], community, len(courses) - len(courses[:MAX_COURSES]), now, pool)
    except ApiError:
        raise
    except Exception:
        raise ApiError(502, 'ECLASS_UNAVAILABLE', 'e-Class 조회에 실패했습니다. 저장한 목록은 바꾸지 않았습니다.') from None


def collect(get, courses, community, skipped, now, pool):
    """강좌마다 네 화면을 읽는다. 일부가 실패하면 '없음'으로 꾸미지 않고 missing에 남긴다."""
    def read(path, parse):
        try:
            html = get(path)
            return None if re.search(r'<form[^>]*form-login', html) else parse(html, path)
        except Exception:
            return None

    jobs = {}
    for course in courses:
        number = course['courseId']
        jobs[number] = {
            'content': pool.submit(read, f'/course/view.php?id={number}', lambda html, path: parse_content(html, path, now)),
            'attendance': pool.submit(read, f'/report/ubcompletion/user_progress_a.php?id={number}', lambda html, path: parse_attendance(html)),
            'assignment': pool.submit(read, f'/mod/assign/index.php?id={number}', lambda html, path: parse_index(html, path, True)),
            'quiz': pool.submit(read, f'/mod/quiz/index.php?id={number}', lambda html, path: parse_index(html, path, False)),
        }
    out, items, quizzes = [], [], []
    for course in courses:
        got = {part: job.result() for part, job in jobs[course['courseId']].items()}
        videos, week = got['content'] or ([], None)
        # 영상이 없는 강좌는 출석부 표도 없다. 이때는 조회 실패가 아니다.
        missing = [part for part in PARTS if got[part] is None and not (part == 'attendance' and got['content'] is not None and not videos)]
        weeks = {row['week']: row['weekly'] for row in got['attendance'] or []}
        ends = {}
        for video in videos:
            if video['dueAt']:
                ends[video['week']] = max(ends.get(video['week'], ''), video['dueAt'])
        out.append({**course, 'week': week, 'missing': missing,
                    'attendance': [{'week': n, 'attended': mark, 'endsAt': ends.get(n)} for n, mark in sorted(weeks.items())]})
        for kind, rows in (('video', with_attendance(videos, got['attendance'])), ('assignment', got['assignment'] or []), ('quiz', got['quiz'] or [])):
            for row in rows:
                item = {'kind': kind, 'courseId': course['courseId'], 'dueText': None, 'requiredTime': None, 'watchedTime': None, **row}
                items.append(item)
                if kind == 'quiz':
                    quizzes.append(item)
    # 응시 여부는 퀴즈마다 따로 열어야 보인다. 오래전에 끝난 퀴즈는 열지 않고 미확인으로 둔다.
    since = (now.astimezone(KST) - timedelta(days=7)).isoformat()
    recent = [q for q in quizzes if q['dueAt'] is None or q['dueAt'] >= since][:MAX_QUIZ_DETAILS]
    checks = [(q, pool.submit(read, q['url'][len(BASE):], lambda html, path: bool(BeautifulSoup(html, 'html.parser').select('table.quizattemptsummary tbody tr')))) for q in recent]
    for quiz, job in checks:
        quiz['done'] = job.result()
    if courses and all(len(c['missing']) >= 3 for c in out):
        raise ApiError(502, 'ECLASS_FORMAT', 'e-Class 강좌 화면을 읽지 못했습니다. 화면 구성이 바뀌었을 수 있습니다.')
    return {'courses': out, 'items': items[:MAX_ITEMS], 'communityCourses': community, 'skippedCourses': skipped}


def week_of(now):
    today = now.astimezone(KST)
    start = datetime.combine(today.date() - timedelta(days=today.weekday()), clock_time(), KST)
    return start, start + timedelta(days=7)


def state(item, now, week_end):
    """done 끝남 · missed 마감 지남 · unchecked 마감 지났고 결과 미확인 · week 이번 주까지 · later 그 뒤 · undated 기한 없음."""
    if item['done']:
        return 'done'
    if item['dueAt'] is None:
        return 'undated'
    due = datetime.fromisoformat(item['dueAt'])
    if due < now:
        return 'missed' if item['done'] is False else 'unchecked'
    return 'week' if due <= week_end else 'later'


def view(record, now):
    """저장한 목록을 지금 시각으로 다시 나눈다. 그래서 다시 조회하지 않아도 마감이 지나면 목록이 바뀐다."""
    start, end = week_of(now)
    today = now.astimezone(KST).date().isoformat()
    titles = {c['courseId']: c['title'] for c in record['courses']}
    items = [{**i, 'courseTitle': titles.get(i['courseId'], ''), 'state': state(i, now, end)} for i in record['items']]
    items.sort(key=lambda i: (i['dueAt'] or '9999', i['courseTitle'], i['title']))
    courses = [{**c, 'week': c['week'] if c['week'] and c['week']['end'] >= today else None} for c in record['courses']]
    return {**record, 'courses': courses, 'items': items, 'asOf': db.iso(now), 'weekStart': start.isoformat(), 'weekEnd': end.isoformat()}


def get(conn, scope, now):
    row = conn.execute('SELECT record_json, checked_at FROM eclass_snapshots WHERE owner_id=? AND student_id=?',
                       (scope.owner_id, scope.student_id)).fetchone()
    if not row:
        return {'studentId': scope.student_id, 'status': 'not_imported', 'checkedAt': None}
    return {'studentId': scope.student_id, 'status': 'ready', 'checkedAt': row['checked_at'], **view(json.loads(row['record_json']), now)}


def save(conn, scope, record, now):
    conn.execute('INSERT INTO eclass_snapshots VALUES (?,?,?,?) ON CONFLICT(owner_id,student_id) DO UPDATE SET '
                 'record_json=excluded.record_json, checked_at=excluded.checked_at',
                 (scope.owner_id, scope.student_id, json.dumps(record, ensure_ascii=False), db.iso(now)))
    return get(conn, scope, now)


def delete(conn, scope):
    conn.execute('DELETE FROM eclass_snapshots WHERE owner_id=? AND student_id=?', (scope.owner_id, scope.student_id))
