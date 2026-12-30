from copy import deepcopy
from unittest.mock import patch
from server import school_records, school_term
from tests.server.support import ServerCase
from tests.server.test_history import change

def course(code='SYN-HIST-101',term='2026-S',grade='A+',credits=3,status='completed'):
    return {'term':term,'courseCode':code,'title':'합성 계절학기 글쓰기','credits':credits,
            'category':'liberal_required','trackSlot':None,'status':status,'grade':grade}

PAYLOAD={'grades':{'courses':[course(),course('SYN-FAIL','2026-W','F',3,'failed'),course('SYN-PASS','2026-W','P',1)],
                   'summary':{'earnedCredits':4,'attemptedCredits':7,'gpa':3.45},'sourceUrl':school_records.INFO},
         'points':{'totalPoints':2300,'recognizedPoints':850,'sourceUrl':school_records.POINTS}}

class SchoolTests(ServerCase):
 def setUp(self):
    super().setUp();self.client=self.session()
    self.mock=patch('server.school_records.fetch',return_value=deepcopy(PAYLOAD));self.connector=self.mock.start();self.addCleanup(self.mock.stop)
 def preview(self,client=None):
    return self.ok((client or self.client).post('/api/school-records/preview',json={'username':'synthetic-login','password':'secret-never-save'}))
 def apply(self,preview,version=0,client=None):
    client=client or self.client;sid=self.ok(client.get('/api/history'))['studentId']
    return client.post('/api/school-records/apply',json={'studentId':sid,'expectedHistoryVersion':version,'token':preview['token']})
 def test_preview_atomic_save_seasons_grades_points_and_graduation(self):
    before=self.dump();preview=self.preview();self.assertEqual(before,self.dump())
    self.assertEqual('not_imported',self.ok(self.client.get('/api/school-records'))['status'])
    saved=self.ok(self.apply(preview));self.assertEqual(PAYLOAD['grades']['summary'],saved['grades']['summary'])
    h=self.ok(self.client.get('/api/history'));self.assertEqual(1,h['version']);self.assertEqual(3,len(h['courses']))
    self.assertTrue(all(c['recognitionStatus']=='approved' for c in h['courses']))
    self.assertNotIn('secret-never-save',str(self.dump()));self.assertNotIn('synthetic-login',str(self.dump()))
    g=self.ok(self.client.get('/api/graduation'));total=next(a for a in g['areas'] if a['areaId']=='total')
    self.assertEqual(4,total['confirmed'])
    points=next(a for a in g['areas'] if a['areaId']=='points');self.assertEqual(850,points['confirmed'])
    rec=self.ok(self.client.get('/api/recommendations'));self.assertFalse(any(c['courseId']=='SYN-HIST-101' for c in rec['courses']))
    career=self.ok(self.client.post('/api/careers',json={'studentId':h['studentId'],'expectedHistoryVersion':1}));self.assertEqual(3,career['inputCounts']['courses'])
    self.assertEqual(saved,self.ok(self.client.get('/api/school-records')))
 def test_scope_token_version_conflict_and_replay(self):
    p=self.preview();other=self.session()
    self.fails(self.apply(p,client=other),409,'SCHOOL_PREVIEW_EXPIRED')
    self.fails(self.apply(p,version=9),409,'VERSION_CONFLICT')
    self.ok(self.apply(p));self.fails(self.apply(p,version=1),409,'SCHOOL_PREVIEW_EXPIRED')
 def test_cancel_discards_preview_and_session_is_required(self):
    self.fails(self.guest().post('/api/school-records/preview',json={'username':'fixture','password':'fixture'}),401,'SESSION_REQUIRED')
    p=self.preview();before=self.dump()
    self.assertEqual(204,self.client.delete('/api/school-records/preview/'+p['token']).status_code)
    self.fails(self.apply(p),409,'SCHOOL_PREVIEW_EXPIRED');self.assertEqual(before,self.dump())
 def test_stale_snapshot_is_not_approved_after_manual_edit(self):
    self.ok(self.apply(self.preview()));h=self.ok(self.client.get('/api/history'))
    courses=[{k:v for k,v in c.items() if k!='recognitionStatus'} for c in h['courses']];courses[0]['credits']=9
    self.ok(self.client.patch('/api/history',json=change(1,courses)))
    self.assertEqual('stale',self.ok(self.client.get('/api/school-records'))['status'])
    self.assertEqual('needs_review',self.ok(self.client.get('/api/history'))['courses'][0]['recognitionStatus'])
 def test_seasonal_manual_history_and_file_values(self):
    from server.history_import import parse_tables
    parsed=parse_tables([([['학기','과목명','과목코드','학점','성적'],['2026 하계','합성','SYN-X',3,'P']],'')])
    # Prefer canonical year-season input, and accept academic year descriptors.
    c={k:v for k,v in course().items() if k!='grade'}
    self.ok(self.client.patch('/api/history',json=change(courses=[c])))
    self.assertEqual('2026-S',self.ok(self.client.get('/api/history'))['courses'][0]['term'])
 def test_realistic_html_parsers_no_identity_and_distinct_points(self):
    html='''<div id="div_print_area"><dl><dt>취득학점</dt><dd>3</dd></dl><dl><dt>평균평점</dt><dd>4.50</dd></dl>
     <div class="card"><div class="card-header">2026 학년도 하계 학기</div><table><tr><th>구분</th><th>교과명</th><th>교과코드</th><th>학점</th><th>성적</th></tr>
     <tr><td>전선</td><td>합성 수업</td><td>SYN-X</td><td>3</td><td>A+</td></tr></table></div></div>'''
    parsed=school_records.parse_grades(html);self.assertEqual('2026-S',parsed['courses'][0]['term']);self.assertEqual(4.5,parsed['summary']['gpa'])
    points=school_records.parse_points('<li><p class="point"><span>2,300</span>점</p><span>전체 누적 포인트</span></li><li><p class="point"><span>850</span>점</p><span>졸업 인정<br>비교과 포인트</span></li>')
    self.assertEqual((2300,850),(points['totalPoints'],points['recognizedPoints']))

 def test_seasonal_retake_credit_is_not_counted_twice(self):
    payload=deepcopy(PAYLOAD);payload['grades']['courses'].append(course(term='2026-1',grade='C+'))
    self.connector.return_value=payload
    self.ok(self.apply(self.preview()))
    g=self.ok(self.client.get('/api/graduation'))
    self.assertEqual(4,next(a for a in g['areas'] if a['areaId']=='total')['confirmed'])

 def test_school_personal_reference_thresholds_do_not_invent_final_graduation(self):
    payload=deepcopy(PAYLOAD);payload['grades']['summary'].update(requiredCredits=130,requiredPoints=800)
    self.connector.return_value=payload;self.ok(self.apply(self.preview()))
    g=self.ok(self.client.get('/api/graduation'))
    area=next(a for a in g['areas'] if a['areaId']=='total')
    self.assertEqual((130,4,126,'credits'),(area['minimum'],area['confirmed'],area['remaining'],area['metric']))
    self.assertEqual(0,next(a for a in g['areas'] if a['areaId']=='points')['remaining'])
    self.assertEqual('needs_review',g['status'])

 def test_blank_grade_is_registered_only_in_the_newest_terms(self):
    row='<tr><td>전선</td><td>합성 {0}</td><td>{0}</td><td>3</td><td>{1}</td></tr>'
    def page(*terms):
        cards=''.join('<div class="card"><div class="card-header">'+name+'</div><table><tr><th>구분</th><th>교과명</th><th>교과코드</th><th>학점</th><th>성적</th></tr>'
                      +''.join(row.format(*r) for r in rows)+'</table></div>' for name,rows in terms)
        return '<div id="div_print_area"><dl><dt>취득학점</dt><dd>3</dd></dl><dl><dt>평균평점</dt><dd>4.50</dd></dl>'+cards+'</div>'
    parsed=school_records.parse_grades(page(('2026 학년도 하계 학기',[('SYN-A','A+')]),('2026 학년도 2 학기',[('SYN-B',''),('SYN-C','B0')]),('2026 학년도 동계 학기',[('SYN-D','')])))
    self.assertEqual({'SYN-A':'completed','SYN-B':'registered','SYN-C':'completed','SYN-D':'registered'},{c['courseCode']:c['status'] for c in parsed['courses']})
    self.assertIsNone(next(c for c in parsed['courses'] if c['courseCode']=='SYN-B')['grade'])
    from server.errors import ApiError
    with self.assertRaises(ApiError) as old:
        school_records.parse_grades(page(('2026 학년도 1 학기',[('SYN-B','')]),('2026 학년도 2 학기',[('SYN-C','B0')])))
    self.assertEqual('SCHOOL_ROW_REVIEW',old.exception.code)

 def test_new_account_imports_school_courses_and_never_stores_credentials(self):
    payload=deepcopy(PAYLOAD);payload['grades']['courses'].append(course('SYN-NOW','2026-2',None,3,'registered'))
    self.connector.return_value=payload
    client=self.guest()
    created=self.ok(client.post('/api/auth/register',json={'username':'signup-school','password':'app-only-password','year':1,'collegeId':'IT공과대학','trackNames':[]}),201)
    before=self.dump();preview=self.preview(client);self.assertEqual(before,self.dump())
    self.ok(self.apply(preview,client=client))
    saved=self.ok(client.get('/api/history'));self.assertEqual(created['student']['studentId'],saved['studentId'])
    self.assertEqual({'SYN-HIST-101':'completed','SYN-FAIL':'failed','SYN-PASS':'completed','SYN-NOW':'registered'},{c['courseCode']:c['status'] for c in saved['courses']})
    self.assertEqual(4,self.ok(client.get('/api/school-records'))['grades']['summary']['earnedCredits'])
    self.assertFalse(any(c['courseId']=='SYN-NOW' for c in self.ok(client.get('/api/recommendations'))['courses']))
    for secret in ('secret-never-save','synthetic-login'):self.assertNotIn(secret,str(self.dump()))

 def test_term_summaries_are_only_what_the_school_printed_and_awards_keep_points(self):
    dl=lambda k,v:'<dl><dt>'+k+'</dt><dd>'+v+'</dd></dl>'
    table='<table><tr><th>구분</th><th>교과명</th><th>교과코드</th><th>학점</th><th>성적</th></tr><tr><td>전선</td><td>합성</td><td>SYN-X</td><td>3</td><td>A+</td></tr></table>'
    card=lambda name,extra:'<div class="card"><div class="card-header">'+name+'</div>'+extra+table+'</div>'
    parsed=school_records.parse_grades('<div id="div_print_area">'+dl('취득학점','6')+dl('평균평점','4.10')+card('2025 학년도 1 학기',dl('취득학점','3')+dl('평균평점','3.70'))+card('2025 학년도 2 학기','')+'</div>')
    self.assertEqual({'earnedCredits':6,'gpa':4.1},parsed['summary'])
    self.assertEqual({'2025-1':{'earnedCredits':3,'gpa':3.7}},parsed['termSummaries'])
    row='<li class="tbody"><span class="title"><a href="/ko/program/all/view/7">합성 특강</a></span><span class="change">+50</span><time datetime="2026-05-20T00:00:00"></time></li>'
    page='<ul data-context="point">'+row+'</ul><li><p class="point"><span>50</span>점</p>전체 누적 포인트</li><li><p class="point"><span>50</span>점</p>졸업 인정 포인트</li>'
    points=school_records.fetch_points(lambda path:page)
    self.assertEqual([{'title':'합성 특강','url':school_records.POINTS+'/ko/program/all/view/7','points':50,'date':'2026-05-20'}],points['awards'])
    self.assertEqual(1,len(points['activities']))

 def test_latest_term_comes_from_the_term_page_when_the_cumulative_page_lags(self):
    """누적 화면이 2026-2를 아직 싣지 않았으면 학기별 화면에서 그 학기만 채운다(합성 HTML)."""
    dl=lambda k,v:'<dl><dt>'+k+'</dt><dd>'+v+'</dd></dl>'
    head='<tr><th>구분</th><th>교과명</th><th>교과코드</th><th>학점</th><th>성적</th></tr>'
    def cumulative(extra=''):
        return ('<div id="div_print_area">'+dl('취득학점','3')+dl('평균평점','4.50')
                +'<div class="card"><div class="card-header">2026 학년도 1 학기</div><table>'+head+'<tr><td>전선</td><td>합성 옛 수업</td><td>SYN-OLD</td><td>3</td><td>A+</td></tr></table></div>'+extra+'</div>')
    blank='<div class="card"><div class="card-header">2026 학년도 2 학기</div><table>'+head+'<tr><td>선필교</td><td>합성 새 수업</td><td>SYN-NEW</td><td>3</td><td></td></tr></table></div>'
    totals=lambda name,*v:'<table><tr><td align="left">'+name+'</td></tr><tr>'+''.join('<td align="center">'+x+'</td>' for x in v)+'</tr></table>'
    rows=lambda *r:'<table><tr><td>이수구분</td><td>코드</td><td>교과명</td><td>학점</td><td>성적</td></tr>'+''.join('<tr>'+''.join('<td>'+c+'</td>' for c in x)+'</tr>' for x in r)+'</table>'
    page=('<html><body><font><center>'+totals('2026 학년도 1 학기','3','3','13.5','4.50','99')+rows(('전선','SYN-OLD','합성 옛 수업','3','?'))
          +totals('2026 학년도 2 학기','6','6','21','3.50','80')+rows(('선필교','SYN-NEW','합성 새 수업','3','B+'),('일선','SYN-FREE','합성 자유 수업','3','B+'))+'</center></font></body></html>')
    asked=[]
    def get(path):asked.append(path);return page
    for extra in ('',blank):
        grades=school_records.add_latest(school_records.parse_grades(cumulative(extra)),get)
        self.assertEqual({'term':'2026-2','status':'graded','graded':2,'total':2,'source':'semester','assumed':False},grades['latest'])
        self.assertEqual({'SYN-OLD':'A+','SYN-NEW':'B+','SYN-FREE':'B+'},{c['courseCode']:c['grade'] for c in grades['courses']})
        self.assertEqual(['liberal_distribution','free_elective'],[c['category'] for c in grades['courses'][1:]])
        self.assertEqual('2026-2',grades['summaryExcludes'])
        self.assertEqual({'term':'2026-2','earnedCredits':9,'gpa':3.83},grades['combined'])  # (4.5+3.5+3.5)×3 ÷ 9, 둘째 자리 아래 버림
        self.assertEqual(3,grades['summary']['earnedCredits'])  # 학교 누적 값은 고쳐 쓰지 않는다
    self.assertEqual([school_term.MENU,school_term.NOW_PAGE[1]]*2,asked)

 def test_combined_totals_leave_the_average_blank_when_it_cannot_be_trusted(self):
    old=[course('SYN-A','2026-1','A+'),course('SYN-B','2026-1','P',1),course('SYN-C','2026-1','F',3,'failed')]
    new=[course('SYN-D','2026-2','B0'),course('SYN-E','2026-2','NP',2,'failed'),course('SYN-F','2026-2',None,3,'registered')]
    grades=lambda *courses,gpa=2.25:{'courses':[*old,*courses],'summary':{'earnedCredits':4.0,'attemptedCredits':7.0,'gpa':gpa}}
    self.assertEqual({'term':'2026-2','earnedCredits':7,'attemptedCredits':12,'gpa':2.5},school_records.with_latest(grades(*new),'2026-2'))
    self.assertIsNone(school_records.with_latest(grades(*new,gpa=3.0),'2026-2')['gpa'])  # 같은 산식이 학교 값과 다르다
    again=school_records.with_latest(grades(course('SYN-A','2026-2','B0'),course('SYN-C','2026-2','A0')),'2026-2')
    self.assertEqual((7,None),(again['earnedCredits'],again['gpa']))  # 재수강: 이미 취득한 학점은 더하지 않는다
    self.assertIsNone(school_records.average([course(grade='P')]));self.assertIsNone(school_records.average([course(grade='수')]))

 def test_graduation_total_adds_the_term_missing_from_the_cumulative_page(self):
    payload=deepcopy(PAYLOAD);payload['grades']['summary']['requiredCredits']=130
    payload['grades']['courses'].append(course('SYN-NOW','2026-2','A0'))
    payload['grades']['summaryExcludes']='2026-2'  # combined 없이 저장한 예전 자료도 볼 때 더한다
    self.connector.return_value=payload;self.assertEqual(7,self.ok(self.apply(self.preview()))['grades']['combined']['earnedCredits'])
    area=next(a for a in self.ok(self.client.get('/api/graduation'))['areas'] if a['areaId']=='total')
    self.assertEqual((130,7,123),(area['minimum'],area['confirmed'],area['remaining']));self.assertIn('2026-2 취득 학점을 더했습니다',area['reason'])
    self.assertEqual(4,self.ok(self.client.get('/api/school-records'))['grades']['summary']['earnedCredits'])

 def test_term_page_failure_never_loses_the_cumulative_grades(self):
    html='<div id="div_print_area"><dl><dt>취득학점</dt><dd>3</dd></dl><dl><dt>평균평점</dt><dd>4.50</dd></dl><div class="card"><div class="card-header">{0}</div><table><tr><th>구분</th><th>교과명</th><th>교과코드</th><th>학점</th><th>성적</th></tr><tr><td>전선</td><td>합성</td><td>SYN-X</td><td>3</td><td>A+</td></tr></table></div></div>'
    def broken(path):raise OSError('down')
    old=school_records.add_latest(school_records.parse_grades(html.format('2026 학년도 1 학기')),broken)
    self.assertEqual(('missing','cumulative',1),(old['latest']['status'],old['latest']['source'],len(old['courses'])));self.assertNotIn('summaryExcludes',old)
    self.assertIn('학교 메뉴 · 열리지 않음',old['latest']['checked'])
    self.assertEqual('missing',school_records.add_latest(school_records.parse_grades(html.format('2026 학년도 1 학기')),lambda path:'<p>오류</p>')['latest']['status'])
    current=school_records.add_latest(school_records.parse_grades(html.format('2026 학년도 2 학기')),broken)  # 이미 있으면 다시 묻지 않는다
    self.assertEqual({'term':'2026-2','status':'graded','graded':1,'total':1,'source':'cumulative'},current['latest'])

 def test_term_page_keeps_category_and_track_from_the_cumulative_page(self):
    head='<tr><th>구분</th><th>교과명</th><th>교과코드</th><th>학점</th><th>성적</th><th>트랙</th></tr>'
    cumulative=('<div id="div_print_area"><dl><dt>취득학점</dt><dd>0</dd></dl><dl><dt>평균평점</dt><dd>0</dd></dl><div class="card"><div class="card-header">2026 학년도 2 학기</div><table>'
                +head+'<tr><td>전선</td><td>합성</td><td>SYN-X</td><td>3</td><td></td><td>제2트랙</td></tr></table></div></div>')
    page='<h3>2026 학년도 2 학기</h3><table><tr><td>과목코드</td><td>과목명</td><td>학점</td><td>성적</td></tr><tr><td>SYN-X</td><td>합성</td><td>3</td><td>A0</td></tr></table>'
    menu='<a href="/jsp_21/student/grade/synthetic_now.jsp">성적조회(현학기) 및 이의신청</a>'
    grades=school_records.add_latest(school_records.parse_grades(cumulative),lambda path:menu if path==school_term.MENU else page)
    self.assertEqual([('SYN-X','A0','major_elective',2)],[(c['courseCode'],c['grade'],c['category'],c['trackSlot']) for c in grades['courses']])
