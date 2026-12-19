import importlib.util
import json
from pathlib import Path
from trackfit_pdf import extract_pdf, Limits
from trackfit_pdf.source_probe import find_exact_evidence
root=Path.cwd()
spec=importlib.util.spec_from_file_location('audit_contract_probes',root/'tools/audit/probe_contracts.py')
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
module.OUT=root/'tmp/three-contract'
code=module.main()
doc=extract_pdf((root/'fixtures/week-01/pdf/structures.pdf').read_bytes(),document_id='audit-source-doc',course_id='audit-source-course',owner_id='audit-owner',limits=Limits(10*1024*1024,30,30))
inside=find_exact_evidence(doc,'스택은 나중에 넣은 항목을 먼저 꺼내는 LIFO 구조다.')
outside=find_exact_evidence(doc,'화성에서 감자를 재배한다')
assert len(inside)==1 and inside[0]['pageNumber']==1 and inside[0]['documentId']=='audit-source-doc'
assert outside==[]
report={'inside':inside,'outside':outside,'kind':'exact phrase search; no LLM answer or OCR','passed':True}
(root/'tmp/three-source-result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('Exact phrase source probe: PASS')
raise SystemExit(code)
