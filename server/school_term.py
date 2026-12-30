"""학교 '성적조회(현학기)' 화면에서 최근 학기 성적을 읽는다.

학교는 성적을 최종 확정한 뒤에야 그 학기를 누적 화면에 싣는다(2026-1은 열람 6월 29일, 확정 7월 23일).
그 전에는 현학기 화면에만 있다. 주소가 바뀌어도 읽도록 로그인한 뒤 학교 메뉴에서 먼저 찾는다.
화면을 열기만 하며, 이의신청 같은 입력은 보내지 않는다.
"""
from html.parser import HTMLParser
import re
import time
import unicodedata
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup

from .history_import import CATEGORIES, clean, compact

ORIGIN = "https://info.hansung.ac.kr"
MENU = "/jsp_21/index.jsp"
# 2026-12-30에 로그인한 학교 메뉴에서 확인한 주소. 메뉴를 읽지 못할 때 쓴다.
NOW_PAGE = ("성적조회(현학기) 및 이의신청", "/jsp_21/student/grade/h_sungjeok_s01_h.jsp")
LIMIT_SECONDS = 30

NOW = re.compile("현학기|금학기|당학기|이번학기")
JSP = re.compile(r"""(?:https?://[\w.-]+)?[\w./-]+\.jsp(?:\?[^'"\s)<>]*)?""")
SEASONS = {"하계": "S", "여름": "S", "동계": "W", "겨울": "W"}
# 안내문의 날짜를 학기로 읽지 않도록 '학기'라는 말이 함께 있을 때만 인정한다.
TERMS = re.compile(
    r"(20\d{2})\s*(?:학\s*년\s*도|년\s*도|년|[-/.])?\s*(?:제\s*)?([12]|하계|동계|여름|겨울)\s*(?:계절\s*)?학\s*기"
    r"|(?:학\s*년\s*도|년\s*도|연\s*도)\s*:?\s*(20\d{2})\s*학\s*기\s*:?\s*(?:제\s*)?([12](?!\d)|하계|동계|여름|겨울)")
CODE = re.compile(r"(?:[A-Z]\d{6}|[A-Z]{3}\d{4}|[A-Z]\d{2}[A-Z]\d{3})(?!\d)")
MARK = re.compile(r"[ABCD][+0-]|(?:[ABCD]|F0?|NP|N|PASS|P|FAIL|S|U)(?![A-Z0-9가-힣])")
LABELS = {
    "category": ("이수구분", "구분", "이수영역", "이수"),
    "courseCode": ("과목코드", "교과코드", "교과목코드", "학수번호", "과목번호", "교과번호", "코드"),
    "title": ("과목명", "교과목명", "교과명", "교과목", "과목", "강좌명", "강의명"),
    "credits": ("학점", "이수학점", "취득학점", "신청학점", "학점수"),
    "grade": ("성적", "등급", "평가등급", "성적등급", "최종성적", "최종등급", "확정성적"),
    "trackSlot": ("트랙", "트랙구분"),
}
HEADER = ["이수구분", "과목코드", "교과명", "학점", "성적", "트랙"]
# 성적 대신 이유를 적은 학교 안내 문장.
REASON = re.compile("조회할 수 없|조회가 불가|조회 ?기간|기간이 아|수업평가|가수요|실시하지|참여하지|응답하지")
ALERT = re.compile(r"""alert\(\s*(["'])(.{2,200}?)\1""", re.S)
CALLS = re.compile(r"""(?:url|action|href|location|open|load|post|get)\s*[:=(]\s*["']([^"'?]{0,200}\.jsp)""", re.I)
# 화면 구조를 알릴 때 남겨도 되는 낱말. 이 낱말로만 된 칸이 아니면 버려서 이름·학번·성적이 섞이지 않는다.
WORDS = re.compile("(?:순번|번호|학년도|년도|학년|학기|이수|구분|영역|과목|교과|강좌|코드|명|분반|학점|학수|성적|등급|점수|평점|평균|취득|신청|합계"
                   "|총점|총계|백분위|석차|담당|교수|강의실|강의|시간|트랙|비고|상태|이의|사유|조회|확인|평가|출석|중간|기말|과제|재수강|선택|처리"
                   "|결과|일자|기간|내용|여부|수업|최종|확정|정정|실시|미|및|No)+")


