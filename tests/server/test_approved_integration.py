"""Team-lead integration regressions: real adapter/ledger, error contract, legacy DB."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from server import db, engine_tasks, ledger, quests, seed, sessions
from server.config import POLICY, Settings
from server.errors import ApiError
from tests.server import fakes
from trackfit_pdf import EngineError, validate_question
from trackfit_pdf.openai_adapter import create_model_call


class ApprovedIntegrationTests(unittest.TestCase):
    def test_host_commit_fallback_preserves_explicit_build_sha(self):
        with patch.dict('os.environ', {'TRACKFIT_COMMIT_SHA': 'unknown', 'RENDER_GIT_COMMIT': 'host-sha'}):
            self.assertEqual('host-sha', Settings().commit_sha)
        with patch.dict('os.environ', {'TRACKFIT_COMMIT_SHA': 'build-sha', 'RENDER_GIT_COMMIT': 'host-sha'}):
            self.assertEqual('build-sha', Settings().commit_sha)

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'test.sqlite3'
        self.now = datetime(2026, 12, 19, tzinfo=timezone.utc)
        self.document = {'documentId': 'd', 'courseId': 'c', 'ownerId': 'o',
                         'pages': [{'pageNumber': 1, 'text': 'a\nb\nc\n근거 문장\n'}]}

    def response(self):
        return {'status': 'completed', 'id': 'resp_integration_test',
                'model': POLICY['openai']['model'],
                'usage': {'input_tokens': 1000, 'output_tokens': 1000},
                'output': [{'type': 'message', 'content': [{'type': 'output_text',
                    'text': fakes.questions(self.document['pages'], 3)}]}]}

    def generate(self, body):
        with patch.dict('os.environ', {'OPENAI_API_KEY': 'audit-placeholder-not-a-key'}), \
             patch('trackfit_pdf.openai_adapter.urlopen',
                   lambda *args, **kwargs: io.BytesIO(json.dumps(body).encode())):
            return engine_tasks.generate(self.document, POLICY['openai'], create_model_call)

    def test_real_adapter_settles_and_allows_next_request(self):
        db.migrate(self.path)
        outcome = self.generate(self.response())
        self.assertNotIn('error', outcome)
        self.assertEqual(3, len(outcome['drafts']))
        self.assertEqual({'inputTokens': 1000, 'outputTokens': 1000}, outcome['reply']['usage'])
        with db.opened(self.path) as conn:
            ledger.reserve(conn, POLICY, 'first', 'o', self.now)
            ledger.settle(conn, POLICY, 'first', outcome['reply'])
            row = conn.execute('SELECT * FROM ai_ledger WHERE job_id = ?', ('first',)).fetchone()
            self.assertEqual(('settled', 1000, 1000, 5_250_000, 'resp_integration_test'),
                             (row['status'], row['input_tokens'], row['output_tokens'],
                              row['charged_nano'], row['request_id']))
            ledger.reserve(conn, POLICY, 'second', 'o', self.now)
            self.assertEqual('reserved', conn.execute(
                "SELECT status FROM ai_ledger WHERE job_id = 'second'").fetchone()[0])

    def test_invalid_metadata_is_never_fabricated_and_unknown_cost_blocks(self):
        for bad in [None, {'input_tokens': -1, 'output_tokens': 1},
                    {'input_tokens': True, 'output_tokens': 1},
                    {'input_tokens': '1', 'output_tokens': 1}, {'input_tokens': 1}]:
            with self.subTest(usage=bad):
                body = self.response()
                body['usage'] = bad
                out = self.generate(body)
                self.assertTrue(out['sent'])
                self.assertIsNone(out['reply'])
                self.assertEqual('MODEL_METADATA_MISSING', out['error'])
        db.migrate(self.path)
        with db.opened(self.path) as conn:
            ledger.reserve(conn, POLICY, 'unknown', 'o', self.now)
            ledger.settle(conn, POLICY, 'unknown', {})
            self.assertEqual('review', conn.execute('SELECT status FROM ai_ledger').fetchone()[0])
            with self.assertRaises(ApiError) as raised:
                ledger.reserve(conn, POLICY, 'next', 'o', self.now)
            self.assertEqual('AI_LEDGER_REVIEW_REQUIRED', raised.exception.code)

    def test_count_and_shape_errors_remain_distinct_and_block_approval(self):
        question = json.loads(fakes.questions(self.document['pages'], 3))['questions'][0]
        question.update({k: self.document[k] for k in ['documentId', 'courseId', 'ownerId']})
        short = deepcopy(question)
        short['options'] = short['options'][:2]
        self.assertEqual(['OPTION_COUNT'], validate_question(short, self.document))
        self.assertEqual(['OPTION_COUNT'], quests.errors_of(short, self.document, 3))
        for options, error in [([{}, {}, {}], 'INVALID_OPTIONS'),
                               ([{'optionId': 'a', 'text': 'same'}] * 3, 'DUPLICATE_OPTIONS')]:
            bad = {**question, 'options': options}
            self.assertIn(error, validate_question(bad, self.document))
        short['options'][0]['text'] = ''
        self.assertIn('INVALID_OPTIONS', validate_question(short, self.document))
        self.assertIn('OPTION_COUNT', validate_question(short, self.document))

    def test_existing_database_sessions_and_data_survive_scope_migration(self):
        legacy = Path(tempfile.mkdtemp(dir=self.path.parent))
        (legacy / '0001_init.sql').write_bytes((db.MIGRATIONS / '0001_init.sql').read_bytes())
        with patch.object(db, 'MIGRATIONS', legacy):
            db.migrate(self.path)
        with db.opened(self.path) as conn, db.transaction(conn):
            seed.apply_seed(seed.load_bundle(), seed.make_upsert(conn))  # 1주차 표에 들어가던 자료만
        token = 'legacy-session-test-token'
        digest = hashlib.sha256(token.encode()).hexdigest()
        with db.opened(self.path) as conn:
            conn.execute('INSERT INTO owner_profiles VALUES (?, ?, ?)',
                         ('legacy-owner', 'SYN-STU-01', db.iso(self.now)))
            conn.execute('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)',
                         (digest, 'legacy-owner', 'SYN-STU-01', db.iso(self.now),
                          db.iso(self.now + timedelta(days=30))))
            before = conn.execute('SELECT count(*) FROM roadmap_items').fetchone()[0]
        db.migrate(self.path)
        with db.opened(self.path) as conn:
            scope = sessions.resolve(conn, token, self.now)
            self.assertEqual(('legacy-owner', 'SYN-STU-01'), (scope.owner_id, scope.student_id))
            self.assertEqual(32, len(scope.scope_id))
            self.assertNotIn(scope.scope_id, (scope.owner_id, digest, token))
            self.assertEqual(before, conn.execute('SELECT count(*) FROM roadmap_items').fetchone()[0])
        db.migrate(self.path)
        with db.opened(self.path) as conn:
            self.assertEqual(scope.scope_id, sessions.resolve(conn, token, self.now).scope_id)


if __name__ == '__main__':
    unittest.main()
