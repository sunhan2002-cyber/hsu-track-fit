from copy import deepcopy
from unittest.mock import patch
from server import school_records,program_catalog,careers
import tests.server.test_school_records as school_support
PAYLOAD=school_support.PAYLOAD
from tests.server.test_history import change
from trackfit_courses.engine import recommend
from tests.week2.test_courses import course

def page(pid=101,delta='+10',pages=1,title='합성 발표 활동'):
    return f'''<div data-context="point"><li class="tbody"><span class="title"><a href="/ko/program/all/view/{pid}">{title}</a></span><span class="change">{delta}</span><time datetime="2026-12-30T10:00:00+09:00"></time></li><div data-role="pagination" data-total="{pages}"></div></div>'''

class SchoolFlowTests(school_support.SchoolTests):
 def test_all_pages_net_cancellation_and_activity_deduplication(self):
    pages=[page(101,'+10',3),page(101,'-10')+page(102,'+20'),page(103,'+30')]
    activities=school_records.point_activities(school_records.net_awards(pages))
    self.assertEqual(2,len(activities));self.assertTrue(all(a['skill'] is None and a['level'] is None for a in activities))
    payload=deepcopy(PAYLOAD);payload['points']['activities']=activities;self.connector.return_value=payload
    self.ok(self.apply(self.preview()));h=self.ok(self.client.get('/api/history'))
    self.assertEqual(2,len(h['activities']));ids=[a['recordId'] for a in h['activities']]
    import time
    with patch("time.monotonic",return_value=time.monotonic()+31):second=self.preview()
    self.ok(self.apply(second,version=1));again=self.ok(self.client.get('/api/history'))
    self.assertEqual(ids,[a['recordId'] for a in again['activities']])
    facts,counts,_=careers.compact(again);self.assertEqual(2,counts['activities']);self.assertTrue(any(f['kind']=='activity' for f in facts))
    self.assertNotIn('_school',h)

 def test_paginated_fetch_visits_every_page(self):
    html='<li><p class="point"><span>100</span></p>전체 누적 포인트</li><li><p class="point"><span>80</span></p>졸업 인정</li>'
    seen=[]
    def get(path):
        seen.append(path);return html+page(int(path[-1]) if path[-1].isdigit() else 1,pages=3)
    result=school_records.fetch_points(get)
    self.assertEqual(['/ko/mypage/point','/ko/mypage/point/2','/ko/mypage/point/3'],seen)
    self.assertEqual(3,len(result['activities']));self.assertTrue(result['historyComplete'])

 def test_completed_programs_and_plans_are_excluded_from_official_catalog(self):
    source={'id':'HSU-ECO-1','title':'합성 자료 조사','organizer':'학교','tags':['research'],'eligibility':'unknown','application':None,
            'source':{'kind':'official','label':'공고','url':school_records.POINTS+'/ko/program/all/view/1','checkedOn':'2026-12-30'}}
    from tempfile import TemporaryDirectory
    from pathlib import Path
    import json
    with TemporaryDirectory() as folder:
        path=Path(folder)/'programs.json';path.write_text(json.dumps({'programs':[source]}),encoding='utf-8')
        with patch.object(program_catalog,'TARGET',path):
            mine={'goal':None,'interests':[],'activities':[{'type':'program','title':'다른 표기','url':source['source']['url']}]}
            self.assertEqual([],list(program_catalog.recommend(mine)))
            mine['activities']=[];self.assertEqual([],list(program_catalog.recommend(mine,[{'title':source['title']}])))
            mine['goal']='자료 조사';ranked=list(program_catalog.recommend(mine));self.assertGreater(ranked[0]['relevanceScore'],0)

 def test_term_words_in_titles_are_not_a_shared_topic(self):
    mine={'goal':None,'interests':[],'activities':[{'type':'contest','title':'2026-1학기 데이터 활용 공모전','url':None}]}
    for p in program_catalog.recommend(mine):
        if '독자칼럼' in p['title'] or 'Dream' in p['title']:self.assertEqual((0,'개인화 근거가 적은 탐색 후보'),(p['relevanceScore'],p['matchReason']))

 def test_failed_course_is_recovery_candidate_and_experience_has_explanation(self):
    h={'courses':[{'courseCode':'B','title':'합성 보완','status':'failed'}],
       'activities':[{'title':'발표 비교과','level':None,'skill':None}]}
    ranked=recommend(student={},history=h,graduation={'areas':[]},courses=[course('A'),course('B',title='합성 보완')],required=[])
    self.assertEqual('B',ranked[0]['courseId']);self.assertIn('미이수',ranked[0]['reason'])
    self.assertIn('참여 활동',ranked[1]['reason']);self.assertIn('단정하지',ranked[1]['reason'])

 def test_withdrawn_award_removed_only_when_imported_record_is_unedited(self):
    activities=school_records.point_activities(school_records.net_awards([page()]));payload=deepcopy(PAYLOAD);payload['points']['activities']=activities
    self.connector.return_value=payload;self.ok(self.apply(self.preview()))
    payload['points']['activities']=[];self.connector.return_value=payload
    import time
    with patch('time.monotonic',return_value=time.monotonic()+31):second=self.preview()
    self.ok(self.apply(second,version=1));self.assertEqual([],self.ok(self.client.get('/api/history'))['activities'])
 def test_decrease_without_minus_sign_does_not_become_a_positive_award(self):
    negative=page().replace('<span class="change">+10</span>','<span class="change"><span class="decrease">10</span></span>')
    self.assertEqual([],school_records.net_awards([page(),negative]))