class Page(HTMLParser):
    """화면의 글자와 표를 문서 순서대로 모은다. 닫는 태그가 빠진 옛 화면도 읽고, 스크립트와 고르지 않은 선택지는 뺀다."""

    def __init__(self, text):
        super().__init__()
        self.words, self.tables, self.frames, self.forms, self.scripts = [], [], [], [], []
        self.open, self.options, self.muted = [], None, False
        self.feed(text)
        self.close()

    def put(self, text):
        text = clean(text)
        if not text:
            return
        self.words.append(text)
        for table in self.open:
            if table["cell"] is not None:
                table["cell"]["text"].append(text)

    def handle_starttag(self, tag, attrs):
        given = {name: value or "" for name, value in attrs}
        table = self.open[-1] if self.open else None
        if tag in ("script", "style"):
            self.muted = True
        elif tag == "table":
            table = {"at": len(self.words), "end": None, "rows": [], "row": None, "cell": None}
            self.tables.append(table)
            self.open.append(table)
        elif tag == "tr" and table:
            table["row"], table["cell"] = [], None
            table["rows"].append(table["row"])
        elif tag in ("td", "th") and table:
            if table["row"] is None:
                table["row"] = []
                table["rows"].append(table["row"])
            table["cell"] = {"text": [], "wide": span(given.get("colspan")), "tall": span(given.get("rowspan"))}
            table["row"].append(table["cell"])
        elif tag == "select":
            self.options = []
            self.field(given)
        elif tag == "option" and self.options is not None:
            self.options.append(["selected" in given, ""])
        elif tag == "input":
            self.field(given)
            if given.get("type", "text").lower() == "text":
                self.put(given.get("value", ""))
        elif tag in ("iframe", "frame") and given.get("src"):
            self.frames.append(given["src"])
        elif tag == "form":
            self.forms.append([file_name(given.get("action", "")), []])

    def field(self, given):
        if self.forms and re.fullmatch(r"\w{1,30}", given.get("name", "")):
            self.forms[-1][1].append(given["name"])

    def handle_endtag(self, tag):
        table = self.open[-1] if self.open else None
        if tag in ("script", "style"):
            self.muted = False
        elif tag == "select" and self.options is not None:
            options, self.options = self.options, None
            self.put(next((text for selected, text in options if selected), options[0][1] if options else ""))
        elif tag in ("td", "th") and table:
            table["cell"] = None
        elif tag == "tr" and table:
            table["row"] = table["cell"] = None
        elif tag == "table" and table:
            table["end"] = len(self.words)
            self.open.pop()

    def handle_data(self, data):
        if self.muted:
            self.scripts.append(data)
        elif self.options is None:
            self.put(data)
        elif self.options:
            self.options[-1][1] += data


def span(value):
    return min(int(value), 50) if (value or "").strip().isdigit() and int(value) else 1


def file_name(address):
    """주소에서 파일 이름만 남긴다. 뒤에 붙는 값에는 학번이 들어갈 수 있다."""
    return urlsplit(address).path.rsplit("/", 1)[-1][:60]


def grid(table):
    """합친 칸(colspan·rowspan)을 펼쳐 열 번호를 맞춘다."""
    lines, held = [], {}
    for cells in table["rows"]:
        line, cells = [], list(cells)
        while cells or len(line) in held:
            at = len(line)
            if at in held:
                text, left = held.pop(at)
                line.append(text)
                if left > 1:
                    held[at] = (text, left - 1)
                continue
            cell = cells.pop(0)
            text = " ".join(cell["text"])
            for extra in range(cell["wide"]):
                line.append(text)
                if cell["tall"] > 1:
                    held[at + extra] = (text, cell["tall"] - 1)
        lines.append(line)
    return lines


