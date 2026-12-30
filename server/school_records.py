"""Read-only school connectors. Credentials/cookies/HTML live in memory for one preview only."""
import http.cookiejar
import json
import math
import re
import time
from urllib.parse import urlencode, urlsplit, urljoin, urlunsplit
from urllib.request import Request, build_opener, HTTPCookieProcessor, HTTPRedirectHandler
from bs4 import BeautifulSoup
from . import db, history, school_term
from .config import CURRENT_TERM
from .errors import ApiError
from .history_import import parse_tables, heading_term

INFO='https://info.hansung.ac.kr'
POINTS='https://hsportal.hansung.ac.kr'


class SchoolRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target=urlsplit(urljoin(req.full_url,newurl))
        if target.hostname!=urlsplit(req.full_url).hostname or target.scheme not in ('http','https') or target.port not in (None,80,443) or target.username:
            raise ApiError(502,'SCHOOL_REDIRECT','학교 로그인 방식이 바뀌었습니다. 공식 사이트에서 파일로 가져오세요.')
        # The legacy academic server emits an HTTP Location; follow the same path over HTTPS only.
        newurl=urlunsplit(('https',target.hostname,target.path,target.query,target.fragment))
        return super().redirect_request(req,fp,code,msg,headers,newurl)


def client(base,deadline=None):
    deadline=deadline or time.monotonic()+80
    op=build_opener(SchoolRedirect(),HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def get(path, data=None):
        req=Request(base+path, data=None if data is None else urlencode(data).encode(),
                    headers={'User-Agent':'Mozilla/5.0','Referer':base+'/', 'X-Requested-With':'XMLHttpRequest'})
        remaining=deadline-time.monotonic()
        if remaining<=0:raise ApiError(502,'SCHOOL_TIMEOUT','전체 학교 조회 시간을 넘었습니다. 일부 내역만 저장하지 않았습니다.')
        with op.open(req,timeout=min(12,remaining)) as response:
            raw=response.read(4*1024*1024+1)
            if len(raw)>4*1024*1024:raise ApiError(502,'SCHOOL_SIZE','학교 응답이 너무 큽니다.')
            declared=re.search(rb'charset=["\']?([\w-]+)',raw[:2048])
            encoding=response.headers.get_content_charset() or (declared[1].decode() if declared else 'utf-8')
            try:return raw.decode('cp949' if encoding.lower() in ('euc-kr','ks_c_5601-1987') else encoding,errors='replace')
            except LookupError:return raw.decode('utf-8',errors='replace')
    return get


def numeric(text):
    text=re.sub(r'[,\s]','',text)
    return float(text) if re.fullmatch(r'\d+(?:\.\d+)?',text) else None


def term_order(term):
    return term[:4],'1S2W'.index(term[5:])


def mark_registered(rows):
    """A blank grade in the newest term(s) is an ongoing course; it never counts as earned credit.

    A blank grade older than an already graded term stays unresolved and is rejected below.
    """
    valid=[r for r in rows if re.fullmatch(r'\d{4}-[12SW]',r['form']['term'])]
    graded=max((term_order(r['form']['term']) for r in valid if r['form']['status']),default=None)
    for row in valid:
        form=row['form']
        if not form['status'] and row['blankGrade'] and (graded is None or term_order(form['term'])>=graded):
            form['status']='registered'


SUMMARY_KEYS={'신청학점':'attemptedCredits','취득학점':'earnedCredits','평점총계':'gradePointTotal','평균평점':'gpa'}


def read_summary(area):
    """First occurrence wins: the cumulative block precedes the per-term cards."""
    result={}
    for dl in area.select('dl'):
        dt,dd=dl.select_one('dt'),dl.select_one('dd')
        if not dt or not dd:continue
        key=SUMMARY_KEYS.get(dt.get_text(strip=True))
        value=numeric(dd.get_text(strip=True))
        if key and value is not None and key not in result:result[key]=value
    return result


def parse_grades(text):
    soup=BeautifulSoup(text,'html.parser');area=soup.select_one('#div_print_area')
    if area is None:raise ApiError(502,'SCHOOL_GRADES_UNAVAILABLE','누적 성적 화면을 확인하지 못했습니다. 학교의 성적조회(누적)를 확인하세요.')
    tables=[];terms={}
    for card in area.select('.card'):
        head=card.select_one('.card-header');term=heading_term(head.get_text(' ',strip=True)) if head else ''
        if not term:continue
        # Only values printed by the school; a missing per-term GPA is never calculated here.
        printed=read_summary(card)
        if printed and 0<=printed.get('gpa',0)<=4.5:terms[term]=printed
        for table in card.select('table'):
            rows=[[c.get_text(' ',strip=True) for c in tr.find_all(['td','th'],recursive=False)] for tr in table.select('tr')]
            tables.append((rows,term))
    courses=read_courses(tables)
    summary=read_summary(area)
    if not all(k in summary for k in ['earnedCredits','gpa']):
        raise ApiError(502,'SCHOOL_SUMMARY_UNAVAILABLE','누적 취득 학점과 평균평점을 읽지 못했습니다. 저장하지 않았습니다.')
    if not 0<=summary['gpa']<=4.5:raise ApiError(502,'SCHOOL_GPA_RANGE','학교 평점 범위를 확인해야 합니다.')
    for th in area.select('th'):
        key={'졸업에 필요한 학점':'requiredCredits','졸업에 필요한 비교과포인트':'requiredPoints'}.get(th.get_text(' ',strip=True))
        td=th.find_next_sibling('td')
        if key and td:
            value=re.fullmatch(r'\s*(\d+(?:\.\d+)?)\s*(?:학점|pt)\s*',td.get_text(' ',strip=True),re.I)
            if value:summary[key]=float(value[1])
    return {'courses':courses,'summary':summary,'termSummaries':terms,'sourceUrl':INFO+'/jsp_21/student/grade/total_grade.jsp'}


def read_courses(tables):
    """[(행들, 학기)] → 검증된 과목. 성적이 빈 과목은 가장 최근 학기일 때만 수강 중이다."""
    parsed=parse_tables(tables)
    has_grade={(r['term'],r['courseCode']) for r in parsed['gradeRecords']}
    for row in parsed['rows']:row['blankGrade']=(row['form']['term'],row['form']['courseCode']) not in has_grade
    mark_registered(parsed['rows'])
    courses=[]
    grades={(r['term'],r['courseCode']):r['grade'] for r in parsed.get('gradeRecords',[])}
    from .schemas import HistoryCourse
    for row in parsed['rows']:
        form=row['form'];value={**form,'credits':float(form['credits']),'category':form['category'] or None,'trackSlot':int(form['trackSlot']) if form['trackSlot'] else None}
        try:course=HistoryCourse.model_validate(value).model_dump()
        except Exception:raise ApiError(502,'SCHOOL_ROW_REVIEW','해석할 수 없는 성적 행이 있어 저장하지 않았습니다. 파일 미리보기에서 확인하세요.') from None
        courses.append({**course,'grade':grades.get((course['term'],course['courseCode']))})
    return courses


def graded(course):return course['status'] in ('completed','failed')


def latest_state(courses,term=CURRENT_TERM):
    """최근 정규학기 성적이 실렸는지. missing이면 학교 화면에 그 학기 과목이 아예 없다는 뜻이다."""
    mine=[c for c in courses if c['term']==term and c['status']!='cancelled']
    done=sum(graded(c) for c in mine)
    status='missing' if not mine else 'graded' if done==len(mine) else 'partial' if done else 'registered'
    return {'term':term,'status':status,'graded':done,'total':len(mine)}


# 한성대 「시험 및 성적평가」의 등급별 평점. 화면의 terms.ts와 같은 표다.
GRADE_POINTS={'A+':4.5,'A0':4,'B+':3.5,'B0':3,'C+':2.5,'C0':2,'D+':1.5,'D0':1,'F':0}


def average(courses):
    """평점 합 ÷ 신청 학점. 둘째 자리 아래는 버린다. P처럼 평점이 없는 과목은 빼고, 모르는 등급이 있으면 계산하지 않는다."""
    counted=[c for c in courses if graded(c) and c['grade'] not in ('P','PASS','S','NP','N','U')];credits=sum(c['credits'] for c in counted)
    if not credits or any(c['grade'] not in GRADE_POINTS for c in counted):return None
    return math.floor(sum(GRADE_POINTS[c['grade']]*c['credits'] for c in counted)/credits*100+1e-6)/100


def with_latest(grades,term):
    """누적값에 빠진 최근 학기를 더한 계산값. 재수강이 있거나 같은 산식이 학교 누적 평점과 맞지 않으면 평점은 비운다."""
    summary=grades['summary'];code=lambda c:c['courseCode'].upper()  # noqa: E731
    old=[c for c in grades['courses'] if c['term']!=term];new=[c for c in grades['courses'] if c['term']==term and graded(c)]
    passed={code(c) for c in old if c['status']=='completed'}
    result={'term':term,'earnedCredits':summary['earnedCredits']+sum(c['credits'] for c in new if c['status']=='completed' and code(c) not in passed)}
    if 'attemptedCredits' in summary:result['attemptedCredits']=summary['attemptedCredits']+sum(c['credits'] for c in new)
    known=average(old)
    same=known is not None and abs(known-summary['gpa'])<0.005 and not {code(c) for c in old}&{code(c) for c in new}
    return {**result,'gpa':average(old+new) if same else None}


def add_latest(grades,get,term=CURRENT_TERM):
    """누적 화면에 최근 학기 성적이 다 없으면 성적조회(현학기) 화면에서 그 학기만 채운다. 실패해도 누적 자료는 그대로 쓴다."""
    state={**latest_state(grades['courses'],term),'source':'cumulative'}
    if state['status']!='graded':
        found=school_term.find(get,term,grades['courses'],read_courses);newer=found['courses']
        if newer and (sum(map(graded,newer))>state['graded'] or not state['total']):
            listed={c['courseCode'].upper():c for c in grades['courses'] if c['term']==term}
            for c in newer:  # 현학기 화면에 이수구분·트랙이 없으면 누적 화면에 적힌 값을 살린다
                c.update({k:c[k] or listed.get(c['courseCode'].upper(),{}).get(k) for k in ('category','trackSlot')})
            codes={c['courseCode'].upper() for c in newer}
            grades['courses']=[c for c in grades['courses'] if c['term']!=term or c['courseCode'].upper() not in codes]+newer
            state={**latest_state(grades['courses'],term),'source':'semester','assumed':found['assumed']}
            if state['graded']:grades.update(summaryExcludes=term,combined=with_latest(grades,term))
        elif not newer:
            state.update(notice=found['notice'],checked=found['checked'])
    grades['latest']=state
    return grades


def parse_points(text):
    soup=BeautifulSoup(text,'html.parser');result={}
    for li in soup.select('li'):
        point=li.select_one('p.point span')
        if not point:continue
        label=li.get_text(' ',strip=True)
        key='recognizedPoints' if '졸업 인정' in label else 'totalPoints' if '전체 누적 포인트' in label else None
        value=numeric(point.get_text(strip=True))
        if key and value is not None:result[key]=value
    if len(result)!=2:raise ApiError(502,'SCHOOL_POINTS_UNAVAILABLE','비교과 누적·졸업 인정 포인트를 읽지 못했습니다. 저장하지 않았습니다.')
    return {**result,'sourceUrl':POINTS+'/ko/mypage/point'}


def net_awards(pages):
    """Positive net point awards are participation evidence, never proof of competency/completion."""
    programs={}
    for text in pages:
        soup=BeautifulSoup(text,'html.parser')
        for row in soup.select('[data-context=point] li.tbody'):
            a=row.select_one('.title a[href]');change=row.select_one('.change')
            if not a or not change:continue
            path=urlsplit(a.get('href','')).path
            if not re.fullmatch(r'/ko/program/all/view/\d+',path):continue
            amount=re.fullmatch(r'([+-]?\d+(?:\.\d+)?)\s*(?:점|pt)?',re.sub(r'[,\s]','',change.get_text()))
            if not amount:raise ApiError(502,'SCHOOL_POINT_HISTORY_FORMAT','비교과 지급 내역을 해석하지 못했습니다. 저장하지 않았습니다.')
            item=programs.setdefault(path,{'title':a.get_text(' ',strip=True)[:200],'delta':0,'date':''})
            delta=float(amount[1])
            if change.select_one('.decrease') and delta>0:delta=-delta
            item['delta']+=delta
            date=row.select_one('time[datetime]')
            if date:item['date']=max(item['date'],date['datetime'][:10])
    return sorted((path,p) for path,p in programs.items() if p['delta']>0)


def point_activities(awards):
    return [{'type':'program','title':p['title'],'term':None,'url':POINTS+path,
             'summary':f"학교 비교과 포인트 지급 기록 · 최종 지급일 {p['date'] or '미표기'} · 수료·역량 습득의 확정 증거가 아닙니다.",
             'skill':None,'level':None}
            for path,p in awards]


def fetch_points(get):
    first=get('/ko/mypage/point');result=parse_points(first)
    soup=BeautifulSoup(first,'html.parser');pager=soup.select_one('[data-role=pagination][data-total]')
    pages=int(pager['data-total']) if pager else 1
    if not 1<=pages<=20:raise ApiError(502,'SCHOOL_POINT_HISTORY_LIMIT','비교과 이력 페이지가 많아 전체 조회를 완료하지 못했습니다. 저장하지 않았습니다.')
    html=[first]+[get('/ko/mypage/point/'+str(page)) for page in range(2,pages+1)]
    awards=net_awards(html)
    result.update(activities=point_activities(awards),
                  awards=[{'title':p['title'],'url':POINTS+path,'points':p['delta'],'date':p['date'] or None} for path,p in awards],
                  historyPages=pages,historyComplete=True)
    return result


def fetch(username,password,include_grades=True,include_points=True):
    result={}
    deadline=time.monotonic()+80
    try:
        if include_grades:
            get=client(INFO,deadline);get('/')
            logged=get('/servlet/s_gong.gong_login_ssl',{'id':username,'passwd':password,'changePass':'','return_url':'null'})
            if '/h_dae/dae_main' not in logged and 'infohaksamain' not in logged:
                raise ApiError(401,'SCHOOL_LOGIN_FAILED','학교 로그인을 확인하지 못했습니다. 아이디·비밀번호를 확인하세요.')
            result['grades']=add_latest(parse_grades(get('/jsp_21/student/grade/total_grade.jsp?viewMode=oc')),get)
        if include_points:
            get=client(POINTS,deadline);get('/')
            login=json.loads(get('/ko/process/member/login',{'email':username,'password':password}))
            if login.get('success') is not True:
                raise ApiError(401,'SCHOOL_POINTS_LOGIN_FAILED','비교과 로그인을 확인하지 못했습니다. 중복 로그인이나 학교 인증 상태를 공식 사이트에서 확인하세요.')
            result['points']=fetch_points(get)
    except ApiError:raise
    except Exception:raise ApiError(502,'SCHOOL_UNAVAILABLE','학교 조회에 실패했습니다. 저장하지 않았습니다. 공식 사이트의 파일 가져오기도 사용할 수 있습니다.') from None
    if not result:raise ApiError(400,'SCHOOL_SELECT','성적 또는 비교과를 선택하세요.')
    return result


def stored(conn,scope):
    return history._stored(conn,scope).get('_school')


def course_key(c):return c['term'],c['courseCode'].upper()


def matches(c,official):
    return all(c.get(k)==official.get(k) for k in ('term','courseCode','credits','category','trackSlot','status'))


def view(conn,scope):
    saved=stored(conn,scope)
    if not saved:return {'studentId':scope.student_id,'status':'not_imported','grades':None,'points':None,'checkedAt':None}
    mine={course_key(c):c for c in history._stored(conn,scope)['courses']}
    stale=any(not matches(mine.get(course_key(c),{}),c) for c in saved.get('grades',{}).get('courses',[]))
    if saved.get('grades',{}).get('summaryExcludes') and 'combined' not in saved['grades']:  # 이 계산이 생기기 전에 저장한 자료
        saved={**saved,'grades':{**saved['grades'],'combined':with_latest(saved['grades'],saved['grades']['summaryExcludes'])}}
    return {**saved,'studentId':scope.student_id,'status':'stale' if stale else 'ready'}


def apply(conn,scope,preview,expected_version,now):
    mine=history.get(conn,scope);combined={course_key(c):c for c in mine['courses']}
    for c in preview.get('grades',{}).get('courses',[]):
        key=course_key(c);record=combined.get(key,{})
        combined[key]={k:v for k,v in c.items() if k!='grade'}
        if 'recordId' in record:combined[key]['recordId']=record['recordId']
    courses=[{k:v for k,v in c.items() if k!='recognitionStatus'} for c in combined.values()]
    existing_activities=mine['activities']
    old_source={a['url']:a for a in (stored(conn,scope) or {}).get('points',{}).get('activities',[])}
    incoming_activities=preview.get('points',{}).get('activities')
    new_urls={a['url'] for a in incoming_activities or []}
    def untouched(a):
        old=old_source.get(a.get('url'))
        return bool(old) and all(a.get(k)==old.get(k) for k in ('type','title','term','url','summary','skill','level'))
    activities=[dict(a) for a in existing_activities if not (incoming_activities is not None and a.get('url') not in new_urls and untouched(a))]
    by_url={a.get('url'):a for a in activities if a.get('url')}
    for incoming in preview.get('points',{}).get('activities',[]):
        old=by_url.get(incoming['url'])
        if old:
            # Preserve a student's own annotations; refresh the official metadata in the snapshot.
            if untouched(old):old.update(incoming)
            continue
        activities.append(dict(incoming));by_url[incoming['url']]=incoming
    snapshot={**(stored(conn,scope) or {}),**preview,'checkedAt':db.iso(now)}
    change={'expectedVersion':expected_version,'studentId':scope.student_id,'goal':mine['goal'],'interests':mine['interests'],
            'courses':courses,'activities':activities,'_school':snapshot}
    # Validate every course before one atomic history+snapshot transaction.
    from .schemas import HistoryUpdate
    valid=HistoryUpdate.model_validate({k:v for k,v in change.items() if k!='_school'}).model_dump()
    history.replace(conn,scope,{**valid,'_school':snapshot},now)
    return view(conn,scope)
