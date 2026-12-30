"""Read-only school connectors. Credentials/cookies/HTML live in memory for one preview only."""
import http.cookiejar
import json
import re
from urllib.parse import urlencode, urlsplit, urljoin, urlunsplit
from urllib.request import Request, build_opener, HTTPCookieProcessor, HTTPRedirectHandler
from bs4 import BeautifulSoup
from . import db, history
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


def client(base):
    op=build_opener(SchoolRedirect(),HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def get(path, data=None):
        req=Request(base+path, data=None if data is None else urlencode(data).encode(),
                    headers={'User-Agent':'Mozilla/5.0','Referer':base+'/', 'X-Requested-With':'XMLHttpRequest'})
        with op.open(req,timeout=12) as response:
            raw=response.read(4*1024*1024+1)
            if len(raw)>4*1024*1024:raise ApiError(502,'SCHOOL_SIZE','학교 응답이 너무 큽니다.')
            encoding=response.headers.get_content_charset() or 'utf-8'
            return raw.decode(encoding,errors='replace')
    return get


def numeric(text):
    text=re.sub(r'[,\s]','',text)
    return float(text) if re.fullmatch(r'\d+(?:\.\d+)?',text) else None


def parse_grades(text):
    soup=BeautifulSoup(text,'html.parser');area=soup.select_one('#div_print_area')
    if area is None:raise ApiError(502,'SCHOOL_GRADES_UNAVAILABLE','누적 성적 화면을 확인하지 못했습니다. 학교의 성적조회(누적)를 확인하세요.')
    tables=[]
    for card in area.select('.card'):
        head=card.select_one('.card-header');term=heading_term(head.get_text(' ',strip=True)) if head else ''
        if not term:continue
        for table in card.select('table'):
            rows=[[c.get_text(' ',strip=True) for c in tr.find_all(['td','th'],recursive=False)] for tr in table.select('tr')]
            tables.append((rows,term))
    parsed=parse_tables(tables)
    summary={}
    for dl in area.select('dl'):
        dt,dd=dl.select_one('dt'),dl.select_one('dd')
        if not dt or not dd:continue
        key={'신청학점':'attemptedCredits','취득학점':'earnedCredits','평점총계':'gradePointTotal','평균평점':'gpa'}.get(dt.get_text(strip=True))
        value=numeric(dd.get_text(strip=True))
        if key and value is not None and key not in summary:summary[key]=value
    if not all(k in summary for k in ['earnedCredits','gpa']):
        raise ApiError(502,'SCHOOL_SUMMARY_UNAVAILABLE','누적 취득 학점과 평균평점을 읽지 못했습니다. 저장하지 않았습니다.')
    if not 0<=summary['gpa']<=4.5:raise ApiError(502,'SCHOOL_GPA_RANGE','학교 평점 범위를 확인해야 합니다.')
    for th in area.select('th'):
        key={'졸업에 필요한 학점':'requiredCredits','졸업에 필요한 비교과포인트':'requiredPoints'}.get(th.get_text(' ',strip=True))
        td=th.find_next_sibling('td')
        if key and td:
            value=re.fullmatch(r'\s*(\d+(?:\.\d+)?)\s*(?:학점|pt)\s*',td.get_text(' ',strip=True),re.I)
            if value:summary[key]=float(value[1])
    courses=[]
    grades={(r['term'],r['courseCode']):r['grade'] for r in parsed.get('gradeRecords',[])}
    from .schemas import HistoryCourse
    for row in parsed['rows']:
        form=row['form'];value={**form,'credits':float(form['credits']),'category':form['category'] or None,'trackSlot':int(form['trackSlot']) if form['trackSlot'] else None}
        try:course=HistoryCourse.model_validate(value).model_dump()
        except Exception:raise ApiError(502,'SCHOOL_ROW_REVIEW','해석할 수 없는 성적 행이 있어 저장하지 않았습니다. 파일 미리보기에서 확인하세요.') from None
        courses.append({**course,'grade':grades.get((course['term'],course['courseCode']))})
    return {'courses':courses,'summary':summary,'sourceUrl':INFO+'/jsp_21/student/grade/total_grade.jsp'}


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


def fetch(username,password,include_grades=True,include_points=True):
    result={}
    try:
        if include_grades:
            get=client(INFO);get('/')
            logged=get('/servlet/s_gong.gong_login_ssl',{'id':username,'passwd':password,'changePass':'','return_url':'null'})
            if '/h_dae/dae_main' not in logged and 'infohaksamain' not in logged:
                raise ApiError(401,'SCHOOL_LOGIN_FAILED','학교 로그인을 확인하지 못했습니다. 아이디·비밀번호를 확인하세요.')
            result['grades']=parse_grades(get('/jsp_21/student/grade/total_grade.jsp?viewMode=oc'))
        if include_points:
            get=client(POINTS);get('/')
            login=json.loads(get('/ko/process/member/login',{'email':username,'password':password}))
            if login.get('success') is not True:
                raise ApiError(401,'SCHOOL_POINTS_LOGIN_FAILED','비교과 로그인을 확인하지 못했습니다. 중복 로그인이나 학교 인증 상태를 공식 사이트에서 확인하세요.')
            result['points']=parse_points(get('/ko/mypage/point'))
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
    return {**saved,'studentId':scope.student_id,'status':'stale' if stale else 'ready'}


def apply(conn,scope,preview,expected_version,now):
    mine=history.get(conn,scope);combined={course_key(c):c for c in mine['courses']}
    for c in preview.get('grades',{}).get('courses',[]):
        key=course_key(c);record=combined.get(key,{})
        combined[key]={k:v for k,v in c.items() if k!='grade'}
        if 'recordId' in record:combined[key]['recordId']=record['recordId']
    courses=[{k:v for k,v in c.items() if k!='recognitionStatus'} for c in combined.values()]
    snapshot={**(stored(conn,scope) or {}),**preview,'checkedAt':db.iso(now)}
    change={'expectedVersion':expected_version,'studentId':scope.student_id,'goal':mine['goal'],'interests':mine['interests'],
            'courses':courses,'activities':mine['activities'],'_school':snapshot}
    # Validate every course before one atomic history+snapshot transaction.
    from .schemas import HistoryUpdate
    valid=HistoryUpdate.model_validate({k:v for k,v in change.items() if k!='_school'}).model_dump()
    history.replace(conn,scope,{**valid,'_school':snapshot},now)
    return view(conn,scope)