def terms_in(text):
    """글에 적힌 학기를 나온 순서대로 돌려준다."""
    found = [(m[1] or m[3], m[2] or m[4]) for m in TERMS.finditer(text)]
    return [f"{year}-{SEASONS.get(half, half)}" for year, half in found]


def label(cell):
    """'과목코드(분반)', '이수 구분'처럼 적힌 열 이름에서 이름만 남긴다."""
    return re.sub(r"\(.*?\)|[\s:*]", "", cell)


def code_of(cell, named):
    """교과목코드만 꺼낸다. 열 이름이 코드가 아니면 학교 코드 모양일 때만 믿는다."""
    text = compact(cell).upper()
    found = CODE.match(text)
    if found:
        return found[0]
    return text if named and re.fullmatch(r"[A-Z0-9-]{4,12}", text) and re.search(r"[\d-]", text) else ""


def credits_of(cell):
    """'3', '3.0', '3(3)', '3/3'처럼 시수를 함께 적은 칸에서도 학점만 꺼낸다."""
    found = re.fullmatch(r"(\d(?:\.\d+)?)(?:/\d(?:\.\d+)?)?(?:학점)?", label(cell))
    return found[1] if found else ""


def mark_of(cell):
    """등급만 꺼낸다. 'A+ (95)'도 A+다. 등급이 아닌 글자는 아직 성적이 나오지 않은 것으로 둔다."""
    found = MARK.match(compact(unicodedata.normalize("NFKC", cell)).upper())
    return {"F0": "F"}.get(found[0], found[0]) if found else ""


def course_rows(lines):
    """과목 표를 HEADER 순서의 행으로 바꾼다. 과목 표가 아니면 빈 목록이다.

    열 이름으로 먼저 찾는다. 이름이 다르면 값의 모양으로 찾되, 학점은 이수구분 옆 칸, 과목명은 코드 옆 칸만 본다.
    """
    width = max(map(len, lines), default=0)
    if width < 4:
        return []
    lines = [line + [""] * (width - len(line)) for line in lines]
    named, start = {}, 0
    for i, line in enumerate(lines[:6]):
        hit = {key: at for key, names in LABELS.items() if (at := [j for j, cell in enumerate(line) if label(cell) in names])}
        if len(hit) >= 3:
            named, start = hit, i + 1
    body = lines[start:]

    def pick(key, read, others=()):
        """값이 가장 많이 맞는 열. 같으면 앞에 적은 후보를 쓴다."""
        hits = {j: sum(bool(read(line[j])) for line in body) for j in named.get(key, others)}
        best = max(hits, key=hits.get, default=None)
        return best if best is not None and hits[best] else None

    code = pick("courseCode", lambda cell: code_of(cell, "courseCode" in named), range(width))
    if code is None:
        return []
    body = [line for line in body if code_of(line[code], "courseCode" in named)]
    kind = pick("category", lambda cell: CATEGORIES.get(label(cell)), range(width))
    credit = pick("credits", credits_of, [] if kind is None else [j for j in (kind + 1, kind - 1) if 0 <= j < width])
    if credit is None:
        return []
    beside = [j for j in (code + 1, code - 1) if 0 <= j < width and j not in (kind, credit)]
    title = named["title"][0] if "title" in named else max(
        beside, key=lambda j: sum(len(re.sub(r"[^A-Z가-힣]", "", line[j].upper())) for line in body), default=None)
    if title is None:
        return []
    if "grade" in named:
        grade = pick("grade", mark_of)
    else:
        # 분반(A, B, N)을 성적으로 읽지 않도록 A+·B0처럼 두 글자 등급이 있는 열만 본다.
        grade = max((j for j in range(width) if j not in (code, kind, credit, title)
                     and any(re.fullmatch(r"[ABCD][+0]", compact(line[j]).upper()) for line in body)), default=None)
    slot = named.get("trackSlot", [None])[0]
    rows = {}
    for line in body:
        if any(compact(cell) in ("포기", "수강포기", "취소", "철회") for cell in line) or not credits_of(line[credit]) or not line[title]:
            continue
        row = [label(line[kind]) if kind is not None else "", code_of(line[code], True), line[title], credits_of(line[credit]),
               mark_of(line[grade]) if grade is not None else "", line[slot] if slot is not None else ""]
        if row[1] not in rows or not rows[row[1]][4]:
            rows[row[1]] = row
    return list(rows.values())


