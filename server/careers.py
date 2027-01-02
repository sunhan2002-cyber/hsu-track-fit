"""Owner-scoped, explicit, cached career generation with exact source IDs and shared budget."""
import hashlib
import json
import os
import re
from datetime import timedelta
from domain.planning.tracks import load_facts
from . import career_cards, db, history, ledger, sessions
from .career_model import create_call
from .errors import ApiError

PROMPT_VERSION='careers-v4'
MAX_INPUT_BYTES=4400
TEXT_LIMITS={'title':70,'description':180,'reason':200,'portfolio':150,'nextStep':150}


def clean(text, size=100):
    text=re.sub(r'https?://\S+|[\w.+-]+@[\w.-]+\.\w+|(?<!\d)0\d{1,2}[- ]?\d{3,4}[- ]?\d{4}(?!\d)|(?<!\d)\d{7,10}(?!\d)', '[연락처 생략]',str(text or ''))
    return ' '.join(text.split())[:size]


def activity_text(a):
    """AI에 보내는 활동 한 줄. 카드가 이 글로 어느 활동인지 다시 찾는다."""
    summary=a.get('summary') or ''
    return clean(' '.join([a['title'],('학교 포인트 지급 참여 기록 · 수료 미확인' if summary.startswith('학교 비교과 포인트 지급 기록') else summary),a.get('skill') or '',a.get('level') or '']),140)


def compact(mine):
    goal=clean(mine['goal'],140)
    interests=sorted({clean(i,70) for i in mine['interests'] if clean(i)})
    keywords=set(re.findall(r'[가-힣a-zA-Z]{2,}',goal+' '+' '.join(interests)))
    def rank(text,term=''):
        return (-sum(word in text for word in keywords),-(int(term[:4])*10+{"1":1,"S":2,"2":3,"W":4}.get(term[-1],0) if term else 0),text)
    courses=sorted({(clean(c['title'],70),c['status'],c['term']) for c in mine['courses']},key=lambda c:rank(c[0],c[2]))
    activity_values={}
    for a in mine['activities']:
        summary,text=a.get('summary') or '',activity_text(a)
        date=re.search(r'최종 지급일 (\d{4})-(\d{2})',summary)
        recent=int(date[1]+date[2]) if date else (int(a['term'][:4])*100+{'1':6,'S':8,'2':12,'W':13}.get(a['term'][-1],0) if a.get('term') else 0)
        focused=sum(w in a['title'] for w in ['공모전','경진','프로젝트','캡스톤','인턴','연구'])
        priority=(rank(text)[0],-focused,-recent,text)
        activity_values[text]=min(activity_values.get(text,priority),priority)
    activities=sorted(activity_values,key=activity_values.get)
    facts=[]
    def add(kind,text):
        facts.append({'id':f'F{len(facts)+1}','kind':kind,'text':text})
    if goal:add('goal',goal)
    for i in interests[:8]:add('interest',i)
    # Interleave groups so a long transcript cannot erase every activity (or vice versa).
    for n in range(max(min(len(courses),16),min(len(activities),10))):
        candidates=[]
        if n<len(courses) and n<16:
            title,status,term=courses[n];candidates.append(('course',f'{title} · {term} · {status}'))
        if n<len(activities) and n<10:candidates.append(('activity',activities[n]))
        for kind,text in candidates:
            item={'id':f'F{len(facts)+1}','kind':kind,'text':text}
            if len(json.dumps({'facts':[*facts,item]},ensure_ascii=False).encode())<=MAX_INPUT_BYTES:facts.append(item)
    return facts,{'goal':int(bool(goal)),'interests':len(interests),'courses':len(mine['courses']),'activities':len(mine['activities'])}, {
        'goal':goal,'interests':interests,'courses':courses,'activities':activities}


