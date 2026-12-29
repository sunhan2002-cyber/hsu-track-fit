import json
from .config import ROOT

def directory():
    return json.loads((ROOT/'data/academic/profile-directory-2026.json').read_text(encoding='utf-8'))

def public():
    data=directory()
    return {'colleges':data['colleges'],'tracks':[{'name':t['name'],'college':t['college']} for t in data['tracks']],'checkedOn':data['checkedOn']}
