"""Data integrity and adversarial fixture tests; these do not test application security."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT/f'tools/week1/{name}.py')
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


validator = module('validate_fixtures')
boundary = module('make_boundary_fixtures')


class FixtureTests(unittest.TestCase):
    def setUp(self):
        self.seed = validator.load(ROOT/'fixtures/week-01/seed.json')

    def test_reference_package_matches_actual_pdf(self):
        self.assertEqual(validator.validate_files(), [])

    def test_goal_unknown_and_duplicate_course_title_are_preserved(self):
        self.assertIsNone(self.seed['students'][0]['goal'])
        a, b = self.seed['courses'][0], self.seed['courses'][3]
        self.assertEqual(a['title'], b['title'])
        self.assertNotEqual(a['courseId'], b['courseId'])
        self.assertNotEqual(a['credits'], b['credits'])

    def test_plan_totals_are_not_completion_credits(self):
        courses = {c['courseId']: c for c in self.seed['courses']}
        totals = [sum(courses[i['courseId']]['credits'] for i in r['items']) for r in self.seed['roadmaps']]
        completed = sum(courses[i['courseId']]['credits'] for r in self.seed['roadmaps']
                        for i in r['items'] if i['status'] == 'completed')
        self.assertEqual(totals, [6, 3])
        self.assertEqual(completed, 0)

    def test_duplicate_ids_rejected(self):
        self.seed['students'].append(copy.deepcopy(self.seed['students'][0]))
        self.assertIn('duplicate_id:students', validator.validate_data(self.seed))

    def test_cross_owner_reference_rejected(self):
        self.seed['quests'][0]['studentId'] = 'SYN-STU-02'
        self.assertIn('quest_document_owner_or_course_mismatch', validator.validate_data(self.seed))

    def test_cross_document_reference_rejected(self):
        self.seed['quests'][0]['documentId'] = 'SYN-DOC-02'
        errors = validator.validate_data(self.seed)
        self.assertIn('quest_document_owner_or_course_mismatch', errors)
        self.assertIn('invalid_source', errors)

    def test_nonexistent_page_rejected(self):
        self.seed['quests'][0]['sources'][0]['pageNumber'] = 99
        self.assertIn('invalid_source', validator.validate_data(self.seed))

    def test_wrong_quote_rejected(self):
        self.seed['quests'][0]['sources'][0]['quote'] = 'This sentence is not in the source.'
        self.assertIn('invalid_source', validator.validate_data(self.seed))

    def test_answer_must_be_one_existing_option(self):
        self.seed['quests'][0]['correctOptionId'] = 'missing'
        self.assertIn('invalid_option', validator.validate_data(self.seed))

    def test_duplicate_options_rejected(self):
        self.seed['quests'][0]['options'][1]['optionId'] = 'o1'
        self.assertIn('invalid_option', validator.validate_data(self.seed))

    def test_reference_data_cannot_be_mislabeled_as_ai_approved(self):
        self.seed['quests'][0]['status'] = 'approved'
        self.assertIn('reference_question_mislabeled', validator.validate_data(self.seed))

    def test_boundary_files_have_exact_sizes_and_stay_readable(self):
        from pypdf import PdfReader
        source = ROOT/'fixtures/week-01/pdf/structures.pdf'
        limit = source.stat().st_size + 1024
        with tempfile.TemporaryDirectory() as temp:
            files = boundary.make(source, Path(temp), limit)
            self.assertEqual([size for _, size in files], [limit-1, limit, limit+1])
            for path, _ in files:
                self.assertEqual(len(PdfReader(path).pages), 3)


if __name__ == '__main__':
    unittest.main()