def read(page, wanted):
    """[(학기, 과목 행들)]. 표마다 바로 앞에 적힌 학기를 쓰고, 화면에 학기가 없으면 빈 글자다."""
    found, term, begin, first = [], "", 0, []
    for table in page.tables:
        lines = grid(table)
        rows = course_rows(lines)
        if not rows:
            continue
        terms = terms_in(" ".join([*page.words[begin:table["at"]], *(cell for line in lines[:2] for cell in line)]))
        term, first = terms[-1] if terms else term, first or terms
        found.append((term, rows))
        begin = table["end"] or len(page.words)
    if found and not any(term for term, _ in found):
        first = terms_in(" ".join(page.words))
        found = [(first[-1] if first else "", rows) for _, rows in found]
    # 과목 표가 하나뿐이면 안내문에 다른 학기가 함께 적혀 있어도 찾는 학기의 표로 본다.
    return [(wanted, found[0][1])] if len(found) == 1 and wanted in first else found


def menus(text):
    """로그인한 학교 첫 화면에서 (메뉴 이름, 주소)를 찾는다. 이번 학기 성적으로 보이는 메뉴가 먼저 온다."""
    found, names = {}, []
    for link in BeautifulSoup(text, "html.parser").select("a"):
        name = clean(link.get_text(" ", strip=True))[:40]
        short = compact(name)
        if "성적" not in short:
            continue
        names.append(name)
        if "누적" in short or "계절" in short or not (NOW.search(short) or "성적조회" in short):
            continue
        raw = " ".join(str(link.get(key) or "") for key in ("href", "onclick", "data-url", "data-href"))[:500]
        address = JSP.search(raw)
        target = urlsplit(urljoin(ORIGIN + MENU, address[0])) if address else None
        if target and target.hostname == urlsplit(ORIGIN).hostname:
            found.setdefault(target.path + (f"?{target.query}" if target.query else ""), name)
        else:
            names[-1] += "(주소 모름: " + re.sub(r"\d{5,}", "…", clean(raw))[:60] + ")"
    pages = sorted(((name, path) for path, name in found.items()), key=lambda page: not NOW.search(compact(page[0])))
    return pages, list(dict.fromkeys(names))


def shape(cell):
    """값 대신 글자 종류만 남긴다. 'V024201'은 'A999999', 'A+'와 'B0'는 모두 '등급', 한글은 길이와 관계없이 '가'다."""
    text = compact(unicodedata.normalize("NFKC", cell)).upper()
    mark = re.match(r"[ABCD][+0-](?![A-Z0-9])", text)
    rest = re.sub(r"[^\W\d_A-Z]+", "가", text[mark.end() if mark else 0:])
    return (("등급" if mark else "") + re.sub(r"\d", "9", re.sub("[A-Z]", "A", rest)))[:12]


def outline(page, path):
    """고칠 때 쓸 화면 구조. 표 머리글 낱말과 파일·입력 이름, 칸의 글자 종류만 남기고 값은 적지 않는다."""
    parts = []
    terms = list(dict.fromkeys(terms_in(" ".join(page.words))))
    if terms:
        parts.append("적힌 학기 " + ", ".join(terms[:4]))
    shapes = []
    for lines in map(grid, page.tables):
        width = max(map(len, lines), default=0)
        names = [label(cell) if WORDS.fullmatch(label(cell)) else "?" for cell in (lines[0] if lines else [])[:16]]
        row = next((line for line in lines[1:] if any(code_of(cell, False) for cell in line)), None)
        if width >= 3 and (row or any(name != "?" for name in names)):
            row = row or (lines[1] if len(lines) > 1 else [])
            shapes.append("|".join(names) + f"({len(lines)}행)" + (" 예 " + "|".join(map(shape, row[:16])) if row else ""))
    parts.append(f"표 {len(page.tables)}개" + "".join(f" [{text}]" for text in shapes[:5]))
    links = [name for name in dict.fromkeys(map(file_name, CALLS.findall(" ".join(page.scripts)))) if name != file_name(path)]
    if links:
        parts.append("연결 " + ", ".join(links[:8]))
    if page.forms:
        parts.append("입력 " + "; ".join(f"{action or '이 화면'}({','.join(dict.fromkeys(names[:10]))})" for action, names in page.forms[:3]))
    return " · ".join(parts)


