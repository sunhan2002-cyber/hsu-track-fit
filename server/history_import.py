"""Transient academic-file preview. No raw files, identity fields or model calls are persisted."""
from io import BytesIO
from pathlib import Path
import re
import zipfile
import json
import subprocess
import sys

from .errors import ApiError
from .schemas import trackless

MAX_BYTES = 10 * 1024 * 1024
WAIT_SECONDS = 30  # 앞 학생의 파일을 기다리는 시간. 분석 제한 25초와 더해 화면의 60초 안에 답한다.
MAX_ROWS = 1000
ALIASES = {
    'title': ('과목명', '교과목명', '교과명'),
    'courseCode': ('과목코드', '교과코드', '교과목코드', '학수번호'),
    'credits': ('학점', '이수학점'),
    'term': ('학기', '이수학기', '수강학기'),
    'year': ('년도', '연도', '학년도', '이수년도', '수강년도'),
    'category': ('구분', '이수구분', '이수영역'),
    'grade': ('성적', '등급', '평가등급'),
    'status': ('상태', '이수상태'),
    'trackSlot': ('트랙', '트랙구분'),
}
CATEGORIES = {'전기': 'major_basic', '전공기초': 'major_basic', '전필': 'major_required',
              '전공필수': 'major_required', '전선': 'major_elective', '전공선택': 'major_elective',
              '교필': 'liberal_required', '교양필수': 'liberal_required', '필수교양': 'liberal_required',
              '선필교': 'liberal_distribution', '선택필수교양': 'liberal_distribution',
              '일교': 'liberal_elective', '일반교양': 'liberal_elective', '교선': 'liberal_elective',
              '교양선택': 'liberal_elective', '일선': 'free_elective', '일반선택': 'free_elective'}
STATUSES = {'이수': 'completed', '완료': 'completed', '수강중': 'registered', '신청': 'registered',
            '수강': 'registered', '미이수': 'failed', '취소': 'cancelled'}


def text(value):
    """엑셀 칸의 값을 글자로. 3.0은 3으로 적는다."""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value if value is not None else '')


def clean(value):
    return re.sub(r'\s+', ' ', text(value)).strip()


def compact(value):
    return re.sub(r'\s+', '', clean(value))


def fail(message):
    raise ApiError(422, 'HISTORY_FILE_UNREADABLE', message)


def heading_term(text):
    m = re.search(r'(20\d{2}|19\d{2})\s*(?:학년도|년도|년|-|/|\.|\s+)\s*([12]|하계|동계|여름|겨울|S|W)(?!\d)\s*(?:학기)?', text, re.I)
    if not m:
        return ''
    season = {'하계': 'S', '여름': 'S', '동계': 'W', '겨울': 'W'}
    return m[1] + '-' + season.get(m[2], m[2].upper())


def columns(row):
    result = {}
    for key, aliases in ALIASES.items():
        matches = [i for i, c in enumerate(row) if compact(c) in aliases]
        if len(matches) > 1:
            return {}  # Ambiguous headers must not be silently interpreted.
        if matches:
            result[key] = matches[0]
    return result if all(k in result for k in ('title', 'courseCode', 'credits')) else {}


