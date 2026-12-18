"""SH07: real server migrations/upsert, not an in-memory adapter double.

Run: python -m unittest discover -s tests/planning -p test_server_integration.py -v
The verified marker below is a synthetic test input, never a school fact.
"""
from copy import deepcopy
import json
from pathlib import Path
import tempfile
import unittest

from domain.planning import PlanningError, apply_seed
from server import db, roadmaps, seed


class PlanningDatabaseContractTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'planning.sqlite3'
        db.migrate(self.path)
        self.bundle = seed.load_bundle()

    def load(self, bundle=None):
        with db.opened(self.path) as conn, db.transaction(conn):
            return apply_seed(bundle or self.bundle, seed.make_upsert(conn))

    def snapshot(self):
        with db.opened(self.path) as conn:
            return {table: [tuple(r) for r in conn.execute(f'SELECT * FROM {table} ORDER BY 1')]
                    for table in ('students', 'courses', 'roadmaps', 'roadmap_items', 'rules', 'calendar')}

    def test_empty_database_roundtrip_preserves_ids_and_null_goal(self):
        counts = self.load()
        self.assertEqual(dict(students=2, courses=4, roadmaps=2, rules=4, calendar=2), counts)
        with db.opened(self.path) as conn:
            actual = roadmaps.dataset(conn)
            for table in ('students', 'courses', 'rules', 'calendar'):
                self.assertEqual(self.bundle[table], actual[table])
            self.assertIsNone(actual['students'][0]['goal'])
            actual_items = [r['course_id'] for r in conn.execute('SELECT * FROM roadmap_items ORDER BY item_id')]
            self.assertEqual(sorted(i['courseId'] for p in self.bundle['roadmaps'] for i in p['items']), sorted(actual_items))

    def test_second_seed_does_not_duplicate_rows_or_change_domain_records(self):
        self.load()
        before = self.snapshot()
        self.load()
        after = self.snapshot()
        # Timestamp intentionally changes; all semantic columns must be identical.
        before['roadmaps'] = [r[:-1] for r in before['roadmaps']]
        after['roadmaps'] = [r[:-1] for r in after['roadmaps']]
        self.assertEqual(before, after)

    def test_all_source_markers_survive_actual_database_roundtrip(self):
        bundle = deepcopy(self.bundle)
        for rule, marker in zip(bundle['rules'], ('verified', 'synthetic', 'needs_review')):
            rule['sourceStatus'] = marker
        self.load(bundle)
        with db.opened(self.path) as conn:
            actual = roadmaps.dataset(conn)
            self.assertEqual(bundle['rules'], actual['rules'])
        # Fixture provenance and rule verification are separate fields.
        self.assertTrue(all(s['isSynthetic'] for s in actual['students']))

    def test_failed_callback_rolls_back_every_earlier_write(self):
        with db.opened(self.path) as conn:
            real_upsert = seed.make_upsert(conn)

            def fail_on_rules(table, key, row):
                if table == 'rules':
                    raise RuntimeError('injected failure after students/courses/roadmaps')
                real_upsert(table, key, row)

            with self.assertRaises(RuntimeError), db.transaction(conn):
                apply_seed(self.bundle, fail_on_rules)
        self.assertTrue(all(not rows for rows in self.snapshot().values()))

    def test_invalid_reference_does_not_modify_previously_seeded_database(self):
        self.load()
        before = self.snapshot()
        invalid = deepcopy(self.bundle)
        invalid['roadmaps'][0]['items'][0]['courseId'] = 'NO-SUCH-COURSE'
        with self.assertRaises(PlanningError):
            self.load(invalid)
        self.assertEqual(before, self.snapshot())


if __name__ == '__main__':
    unittest.main()
