"""Official program listing metadata and explainable, local matching (no LLM calls)."""
import json
import logging
import re
import threading
from pathlib import Path
from bs4 import BeautifulSoup
from domain.planning.mentions import mention
from domain.planning.tracks import load_facts
from trackfit_courses.engine import SKILLS
from . import db
from .config import KST
from .school_records import POINTS as HOST, client

log=logging.getLogger('trackfit.programs')
TARGET=Path(__file__).resolve().parents[1]/'data/academic/program-catalog-official.json'
LISTING='/ko/program/all'
MAX_PAGES=10  # 2027-01-01에는 한 쪽에 11개가 모두 있었다.

def normalized(text):return re.sub(r'[\W_]+','',str(text)).casefold()

def keywords(text):
    return {w.casefold() for w in re.findall(r'[가-힣A-Za-z]{2,}',text)
            if w not in {'학년도','한성대학교','학교','프로그램','비교과','온라인','참여','활동','이수','학교에서','포인트','지급','기록','최종','지급일','확정','증거가','아닙니다','수료','역량','습득의',
                         # 공고 제목마다 붙는 시기·일반어는 활동과 주제가 같다는 근거가 아니다.
                         '학기','학년','겨울방학','여름방학','활용'}}

def tags(text):return [s for s,words in SKILLS.items() if any(w.casefold() in text.casefold() for w in words)]

def parse_listing(text,checked_on):
    soup=BeautifulSoup(text,'html.parser');programs={}
    for card in soup.select('[data-module=eco][data-role=item]'):
        link=card.select_one('a[data-idx][href]');title=card.select_one('b.title')
        if not link or not title or not re.fullmatch(r'/ko/program/all/view/\d+',link['href']):continue
        url=HOST+link['href'];pid='HSU-ECO-'+link['href'].split('/')[-1]
        application=None
        for layer in card.select('.date_layer'):
            label=layer.select_one('.date_title');dates=layer.select('time[datetime]')
            if label and '신청' in label.text and len(dates)==2:
                application={'opensAt':dates[0]['datetime'],'closesAt':dates[1]['datetime']}
        name=title.get_text(' ',strip=True)[:200];org=card.select_one('.institution')
        # 카드의 'p10'은 마치면 받는 포인트다. 숫자 하나로 적히지 않은 것은 읽지 않고 비워 둔다.
        mark=card.select_one('label i.point');amount=''.join(str(text) for text in mark.next_siblings if isinstance(text,str)).strip() if mark else ''
        programs[pid]={'id':pid,'title':name,'organizer':org.get_text(' ',strip=True) if org else '한성대학교',
                       'eligibility':'unknown','tags':tags(name),'application':application,'points':int(amount) if re.fullmatch(r'[1-9]\d{0,2}|1000',amount) else None,
                       'source':{'kind':'official','label':'한성대학교 비교과 공식 공고','url':url,'checkedOn':checked_on}}
    if not programs:raise ValueError('Official program cards not found')
    return list(programs.values())

def fetch(checked_on):
    """로그인 없이 보는 공개 목록의 모든 쪽. 학생 정보를 보내거나 읽지 않는다."""
    get,programs,page,last=client(HOST),{},1,1
    while page<=min(last,MAX_PAGES):
        text=get(LISTING if page==1 else f'{LISTING}/list/0/{page}')
        programs.update({p['id']:p for p in parse_listing(text,checked_on)})
        last=max([int(a['data-page']) for a in BeautifulSoup(text,'html.parser').select('a[data-page]') if a['data-page'].isdigit()],default=1)
        page+=1
    return list(programs.values())

class Refresher:
    """공고 목록을 하루에 한 번 새로 읽는다. 학교가 답하지 않으면 있던 목록을 그대로 쓰고 한 시간 뒤에 다시 읽는다."""
    def __init__(self,db_path,clock,source):
        self.db_path,self.clock,self.source,self.stopped=db_path,clock,source,threading.Event()
        self.thread=threading.Thread(target=self._loop,daemon=True)

    def _loop(self):
        while True:
            try:self.refresh()
            except Exception as error:log.warning('program listing refresh failed: %s',type(error).__name__)
            if self.stopped.wait(3600):return

    def refresh(self):
        today=self.clock().astimezone(KST).date().isoformat()
        with db.opened(self.db_path) as conn:
            if conn.execute('SELECT 1 FROM program_listing WHERE checked_on>=?',(today,)).fetchone():return
        programs=json.dumps(self.source(today),ensure_ascii=False)
        with db.opened(self.db_path) as conn,db.transaction(conn):
            conn.execute('INSERT INTO program_listing VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET '
                         'checked_on=excluded.checked_on,programs_json=excluded.programs_json',(today,programs))

    def stop(self):
        self.stopped.set()
        if self.thread.is_alive():self.thread.join(timeout=2)