def parse_tables(tables):
    output = []
    grades = []
    warnings = set()
    for table, context in tables:
        mapping = {}
        current = context
        for cells in table:
            cells = [clean(c) for c in cells]
            header = columns(cells)
            if header:
                mapping = header
                continue
            if not mapping:
                if len(' '.join(cells)) < 100:
                    current = heading_term(' '.join(cells)) or current
                continue
            def read(key):
                at = mapping.get(key)
                return cells[at] if at is not None and at < len(cells) else ''
            code, title = compact(read('courseCode')), read('title')
            if (not code and not title) or any(x in code for x in ('합계', '평균', '소계', '총계')):
                continue
            if not code and any(x in title for x in ('합계', '평균', '소계', '총계', '신청학점')):
                continue
            if len(output) >= MAX_ROWS:
                fail('한 번에 1,000과목까지 가져올 수 있습니다. 학기별로 나누어 주세요.')
            raw_term = read('term')
            term = heading_term(raw_term)
            if not term and raw_term:
                year = read('year') or (current[:4] if current and raw_term in ('1', '2') else '')
                term = heading_term(year + '년 ' + raw_term + '학기') if year else ''
                term = term or raw_term  # Explicit invalid terms stay invalid; never silently use sheet context.
            elif not term:
                term = current if not read('year') else ''
            status = STATUSES.get(compact(read('status')), '')
            grade = compact(read('grade')).upper()
            grade = 'F' if grade == 'F0' else grade  # 학교 화면에 따라 F를 F0으로도 적는다.
            grade_status = 'failed' if grade in ('F', 'NP', 'N', 'U', 'FAIL') else (
                'completed' if re.fullmatch(r'[ABCD](?:[+0-])?|P|PASS|S', grade) else '')
            if status and grade_status and status != grade_status:
                status = ''
                warnings.add('성적과 이수 상태가 서로 다른 행은 상태를 직접 확인하세요.')
            elif not status:
                status = grade_status
                # Blank grades do not mean completed or registered automatically.
            category = CATEGORIES.get(compact(read('category')), '')
            track = re.fullmatch(r'(?:제)?([12])(?:트랙)?', compact(read('trackSlot')))
            slot = track[1] if track and not trackless(category) else ''
            form = {'term': term, 'courseCode': code, 'title': title, 'credits': read('credits'),
                    'category': category, 'trackSlot': slot, 'status': status}
            if grade:
                grades.append({**form, 'grade':grade})
            output.append({'line': len(output) + 1, 'form': form, 'shifted': False})
            if not status:
                warnings.add('성적·이수 상태가 없는 행은 상태를 직접 확인해야 선택할 수 있습니다.')
            if not term:
                warnings.add('학기를 찾지 못한 행은 미리보기에서 학기를 입력하세요.')
            if read('category') and not category:
                warnings.add('MD전선·복전선 등 앱의 이수구분과 일대일 대응하지 않는 값은 미확인으로 두었습니다. 졸업 인정 구분을 추측하지 않습니다.')
    if not output:
        fail('과목명·교과코드(학수번호)·학점 열을 찾지 못했습니다. 학교 누적 성적 PDF는 A4·가로 방향으로 다시 인쇄해 교과코드 열이 보이게 하세요. 표가 있는 엑셀도 지원합니다. 스캔·사진 PDF는 지원하지 않습니다.')
    warnings.add('파일은 학교 인증 연동이 아닙니다. 학점·재수강·이수구분을 확인하세요. 업로드만으로 졸업 인정이 확정되지 않습니다.')
    return {'rows': output, 'gradeRecords':grades, 'ignoredColumns': [], 'encoding': 'UTF-8', 'warnings': sorted(warnings)}


def excel_tables(data, suffix):
    if suffix == '.xlsx':
        from openpyxl import load_workbook
        with zipfile.ZipFile(BytesIO(data)) as z:
            if sum(i.file_size for i in z.infolist()) > 20 * 1024 * 1024 or len(z.infolist()) > 500:
                fail('압축을 푼 엑셀 크기가 너무 큽니다.')
        book = load_workbook(BytesIO(data), read_only=True, data_only=False, keep_links=False)
        try:
            result, count = [], 0
            for sheet in book:
                if sheet.sheet_state != 'visible':
                    continue
                if sheet.max_column > 100 or sheet.max_row > 10000:
                    fail('엑셀 표 범위가 너무 큽니다. 이수내역 표만 남겨 주세요.')
                rows = []
                for row in sheet.iter_rows():
                    count += len(row)
                    if count > 100000:
                        fail('엑셀 셀 수가 너무 많습니다.')
                    rows.append(['' if c.data_type == 'f' else c.value for c in row])
                result.append((rows, heading_term(sheet.title)))
            return result
        finally:
            book.close()
    import xlrd
    book = xlrd.open_workbook(file_contents=data, on_demand=True)
    try:
        result, count = [], 0
        for sheet in book.sheets():
            count += sheet.nrows * sheet.ncols
            if count > 100000 or sheet.ncols > 100:
                fail('엑셀 표 범위가 너무 큽니다.')
            result.append(([sheet.row_values(i) for i in range(sheet.nrows)], heading_term(sheet.name)))
        return result
    finally:
        book.release_resources()