def context(conn,scope,policy):
    mine=history.get(conn,scope);facts,counts,full=compact(mine)
    full['tracks']=[t['code'] for t in career_cards.my_tracks(sessions.student(conn,scope.student_id))]  # 트랙을 바꾸면 공식 진로와 과목 목록이 달라진다.
    fingerprint=hashlib.sha256(json.dumps([PROMPT_VERSION,policy['openai']['model'],full],ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    return mine,facts,counts,fingerprint


def view(conn,scope,policy,now):
    mine,facts,counts,key=context(conn,scope,policy)
    row=conn.execute('SELECT * FROM career_cache WHERE owner_id=? AND student_id=? AND input_hash=?',(scope.owner_id,scope.student_id,key)).fetchone()
    usage=conn.execute('SELECT input_tokens,output_tokens,status FROM ai_ledger WHERE job_id=? AND owner_id=?',(row['ledger_id'],scope.owner_id)).fetchone() if row else None
    roles,student=json.loads(row['result_json']) if row and row['status']=='ready' else [],sessions.student(conn,scope.student_id)
    cited={i for role in roles for i in role['evidenceIds']}
    coverage={kind:sum(f['kind']==kind and f['id'] in cited for f in facts) for kind in ['goal','interest','course','activity']}
    return {'evidenceCoverage':coverage,'usage':{'inputTokens':usage['input_tokens'],'outputTokens':usage['output_tokens'],'status':usage['status']} if usage else None,'basis':{'studentId':scope.student_id,'historyVersion':mine['version'],'inputHash':key},
            'status':row['status'] if row else 'not_generated' if facts else 'needs_input',
            'careers':career_cards.cards(conn,scope,student,roles,mine,facts,activity_text,now) if roles else [],
            'madeAt':row['updated_at'] if roles else None,
            'trackGuide':{'checkedOn':load_facts()['checkedOn'],'tracks':[{k:t[k] for k in ('name','jobs','introUrl')} for t in career_cards.my_tracks(student)]},
            'sources':facts,'inputCounts':counts,'sentCounts':{k:sum(f['kind']=={'goal':'goal','interests':'interest','courses':'course','activities':'activity'}[k] for f in facts) for k in counts},
            'errorCode':row['error_code'] if row else None,'model':policy['openai']['model'],
            'cached':bool(row and row['status']=='ready')}


def validate(reply,facts,choices):
    """저장할 직무. 입력에 없는 근거만 댄 직무와 이름이 겹치는 직무는 버리고, 남는 것이 없으면 실패로 알린다."""
    from .schemas import CareerOutput
    try: parsed=CareerOutput.model_validate_json(reply['text'])
    except Exception: raise ApiError(503,'CAREER_INVALID_OUTPUT','AI 응답을 검증하지 못했습니다. 관련 없는 기본 직무로 대체하지 않습니다.') from None
    known={f['id'] for f in facts};kept={}
    for c in parsed.careers:
        cited=[i for i in dict.fromkeys(c.evidenceIds) if i in known]
        said={k:clean(getattr(c,k),size) for k,size in TEXT_LIMITS.items()}  # 길게 쓴 글은 자른다. 이미 쓴 토큰을 버리지 않는다.
        if cited:kept.setdefault(said['title'].casefold(),{**said,'evidenceIds':cited,'skills':c.skills,'needs':career_cards.needs(c.needs,facts,choices,clean)})
    if not kept:raise ApiError(503,'CAREER_INVALID_EVIDENCE','입력에 있는 근거를 대지 못한 AI 응답을 표시하지 않았습니다.')
    return [{'id':f'career-{n}',**c} for n,c in enumerate(kept.values(),1)]


def recover(conn,now):
    with db.transaction(conn):
        for row in conn.execute("SELECT ledger_id FROM career_cache WHERE status='running'").fetchall():ledger.retain(conn,row['ledger_id'])
        conn.execute("UPDATE career_cache SET status='failed',error_code='INTERRUPTED',updated_at=? WHERE status='running'",(db.iso(now),))


def generate(path,scope,policy,change,clock,model_call=None):
    with db.opened(path) as conn:
        with db.transaction(conn):
            mine,facts,counts,key=context(conn,scope,policy)
            sessions.expect_student(scope,change.studentId)
            if mine['version']!=change.expectedHistoryVersion:raise ApiError(409,'HISTORY_CHANGED','이력이 바뀌었습니다. 최신 이력을 확인한 뒤 추천받으세요.')
            existing=conn.execute('SELECT * FROM career_cache WHERE owner_id=? AND student_id=? AND input_hash=?',(scope.owner_id,scope.student_id,key)).fetchone()
            if existing and existing['status']=='ready':return view(conn,scope,policy,clock())
            if not facts:raise ApiError(400,'CAREER_INPUT_REQUIRED','내 이력에 목표·관심·수업·활동 중 하나 이상을 저장하세요.')
            if existing and existing['status']=='running':raise ApiError(409,'CAREER_RUNNING','같은 입력의 진로 추천을 생성 중입니다.')
            if existing and existing['updated_at']>db.iso(clock()-timedelta(seconds=60)):
                raise ApiError(429,'CAREER_RETRY_LATER','실패 후 1분 뒤 직접 다시 시도할 수 있습니다.')
            if conn.execute("SELECT 1 FROM ai_ledger WHERE status='reserved'").fetchone():
                raise ApiError(409,'AI_BUSY','다른 AI 작업이 진행 중입니다. 완료 후 시도하세요.')
            choices=career_cards.menu(conn,scope,mine,facts,clock());sent=career_cards.payload(sessions.student(conn,scope.student_id),facts,choices)
            job=db.new_id();ledger.reserve(conn,policy,job,scope.owner_id,clock())
            conn.execute("INSERT INTO career_cache VALUES (?,?,?,'running',?,NULL,NULL,?) ON CONFLICT(owner_id,student_id,input_hash) DO UPDATE SET status='running',ledger_id=excluded.ledger_id,result_json=NULL,error_code=NULL,updated_at=excluded.updated_at",(scope.owner_id,scope.student_id,key,job,db.iso(clock())))
        reply=None
        try:
            if model_call is None and not os.environ.get('OPENAI_API_KEY'):
                with db.transaction(conn):ledger.release(conn,job)
                raise ApiError(503,'API_KEY_MISSING','서버 AI 연결이 준비되지 않았습니다.')
            reply=(model_call or create_call(policy))(sent)
            with db.transaction(conn):ledger.settle(conn,policy,job,reply)
            charged=conn.execute('SELECT status FROM ai_ledger WHERE job_id=?',(job,)).fetchone()
            if charged['status']!='settled':raise ApiError(503,'AI_LEDGER_REVIEW_REQUIRED','AI 사용량 확인이 필요해 결과를 표시하지 않았습니다.')
            result=validate(reply,facts,choices)
            with db.transaction(conn):
                conn.execute("UPDATE career_cache SET status='ready',result_json=?,updated_at=? WHERE owner_id=? AND student_id=? AND input_hash=?",(json.dumps(result,ensure_ascii=False),db.iso(clock()),scope.owner_id,scope.student_id,key))
            # Never return a response silently based on history changed during the call.
            if history.get(conn,scope)['version']!=mine['version']:raise ApiError(409,'HISTORY_CHANGED','생성 중 이력이 바뀌었습니다. 최신 입력으로 다시 확인하세요.')
            return {**view(conn,scope,policy,clock()),'cached':False}
        except Exception as e:
            code=e.code if isinstance(e,ApiError) else 'CAREER_GENERATION_FAILED'
            with db.transaction(conn):
                if reply is None:
                    (ledger.release if code in ('API_KEY_MISSING','CAREER_INPUT_TOO_LARGE') else ledger.retain)(conn,job)
                conn.execute("UPDATE career_cache SET status='failed',error_code=?,updated_at=? WHERE owner_id=? AND student_id=? AND input_hash=? AND status='running'",(code,db.iso(clock()),scope.owner_id,scope.student_id,key))
            if isinstance(e,ApiError):raise
            raise ApiError(503,'CAREER_GENERATION_FAILED','진로 추천에 실패했습니다. 자동으로 다시 호출하지 않습니다.') from None