def bundled():return json.loads(TARGET.read_text(encoding='utf-8'))['programs']

def listing(conn):
    """마지막으로 새로 읽은 목록. 저장소에 담긴 목록이 더 최근이면 그것을 쓴다."""
    row=conn.execute('SELECT * FROM program_listing').fetchone();packed=bundled()
    newer=row and row['checked_on']>=max((p['source']['checkedOn'] for p in packed),default='')
    return json.loads(row['programs_json']) if newer else packed

COUNSEL=re.compile(r'(?:트랙|전공).*(?:상담|멘토링|설명회|박람회)|팀\s*상담')  # 예: 전공설계지도(AA) 상담, 전공트랙팀상담

def counselling(conn,now):
    """트랙을 고르기 전에 받을 수 있는 상담: 학교 제도 안내와, 공고마다 지금 신청할 수 있는지. 받는 중이거나 곧 받는 공고가 없으면 마지막에 마감한 공고 하나를 알린다."""
    at=now.astimezone(KST).isoformat();latest=listing(conn)
    def rows(programs):
        for p in programs:
            if not COUNSEL.search(p['title']):continue
            when=p['application'] or {'opensAt':None,'closesAt':None}
            status='unknown' if not p['application'] else 'upcoming' if at<when['opensAt'] else 'open' if at<=when['closesAt'] else 'closed'
            yield {'title':p['title'],'organizer':p['organizer'],'url':p['source']['url'],'status':status,**when}
    notices=sorted((r for r in rows(latest) if r['status']!='closed'),key=lambda r:(('open','upcoming','unknown').index(r['status']),r['closesAt'] or ''))
    # 마감한 공고는 학교 목록에서 내려가므로 저장소에 담긴 목록에서도 찾는다.
    past=sorted((r for r in rows([*bundled(),*latest]) if r['status']=='closed'),key=lambda r:r['closesAt'])
    return {**load_facts()['counsel'],'listUrl':HOST+LISTING,'listedOn':max((p['source']['checkedOn'] for p in latest),default=None),'notices':notices or past[-1:]}

def recommend(mine,planned=(),programs=None,college=None):
    """college는 학생의 단과대학이다. 그 단과대학이 여는 프로그램을 활동이 비슷한 것보다 앞에 둔다."""
    programs=bundled() if programs is None else programs
    participated={a.get('url') for a in mine['activities'] if a.get('type')=='program' and a.get('url')}
    named={normalized(a['title']) for a in mine['activities'] if a.get('type')=='program' and not a.get('url')}
    planned_names={normalized(a['title']) for a in planned}
    goal=' '.join([mine.get('goal') or '',*mine.get('interests',[])])
    activity_text=' '.join(a['title'] for a in mine['activities'])
    requested={a.get('skill') for a in mine['activities'] if a.get('level')=='needs-practice'}
    for source in programs:
        if source['source']['url'] in participated or normalized(source['title']) in named|planned_names:continue
        matched_goal=sorted(w for w in keywords(goal) if mention(source['title'],w))
        matched_activity=sorted(w for w in keywords(activity_text) if mention(source['title'],w))
        goal_tags=set(tags(goal));history_tags=set(tags(activity_text))
        matched=set(source['tags'])&(requested|goal_tags|history_tags)
        own=bool(college) and source['organizer'].startswith(college)
        foreign='유학생' in source['title'] and '유학생' not in goal  # 앱은 국적을 모른다. 관심 분야에 적지 않은 학생에게 앞세우지 않는다.
        score=0 if foreign else 100*len(matched_goal)+20*len(set(source['tags'])&requested)+10*own+5*len(matched_activity)+len(matched)
        reason='유학생을 위한 프로그램' if foreign else ('목표·관심 키워드: '+', '.join(matched_goal[:3])) if matched_goal else (
            '보완 희망 역량과 프로그램 주제 연결' if requested&set(source['tags']) else
            f'내 단과대학({college})에서 여는 프로그램' if own else
            '참여 활동과 관련된 프로그램 주제 탐색' if matched_activity or matched else '개인화 근거가 적은 탐색 후보')
        yield {**source,'relevanceScore':score,'matchReason':reason}
