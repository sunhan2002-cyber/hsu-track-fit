"""Refresh public program metadata only; never sign in or collect student records.
Run from repository root: python -m tools.server.refresh_program_catalog
"""
from datetime import datetime
import json
from server.school_records import client,POINTS
from server.program_catalog import TARGET,parse_listing

def main():
    programs=parse_listing(client(POINTS)('/ko/program/all'),datetime.now().astimezone().date().isoformat())
    TARGET.write_text(json.dumps({'sourceUrl':POINTS+'/ko/program/all','programs':programs},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('Saved official public program metadata:',len(programs))

if __name__=='__main__':main()