def pdf_tables(data):
    import pdfplumber
    from pypdf import PdfReader
    reader = PdfReader(BytesIO(data))
    if reader.is_encrypted:
        fail('암호가 걸린 PDF는 읽을 수 없습니다. 암호 없이 인쇄한 PDF를 올려 주세요.')
    if len(reader.pages) > 20:
        fail('PDF는 20페이지까지 읽습니다. 이수내역 페이지만 올려 주세요.')
    if any(len(p.get_contents().get_data()) > 10 * 1024 * 1024 for p in reader.pages if p.get_contents()):
        fail('PDF 페이지의 내부 데이터가 너무 큽니다.')
    result = []
    with pdfplumber.open(BytesIO(data)) as pdf:
        previous = ''
        for page in pdf.pages:
            if len(page.chars) > 50000:
                fail('PDF 페이지 내용이 너무 많습니다.')
            text = page.extract_text() or ''
            tables = page.find_tables()
            for table in tables:
                # Headings are associated by location, including side-by-side semester tables.
                x0, top, x1, _ = table.bbox
                above = page.crop((max(0, x0-5), 0, min(page.width, x1+5), top)).extract_text() if top else ''
                terms = [heading_term(line) for line in (above or '').splitlines()]
                context = next((t for t in reversed(terms) if t), previous)
                result.append((table.extract(), context))
            # Borderless PDFs: require the same explicit header and recognizable row structure.
            if not any(columns(t.extract()[0]) for t in tables if t.extract()):
                rows, current = [], previous
                for line in text.splitlines():
                    term = heading_term(line)
                    if term:
                        if rows: result.append((rows, current)); rows = []
                        current = term
                    rows.append(re.split(r'\s{2,}|\t', line.strip()))
                result.append((rows, current))
            found = [heading_term(line) for line in text.splitlines()]
            previous = next((t for t in reversed(found) if t), previous)
    return result


def preview(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise ApiError(413, 'HISTORY_FILE_SIZE', '파일은 비어 있지 않은 10MB 이하 파일이어야 합니다.')
    suffix = Path(filename or '').suffix.lower()
    if suffix not in ('.xlsx', '.xls', '.pdf'):
        raise ApiError(415, 'HISTORY_FILE_TYPE', '엑셀(.xlsx·.xls) 또는 텍스트 PDF를 올려 주세요.')
    try:
        if suffix == '.pdf' and not data.startswith(b'%PDF-'):
            fail('확장자와 PDF 내용이 다릅니다.')
        result = parse_tables(pdf_tables(data) if suffix == '.pdf' else excel_tables(data, suffix))
        return result
    except ApiError:
        raise
    except Exception:
        # Never return/log parser exceptions that may contain a private row, filename or identity.
        fail('파일을 읽지 못했습니다. 손상·암호·사진 여부를 확인하고 학교 내역을 다시 저장해 주세요.')


def sheets(data, filename):
    """엑셀의 보이는 표를 줄마다 글자로. 무엇을 적은 표인지는 부른 쪽이 읽는다."""
    return {'sheets': [[[text(cell) for cell in row] for row in rows] for rows, _ in excel_tables(data, Path(filename).suffix.lower())]}


def isolated_preview(data, filename):
    """Bound CPU/time/memory of untrusted parsers. Send bytes over pipes, never disk or logs."""
    suffix = Path(filename or '').suffix.lower()
    if suffix not in ('.xlsx', '.xls', '.pdf') or not data or len(data) > MAX_BYTES:
        return preview(data, filename)
    return isolated(data, suffix, 'preview')


def isolated(data, suffix, job):
    """job은 history_import_worker.JOBS의 이름이다."""
    try:
        process = subprocess.run([sys.executable, '-m', 'server.history_import_worker', suffix, job], input=data,
                                 stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=25)
        if process.returncode or len(process.stdout) > MAX_BYTES:
            fail('파일 분석을 완료하지 못했습니다. 이수내역 페이지만 나누어 올려 주세요.')
        result = json.loads(process.stdout)
        if 'error' in result:
            raise ApiError(result['status'], result['error'], result['message'])
        return result
    except subprocess.TimeoutExpired:
        fail('파일 분석 시간(25초)을 넘었습니다. 이수내역 페이지만 나누어 올려 주세요.')

