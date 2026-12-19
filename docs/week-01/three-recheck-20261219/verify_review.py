"""Check review evidence and status consistency; this is not a product pass gate."""
import csv
import hashlib
import io
import json
import re
import subprocess
from collections import Counter
from pathlib import Path

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
BASELINE='047a846d55d1decd9b99cd091967d823a7518194'
def read(path):return json.loads(path.read_text(encoding='utf-8-sig'))
def require(condition,message):
    if not condition:raise AssertionError(message)
checks=0
for item in read(HERE/'manifest.json')['files']:
    path=HERE/item['path']
    require(hashlib.sha256(path.read_bytes()).hexdigest()==item['sha256'],str(path))
    checks+=1
rows=list(csv.DictReader((ROOT/'docs/week-01/tracking-v2/tasks.csv').read_text(encoding='utf-8-sig').splitlines()))
prior=list(csv.DictReader(io.StringIO(subprocess.check_output(['git','show',BASELINE+':docs/week-01/tracking-v2/tasks.csv'],cwd=ROOT,encoding='utf-8').lstrip('\ufeff'))))
require(len(rows)==50 and len({r['taskId'] for r in rows})==50,'50 unique original tasks')
for owner in ['SH','GH']:
    selected=lambda rr:[r for r in rr if r['taskId'].startswith('W1R2-'+owner+'-')]
    require(selected(rows)==selected(prior),'Unreviewed owner changed: '+owner)
    checks+=1
for task in read(HERE/'task-statuses.json')['tasks']:
    row=next(r for r in rows if r['taskId']==task['taskId'])
    require(row['판정']==task['status'],task['taskId'])
    owner={'JG':'jaegyeom','WG':'wongwang','WY':'wooyoung'}[task['taskId'].split('-')[1]]
    text=(ROOT/f'docs/week-01/assignments/{owner}.md').read_text(encoding='utf-8')
    block=text.split('### '+task['taskId'],1)[1].split('### ',1)[0]
    require('- 현재상태: **'+task['status']+'**' in block,task['taskId']+' assignment')
    checks+=1
ind=read(ROOT/'docs/week-01/independent-now/tasks.json')
reviewed=[t for t in ind['tasks'] if t['id'][:2] in ['JG','WG','WY']]
require(len(reviewed)==9,'9 independent tasks')
counts=Counter(t['status'].split('(')[0] for t in reviewed)
require(counts=={'완료':7,'부분완료':2},'independent counts')
e=HERE/'evidence'
for filename,sha,expected in [('default-e2e.json','d1eb807548fd52ca2e4408efd8fd3dd782bc72f7',{'pass':20,'fail':3,'aborted':0,'error':0}),('proposal-e2e.json','d841aa65b2ed91d53cb1661422a41ed5c4a8ea5c',{'pass':23,'fail':0,'aborted':0,'error':0})]:
    obj=read(e/filename)
    require(obj['summary']==expected and obj['frontend']['sha']==sha,filename)
    require(obj['frontend']['dirtyFiles']==0 and not obj['prototypeScopeMarker'] and not obj['realOpenAiCalled'],filename+' scope')
    checks+=1
require('Ran 63 tests' in (e/'server-windows.txt').read_text(encoding='utf-8') and 'FAILED (failures=1)' in (e/'server-windows.txt').read_text(encoding='utf-8'),'server failure must stay recorded')
require('AI_LEDGER_REVIEW_REQUIRED' in (e/'adapter-ledger.txt').read_text(encoding='utf-8'),'ledger failure recorded')
require(read(e/'failure-ui.json')['pass'] is True and read(e/'failure-ui.json')['quests']==0,'failure UI')
require(read(e/'contract-probes.json')['failedContractChecks']==0,'old 4 contracts')
checks+=4
for path in list(e.rglob('*.txt'))+list(e.rglob('*.json')):
    text=path.read_text(encoding='utf-8-sig')
    require(not re.search(r'sk-[A-Za-z0-9_-]{18,}',text),'Possible secret '+str(path))
print(json.dumps({'passed':True,'checks':checks,'productIntegration':'NOT PASSED: server1/browser3 failures retained','realOpenAiCalled':False},ensure_ascii=False,indent=2))
