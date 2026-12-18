"""Validate SH-NOW-01/02 documentation against immutable local Git objects.

No network, credentials, application startup or paid API calls. This checks evidence
mapping, not whether the product now passes. Historical failures must stay failures.
Run from any directory: python <path>/verify_evidence.py [--output validation.json]
"""
import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = Path(subprocess.check_output(['git', '-C', str(HERE), 'rev-parse', '--show-toplevel'], encoding='utf-8').strip())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path)
    options = parser.parse_args()
    index = json.loads((HERE / 'evidence-index.json').read_text(encoding='utf-8'))
    checks = []
    cache = {}

    def check(name, condition):
        checks.append({'check': name, 'passed': bool(condition)})
        if not condition:
            raise ValueError(name)

    def content(ref, path):
        key = (ref, path)
        if key not in cache:
            if not re.fullmatch(r'[0-9a-f]{40}', ref):
                raise ValueError('Evidence commit must be full SHA')
            cache[key] = subprocess.check_output(['git', 'show', f'{ref}:{path}'], cwd=ROOT)
        return cache[key]

    try:
        expected_c = {f'SH01-C{i:02}' for i in range(1, 7)} | {f'SH01-K{i:02}' for i in range(1, 9)}
        expected_i = {f'INT{i:02}' for i in range(1, 13)}
        check('14 unique ADR contract rows', len(index['contracts']) == 14 and {r['id'] for r in index['contracts']} == expected_c)
        check('12 unique original INT rows', len(index['integrations']) == 12 and {r['id'] for r in index['integrations']} == expected_i)
        adr = (ROOT / 'docs/decisions/ADR-002-sh01-integration-agreement.md').read_text(encoding='utf-8')
        review = (ROOT / 'docs/week-01/REVIEW.md').read_text(encoding='utf-8')
        check('Contract IDs originate in actual ADR', all(c in adr for c in expected_c))
        check('INT IDs originate in original REVIEW', all(c in review for c in expected_i))
        inventory = {(r['commit'], r['path']): r for r in index['sources']}
        check('Source inventory has no duplicates', len(inventory) == len(index['sources']))
        for (ref, path), row in inventory.items():
            check('Immutable source hash: ' + path, hashlib.sha256(content(ref, path)).hexdigest() == row['sha256'])

        refs = [e for row in index['contracts'] + index['integrations'] for e in row['evidence']]
        for n, item in enumerate(refs):
            key = (item['commit'], item['path'])
            check(f'Reference {n} recorded in source inventory', key in inventory)
            url = f'https://github.com/sunhan2002-cyber/hsu-track-fit/blob/{item["commit"]}/{item["path"]}'
            text = content(*key).decode('utf-8-sig')
            if item['kind'] == 'code':
                line = item['line']
                check(f'Code line and symbol {n}', 0 < line <= len(text.splitlines()) and item['needle'] in text.splitlines()[line - 1])
                url += '#L' + str(line)
            if item['kind'] == 'observation':
                rows = json.loads(text)['observations']
                rows = [r for r in rows if r['id'] == item['id']]
                check('Actual observation preserved: ' + item['id'], len(rows) == 1 and rows[0]['passed'] is item['expectedPassed'])
            check(f'Immutable URL matches reference {n}', item['url'] == url)

        contract_doc = (HERE / 'sunhan-contract-evidence.md').read_text(encoding='utf-8')
        int_doc = (HERE / 'sunhan-int-handoff.md').read_text(encoding='utf-8')
        check('14 document sections match structured rows', set(re.findall(r'^### (SH01-[CK]\d{2})$', contract_doc, re.M)) == expected_c)
        check('12 handoff sections match structured rows', set(re.findall(r'^## (INT\d{2}) —', int_doc, re.M)) == expected_i)
        for row in index['contracts']:
            check(row['id'] + ' both owners have explicit questions', bool(row['jaegyeomQuestion'] and row['gihoonQuestion'] and row['limit'] and row['relevance']))
            check(row['id'] + ' document includes all evidence', all(e['url'] in contract_doc for e in row['evidence']))
        for row in index['integrations']:
            check(row['id'] + ' input, expected, actual, owner, gate, command supplied', all(row[k] for k in ('input', 'expected', 'actual', 'owners', 'remaining', 'commands')))
            check(row['id'] + ' document includes all evidence', all(e['url'] in int_doc for e in row['evidence']))
        check('INT statuses conservative and counted', Counter(r['status'] for r in index['integrations']) == {'로컬완료': 5, '부분': 6, '미실행': 1})
        check('Original SH tasks not promoted', index['originalTasks'] == {'SH01': '부분완료', 'SH09': '부분완료', 'SH10': '미완료'})
        check('No fresh product execution or paid call claimed', index['newProductExecution'] is False and index['newPaidCalls'] == 0)

        product = index['productCommit']
        J, W = index['recordCommits']['jgGh'], index['recordCommits']['wooyoung']
        ej = 'docs/week-01/jg-gh-recheck-20261218/evidence/'
        ew = 'docs/week-01/wooyoung-recheck-20261218/evidence/'
        ui = json.loads(content(J, ej + 'browser-results.json'))
        check('Latest UI 21 observations, 2 failures', len(ui['observations']) == 21 and ui['failures'] == 2)
        failures = {r['id'] for r in ui['observations'] if not r['passed']}
        check('Both focus losses retained', failures == {'INTEGRATION-SAME-SESSION-FOCUS-DRAFT', 'INTEGRATION-SAME-SESSION-FOCUS-SELECTION'})
        check('Browser is fake/local, not real AI or HTTPS', ui['realOpenAiCalled'] is False and ui['httpsTested'] is False and ui['physicalMobileTested'] is False)
        old_server = content(W, ew + 'server.txt').decode('utf-8-sig')
        new_server = content(J, ej + 'server.txt').decode('utf-8-sig')
        check('Historical intermittent failure and recent pass coexist', 'FAILED (failures=1)' in old_server and 'test_restart_never_reruns_generation' in old_server and 'Ran 55 tests' in new_server and new_server.rstrip().endswith('OK'))
        probe = json.loads(content(W, ew + 'contract-probes.json'))
        check('Actual adapter four failures not replaced by fake pass', probe['failedContractChecks'] == 4 and probe['realOpenAiCalled'] is False)
        env = json.loads(content(J, ej + 'environment.json'))
        for directory, rows in env['sameProductTrees'].items():
            actual_tree = subprocess.check_output(['git', 'rev-parse', product + ':' + directory], cwd=ROOT, text=True).strip()
            check('Recorded identical product tree ' + directory, set(rows.values()) == {actual_tree})

        docs = [HERE / 'sunhan-contract-evidence.md', HERE / 'sunhan-int-handoff.md', HERE / 'README.md']
        for path in docs:
            text = path.read_text(encoding='utf-8')
            check('No key pattern in ' + path.name, not re.search(r'sk-proj-[A-Za-z0-9_-]{20,}', text))
            for target in re.findall(r'\]\(([^)]+)\)', text):
                if target.startswith(('http://', 'https://', '#')):
                    continue
                resolved = (path.parent / target.split('#')[0]).resolve()
                # These two are generated after this validation finishes.
                generated = {HERE / 'validation.json', HERE / 'validation.txt'}
                check('Local link ' + target, resolved.is_file() or resolved in generated)
        result = {'passed': True, 'checks': len(checks), 'productExecutionPerformed': False,
                  'scope': 'documentation evidence verification only', 'results': checks}
    except Exception as error:
        result = {'passed': False, 'checks': len(checks), 'productExecutionPerformed': False,
                  'error': str(error), 'results': checks}
    result['executedAtKST'] = datetime.now(timezone(timedelta(hours=9))).isoformat()
    result['sourceInventorySha256'] = hashlib.sha256((HERE / 'evidence-index.json').read_bytes()).hexdigest()
    result['documentSha256'] = {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                               for p in HERE.glob('*.md')}
    if options.output:
        options.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: v for k, v in result.items() if k != 'results'}, ensure_ascii=False, indent=2))
    return 0 if result['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
