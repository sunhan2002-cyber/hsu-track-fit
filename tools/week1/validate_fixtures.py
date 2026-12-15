"""Verify synthetic fixtures, NOT the application's implementation or live API."""
from pathlib import Path
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / 'fixtures/week-01'


def load(path):
    return json.loads(path.read_text(encoding='utf8'))


def validate_data(data):
    errors = []
    tables = {}
    keys = dict(students='studentId', courses='courseId', roadmaps='roadmapId',
                documents='documentId', quests='questId')
    for table, key in keys.items():
        rows = data.get(table, [])
        ids = [row[key] for row in rows]
        if len(set(ids)) != len(ids):
            errors.append(f'duplicate_id:{table}')
        tables[table] = {row[key]: row for row in rows}
    for student in tables['students'].values():
        if student.get('isSynthetic') is not True:
            errors.append('student_not_synthetic')
    for roadmap in tables['roadmaps'].values():
        if roadmap['studentId'] not in tables['students']:
            errors.append('roadmap_student_missing')
        for item in roadmap['items']:
            if item['courseId'] not in tables['courses']:
                errors.append('roadmap_course_missing')
            if item['status'] != 'planned':
                errors.append('reference_plan_status_changed')
    for doc in tables['documents'].values():
        if doc['studentId'] not in tables['students'] or doc['courseId'] not in tables['courses']:
            errors.append('document_parent_missing')
        if [p['pageNumber'] for p in doc['pages']] != list(range(1, len(doc['pages']) + 1)):
            errors.append('document_page_numbering')
    for quest in tables['quests'].values():
        doc = tables['documents'].get(quest['documentId'])
        if not doc:
            errors.append('quest_document_missing')
            continue
        if (quest['studentId'], quest['courseId']) != (doc['studentId'], doc['courseId']):
            errors.append('quest_document_owner_or_course_mismatch')
        options = [o['optionId'] for o in quest['options']]
        if len(options) != 3 or len(set(options)) != 3 or quest['correctOptionId'] not in options:
            errors.append('invalid_option')
        if not quest['prompt'].strip() or not quest['explanation'].strip():
            errors.append('empty_question')
        if quest['status'] != 'draft' or quest.get('provenance') != 'human_reference_fixture_not_ai_output':
            errors.append('reference_question_mislabeled')
        for source in quest['sources']:
            page = next((p for p in doc['pages'] if p['pageNumber'] == source['pageNumber']), None)
            if not page or not source['quote'].strip() or source['quote'] not in page['text']:
                errors.append('invalid_source')
    return errors


def validate_files(folder=FIXTURES):
    from pypdf import PdfReader
    errors = validate_data(load(folder/'seed.json'))
    manifest = load(folder/'source_manifest.json')
    for entry in manifest['materials']:
        file = folder/entry['path']
        if file.stat().st_size != entry['sizeBytes']:
            errors.append(f'wrong_size:{entry["path"]}')
        if hashlib.sha256(file.read_bytes()).hexdigest() != entry['sha256']:
            errors.append(f'wrong_hash:{entry["path"]}')
    for slug in ['structures', 'testing']:
        reader = PdfReader(folder/f'pdf/{slug}.pdf')
        expected = load(folder/f'expected/{slug}-pages.json')
        if len(reader.pages) != 3:
            errors.append('wrong_page_count')
        for page, row in zip(reader.pages, expected):
            if row['quote'] not in (page.extract_text() or ''):
                errors.append(f'pdf_quote_missing:{slug}:{row["pageNumber"]}')
    for name in ['scan-only', 'blank-page']:
        if any((p.extract_text() or '').strip() for p in PdfReader(folder/f'pdf/invalid/{name}.pdf').pages):
            errors.append(f'unexpected_text_layer:{name}')
    if not PdfReader(folder/'pdf/invalid/encrypted.pdf').is_encrypted:
        errors.append('not_encrypted')
    if len(PdfReader(folder/'pdf/invalid/31-pages.pdf').pages) != 31:
        errors.append('not_31_pages')
    for name in ['empty', 'damaged', 'not-a-pdf']:
        try:
            PdfReader(folder/f'pdf/invalid/{name}.pdf')
        except Exception:
            pass
        else:
            errors.append(f'unexpectedly_readable:{name}')
    data = load(folder/'seed.json')
    byquest = {q['questId']: q for q in data['quests']}
    for case in load(folder/'expected/attempt-cases.json'):
        if (case['selectedOptionId'] == byquest[case['questId']]['correctOptionId']) != case['expectedIsCorrect']:
            errors.append(f'wrong_reference_answer:{case["caseId"]}')
    return errors


if __name__ == '__main__':
    errors = validate_files()
    print(json.dumps({'scope': 'fixtures_only_not_live_app', 'ok': not errors, 'errors': errors}))
    sys.exit(bool(errors))