def school_message(page):
    """성적 대신 학교가 적은 안내를 돌려준다. 화면이 열리자마자 뜨는 알림을 먼저 보고, 없으면 이유가 적힌 문장을 찾는다."""
    short = len(" ".join(page.words)) <= 300
    alerts = (ALERT.search(script) for script in page.scripts if short or "function" not in script)
    text = next((found[2].replace("\\n", " ") for found in alerts if found), "") or next(
        (word for word in page.words if 12 <= len(word) <= 200 and REASON.search(word) and re.search(r"[다요오][\s.!)]*$", word)), "")
    return re.sub(r"\d{5,}", "…", clean(text))[:160]


def find(get, term, courses, validate):
    """최근 학기 과목과 확인 기록을 돌려준다. 어떤 화면이 실패해도 누적 자료는 그대로 쓸 수 있어야 하므로 예외를 내지 않는다."""
    result = {"courses": [], "assumed": False, "notice": "", "checked": []}
    checked, begun, seen = result["checked"], time.monotonic(), set()
    known = {(c["term"], c["courseCode"].upper()) for c in courses if c["term"] != term}
    past, codes = {t for t, _ in known}, {code for _, code in known}
    try:
        pages, names = menus(get(MENU))
        checked.append("학교 메뉴 · 성적 메뉴 " + (", ".join(names[:8]) if names else "없음"))
    except Exception:
        pages = []
        checked.append("학교 메뉴 · 열리지 않음")
    pages = pages[:3] or [NOW_PAGE]
    while pages and time.monotonic() - begun < LIMIT_SECONDS:
        name, path = pages.pop(0)
        if path in seen:
            continue
        seen.add(path)
        line = f"{name} · {urlsplit(path).path}"
        try:
            page = Page(get(path))
        except Exception:
            checked.append(line + " · 열리지 않음")
            continue
        if "Request Rejected" in " ".join(page.words[:20]):
            checked.append(line + " · 학교 보안 장비가 막음")
            continue
        groups = read(page, term)
        rows = [row for found, mine in groups if found == term for row in mine]
        assumed = not rows and bool(NOW.search(compact(name)))
        if assumed:
            # 학기가 적혀 있지 않거나, 이미 받은 지난 학기 이름인데 그 학기에 없던 과목이면 이번 학기로 본다. 학생에게 알리고 확인을 받는다.
            rows = [row for found, mine in groups if not found or found in past and not any((found, r[1]) in known for r in mine)
                    for row in mine]
        repeated = sum(row[1] in codes for row in rows)
        if repeated >= 2 and 2 * repeated >= len(rows):
            # 이미 지난 학기로 받은 과목이면 이번 학기 화면이 아니다.
            checked.append(line + " · 지난 학기 과목 · " + outline(page, path))
            continue
        if rows:
            try:
                result.update(courses=validate([([HEADER, *rows], term)]), assumed=assumed)
                return result
            except Exception:
                checked.append(line + " · 과목 해석 실패 · " + outline(page, path))
                continue
        result["notice"] = result["notice"] or school_message(page)
        checked.append(line + " · " + outline(page, path))
        frames = [urlsplit(urljoin(ORIGIN + path, frame)) for frame in page.frames]
        pages[:0] = [(name, f"{f.path}?{f.query}" if f.query else f.path) for f in frames
                     if f.hostname == urlsplit(ORIGIN).hostname and f.path.endswith(".jsp")][:2]
    return result
