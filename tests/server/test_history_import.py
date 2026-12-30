"""Synthetic school-format files only. Private student transcripts never belong in this suite."""
from io import BytesIO
from pathlib import Path
import zipfile
from unittest.mock import patch

from openpyxl import Workbook
from server.history_import import preview, parse_tables
from tests.server.support import ServerCase, ROOT


def spreadsheet(rows=None):
    book = Workbook(); sheet = book.active
    sheet.title = '2026-1'
    for row in rows or [
        ['학년도', '학기', '이수구분', '교과명', '교과코드', '학점', '성적', '이름', '학번'],
        [2026, 1, '전선', '합성 정책 연구', 'SYN-IMPORT-01', 3, 'A+', '개인정보시험', '9999999'],
        [2025, 2, '교필', '합성 미이수 수업', 'SYN-IMPORT-02', 2, 'F'],
        [2025, 1, '선필교', '합성 선택필수교양', 'SYN-IMPORT-03', 3, 'P'],
    ]: sheet.append(row)
    output = BytesIO(); book.save(output); return output.getvalue()


class HistoryImportTests(ServerCase):
    def setUp(self):
        self.calls = []
        from tests.server.fakes import fake_careers
        self.career_call = lambda p: (self.calls.append(p) or fake_careers(p))
        super().setUp(); self.client = self.session()

    def send(self, data=None, filename='school.xlsx', student=None, client=None):
        c = client or self.client
        sid = student or self.ok(self.client.get('/api/history'))['studentId']
        return c.post('/api/history/import-preview', data={'studentId': sid}, files={'file': (filename, spreadsheet() if data is None else data)})

    def test_preview_no_persistence_no_identity_and_explicit_save(self):
        before = self.dump()
        parsed = self.ok(self.send())
        self.assertEqual(before, self.dump())
        self.assertEqual([], self.calls)
        self.assertEqual(3, len(parsed['rows']))
        self.assertNotIn('개인정보시험', str(parsed)); self.assertNotIn('9999999', str(parsed))
        forms = [r['form'] for r in parsed['rows']]
        self.assertEqual(['2026-1','2025-2','2025-1'], [f['term'] for f in forms])
        self.assertEqual(['completed','failed','completed'], [f['status'] for f in forms])
        self.assertEqual('', forms[2]['category'])  # Never invent a graduation category.
        values = [{**f, 'credits': float(f['credits']), 'category': f['category'] or None, 'trackSlot': None} for f in forms]
        saved = self.ok(self.client.patch('/api/history', json={'expectedVersion': 0, 'goal': '정치', 'interests': [], 'courses': values, 'activities': []}))
        self.assertEqual(3, len(saved['courses']))
        self.assertTrue(all(c['recognitionStatus'] == 'needs_review' for c in saved['courses']))
        self.assertEqual(saved, self.ok(self.client.get('/api/history')))
        career = self.ok(self.client.post('/api/careers', json={'studentId': saved['studentId'], 'expectedHistoryVersion': 1}))
        self.assertEqual(3, career['inputCounts']['courses'])
        self.assertTrue(any('합성 정책 연구' in f['text'] for f in self.calls[0]['facts']))
        self.assertEqual(1, len(self.calls))
        roadmap = self.ok(self.client.post('/api/roadmaps', json={'items': []}),201)
        self.assertEqual([], roadmap['items'])
        recommendation = self.ok(self.client.get('/api/recommendations'))
        self.assertEqual(1, recommendation['basis']['historyVersion'])

    def test_pdf_and_xls_real_parsers(self):
        folder = ROOT / 'fixtures/history-import'
        for suffix in ('pdf','xls'):
            result = self.ok(self.send((folder / ('synthetic-transcript.' + suffix)).read_bytes(), 'school.' + suffix))
            self.assertEqual(2,len(result['rows']))
            self.assertEqual(['completed','failed'],[r['form']['status'] for r in result['rows']])

    def test_session_scope_and_bad_files(self):
        self.fails(self.send(client=self.guest()),401,'SESSION_REQUIRED')
        self.fails(self.send(student='other-student'),409,'STUDENT_CHANGED')
        for name,data,status,code in [('bad.xlsx',b'corrupt',422,'HISTORY_FILE_UNREADABLE'),
                                      ('bad.pdf',b'not pdf',422,'HISTORY_FILE_UNREADABLE'),
                                      ('bad.exe',b'bytes',415,'HISTORY_FILE_TYPE'),
                                      ('empty.xlsx',b'',413,'HISTORY_FILE_SIZE')]:
            self.fails(self.send(data,name),status,code)

    def test_unknown_fields_are_editable_not_guessed(self):
        result = self.ok(self.send(spreadsheet([['과목명','과목코드','학점'],['합성 과목','SYN-X',3]])))
        form = result['rows'][0]['form']
        self.assertEqual('',form['status']); self.assertEqual('',form['category'])
        self.assertTrue(result['warnings'])

    def test_file_formula_and_compression_limits(self):
        result = preview(spreadsheet([['과목명','과목코드','학점','상태'],['합성','SYN-X','=1+2','이수']]),'x.xlsx')
        self.assertEqual('', result['rows'][0]['form']['credits'])
        output=BytesIO()
        with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as z:z.writestr('large.xml',b'0'*(21*1024*1024))
        self.fails(self.send(output.getvalue()),422,'HISTORY_FILE_UNREADABLE')

    def test_two_tables_have_separate_semester_context_and_unknown_grade(self):
        header=['구분','교과명','교과코드','학점','성적']
        parsed=parse_tables([([header,['전필','합성 하나','SYN-A',3,'P']],'2026-1'),
                             ([header,['일선','합성 둘','SYN-B',3,'?']],'2025-2')])
        self.assertEqual(['2026-1','2025-2'],[r['form']['term'] for r in parsed['rows']])
        self.assertEqual('', parsed['rows'][1]['form']['status'])

    def test_invalid_explicit_term_and_grade_conflict_are_not_silently_corrected(self):
        parsed=preview(spreadsheet([['학기','과목명','과목코드','학점','상태','성적'],
                                   ['2026-10','합성','SYN-X',3,'이수','F']]),'x.xlsx')
        self.assertEqual('2026-10',parsed['rows'][0]['form']['term'])
        self.assertEqual('',parsed['rows'][0]['form']['status'])

    def test_missing_code_is_shown_for_correction_instead_of_silently_dropped(self):
        parsed=preview(spreadsheet([['과목명','과목코드','학점','성적'],['합성 과목',None,3,'P']]),'x.xlsx')
        self.assertEqual(1,len(parsed['rows']))
        self.assertEqual('',parsed['rows'][0]['form']['courseCode'])
