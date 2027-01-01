"""Refresh the bundled copy of public program metadata; never sign in or collect student records.
The deployed server refreshes its own copy once a day (server/program_catalog.py).
Run from repository root: python -m tools.server.refresh_program_catalog
"""
from datetime import datetime
import json
from server.program_catalog import HOST,LISTING,TARGET,fetch

def main():
    programs=fetch(datetime.now().astimezone().date().isoformat())
    TARGET.write_text(json.dumps({'sourceUrl':HOST+LISTING,'programs':programs},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('Saved official public program metadata:',len(programs))

if __name__=='__main__':main()
