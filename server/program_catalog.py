"""Official program listing metadata and explainable, local matching (no LLM calls)."""
import json
import re
from pathlib import Path
from bs4 import BeautifulSoup
from trackfit_courses.engine import SKILLS

TARGET=Path(__file__).resolve().parents[1]/'data/academic/program-catalog-official.json'
HOST='https://hsportal.hansung.ac.kr'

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
        programs[pid]={'id':pid,'title':name,'organizer':org.get_text(' ',strip=True) if org else '한성대학교',
                       'eligibility':'unknown','tags':tags(name),'application':application,
                       'source':{'kind':'official','label':'한성대학교 비교과 공식 공고','url':url,'checkedOn':checked_on}}
    if not programs:raise ValueError('Official program cards not found')
    return list(programs.values())

def recommend(mine,planned=()):
    raw=json.loads(TARGET.read_text(encoding='utf-8'));programs=raw['programs']
    participated={a.get('url') for a in mine['activities'] if a.get('type')=='program' and a.get('url')}
    named={normalized(a['title']) for a in mine['activities'] if a.get('type')=='program' and not a.get('url')}
    planned_names={normalized(a['title']) for a in planned}
    goal=' '.join([mine.get('goal') or '',*mine.get('interests',[])])
    activity_text=' '.join(a['title'] for a in mine['activities'])
    requested={a.get('skill') for a in mine['activities'] if a.get('level')=='needs-practice'}
    for source in programs:
        if source['source']['url'] in participated or normalized(source['title']) in named|planned_names:continue
        matched_goal=sorted(w for w in keywords(goal) if w in source['title'].casefold())
        matched_activity=sorted(w for w in keywords(activity_text) if w in source['title'].casefold())
        goal_tags=set(tags(goal));history_tags=set(tags(activity_text))
        matched=set(source['tags'])&(requested|goal_tags|history_tags)
        score=100*len(matched_goal)+20*len(set(source['tags'])&requested)+5*len(matched_activity)+len(matched)
        reason=('목표·관심 키워드: '+', '.join(matched_goal[:3])) if matched_goal else (
            '보완 희망 역량과 프로그램 주제 연결' if requested&set(source['tags']) else
            '참여 활동과 관련된 프로그램 주제 탐색' if matched_activity or matched else '개인화 근거가 적은 탐색 후보')
        yield {**source,'relevanceScore':score,'matchReason':reason}
