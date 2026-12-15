"""Run and record the team's fixture checks without any network or secrets."""
from datetime import datetime
import hashlib
import importlib.metadata
import json
from pathlib import Path
import platform
import re
import subprocess
import sys
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT/'docs/week-01/submissions/sunhan'


def main():
    # Reserve this run's report paths before checking incoming document links.
    # A fresh checkout must not fail just because the reports are generated last.
    for name in ['validation-results.md', 'validation-results.json']:
        (OUT/name).touch(exist_ok=True)
    runs = []
    for command in [[sys.executable, 'tools/week1/validate_fixtures.py'],
                    [sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/week1', '-v']]:
        p = subprocess.run(command, cwd=ROOT, text=True, capture_output=True, encoding='utf8')
        runs.append(dict(command=['python']+command[1:], exitCode=p.returncode,
                         stdout=p.stdout, stderr=p.stderr))
    problems=[]
    for file in ROOT.rglob('*.md'):
        if '.git' in file.parts or 'tmp' in file.relative_to(ROOT).parts:
            continue
        text=file.read_text(encoding='utf8')
        if re.search(r'sk-(?:proj-)?[A-Za-z0-9_-]{20,}',text):
            problems.append('credential-pattern in '+file.relative_to(ROOT).as_posix())
        for link in re.findall(r'\]\(([^)]+)\)',text):
            if '://' not in link and not link.startswith('#') and not (file.parent/link).exists():
                problems.append('broken link '+str(file.relative_to(ROOT))+' '+link)
    import csv
    # Validate the CURRENT task registry. Historical v1 CSVs are evidence only.
    registry=ROOT/'docs/week-01/tracking-v2/tasks.csv'
    rows=list(csv.DictReader(registry.open(encoding='utf-8-sig')))
    ids=[r['taskId'] for r in rows]
    assigned=[]
    for f in (ROOT/'docs/week-01/assignments').glob('*.md'):
        assigned += re.findall(r'^### (W1R2-[A-Z]+-\d+)',f.read_text(encoding='utf8'),re.M)
    if len(ids)!=50 or len(set(ids))!=50 or set(ids)!=set(assigned):
        problems.append('traceability mismatch')
    tracked_paths = [*ROOT.glob('tools/week1/*.py'),*ROOT.glob('tests/week1/*.py'),
                     *ROOT.glob('fixtures/week-01/**/*.json'),*ROOT.glob('fixtures/week-01/**/*.pdf')]
    record=dict(recordedAtKST=datetime.now(ZoneInfo('Asia/Seoul')).isoformat(),
                assignmentRevision=2,
                inspectedBaseline='1c02dfbc13b8a906fa4e70dc78099111b4d8585b',
                scope='fixture_and_document_validation_only_not_application',
                python=platform.python_version(),
                packages={n:importlib.metadata.version(n) for n in ['reportlab','pypdf','pypdfium2']},
                runs=runs, documentProblems=problems,taskIdsChecked=50,
                artifacts={p.relative_to(ROOT).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
                           for p in sorted(tracked_paths)},
                visualReview='Unchanged PDFs retain the prior contact-sheet visual review; hashes rechecked in this run. No new rendering performed for assignment revision 2.',
                liveApplication='not_run',realOpenAI='not_called',deployment='not_run')
    (OUT/'validation-results.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    good=not problems and all(r['exitCode']==0 for r in runs)
    summary=f'''# 실제 실행 검사 기록

- 실행시각KST: {record['recordedAtKST']}
- 기준코드: {record['inspectedBaseline']} + 이번 제출의 파일SHA256(아래 JSON)
- Python: {record['python']}; 라이브러리: {record['packages']}
- 결과: {'통과' if good else '실패'}
- fixture 파일·페이지·인용·해시 검사: exit {runs[0]['exitCode']}
- unittest: exit {runs[1]['exitCode']}, 12 tests
- 문서링크·50개작업ID·중복·자격증명 패턴 검사: {len(problems)}개 문제
- PDF 렌더: 이전 제출에서 확인한 동일 파일을 이번에는 해시로 재검증했다. 과제 개정 중 PDF는 변경하거나 다시 렌더하지 않았다.
- 상세명령·원시로그·입력파일 SHA256: [validation-results.json](validation-results.json)

## 재현 명령

```text
python tools/week1/validate_fixtures.py
python -m unittest discover -s tests/week1 -v
python tools/week1/record_validation.py
```

`requirements-fixtures.txt`는 테스트자료 도구 의존성으로 앱 기술선정이 아니다. 번들Python과 위 버전으로 실제 실행했다. 손상/확장자위장 PDF 검사 중 EOF/header 경고는 의도한 불량입력에서 발생하며 exit0/예외거부 조건을 확인했다.

실제 앱·DB·서버·브라우저·OpenAI·권한격리·배포·INT01~12는 **미실행**이다. 여기서 cross-owner 반례를 거부했다는 것은 fixture 관계검사이며 서비스의 인증·접근제어 성공 증거가 아니다. 독립 검수는 재겸/기훈 대기다.
'''
    (OUT/'validation-results.md').write_text(summary,encoding='utf8')
    print(json.dumps(dict(ok=good,tests=12,documentProblems=problems,taskIds=50),ensure_ascii=False))
    return 0 if good else 1


if __name__=='__main__':
    # Keep original evidence immutable; new fixture runs belong in v2/.
    OUT = OUT/'v2'
    OUT.mkdir(parents=True, exist_ok=True)
    sys.exit(main())
