import json
import threading
from copy import deepcopy
from unittest.mock import patch
from server import careers,db,ledger
from tests.server.support import ServerCase
from tests.server.fakes import fake_careers

class CareerTests(ServerCase):
 def setUp(self):
    self.calls=[]
    self.career_call=lambda p:(self.calls.append(p) or fake_careers(p))
    super().setUp();self.client=self.session()

 def restart(self):
    cookie=self.client.cookies['trackfit_session'];self.shutdown();self.boot();self.client=self.guest();self.client.cookies.set('trackfit_session',cookie)

 def save(self,goal='정치',interests=None,courses=None,activities=None):
    now=self.ok(self.client.get('/api/history'))
    return self.ok(self.client.patch('/api/history',json={'expectedVersion':now['version'],'goal':goal,'interests':interests or [],'courses':courses or [],'activities':activities or []}))

 def request(self,client=None,version=None):
    c=client or self.client;h=self.ok(c.get('/api/history'))
    return c.post('/api/careers',json={'studentId':h['studentId'],'expectedHistoryVersion':h['version'] if version is None else version})

 def test_explicit_only_cache_reuse_and_evidence_and_restart(self):
    self.save()
    self.assertEqual('not_generated',self.ok(self.client.get('/api/careers'))['status']);self.assertEqual([],self.calls)
    first=self.ok(self.request());self.assertFalse(first['cached']);self.assertEqual('정책 분석·연구',first['careers'][0]['title'])
    self.assertEqual('정치',first['sources'][0]['text']);self.assertEqual(['F1'],first['careers'][0]['evidenceIds'])
    again=self.ok(self.request());self.assertTrue(again['cached']);self.assertEqual(1,len(self.calls))
    self.assertEqual('settled',self.sql('SELECT status FROM ai_ledger')[0]['status'])
    self.restart();self.assertEqual('ready',self.ok(self.client.get('/api/careers'))['status']);self.assertEqual(1,len(self.calls))

 def test_changed_inputs_invalidate_and_unknown_career_not_restricted(self):
    self.save();self.ok(self.request());self.save(goal='항해사')
    self.assertEqual('not_generated',self.ok(self.client.get('/api/careers'))['status'])
    self.assertEqual('항해 안전 분석가',self.ok(self.request())['careers'][0]['title']);self.assertEqual(2,len(self.calls))

 def test_same_semantics_new_version_no_new_cost_and_other_owner_isolated(self):
    self.save();self.ok(self.request());self.save()
    self.assertTrue(self.ok(self.request())['cached']);self.assertEqual(1,len(self.calls))
    other=self.session();self.assertEqual('needs_input',self.ok(other.get('/api/careers'))['status'])
    h=self.ok(other.get('/api/history'));self.ok(other.patch('/api/history',json={'expectedVersion':0,'goal':'정치','interests':[],'courses':[],'activities':[]}))
    self.assertFalse(self.ok(self.request(other))['cached']);self.assertEqual(2,len(self.calls))

 def test_empty_and_stale_never_call_model(self):
    self.fails(self.request(),400,'CAREER_INPUT_REQUIRED');self.save()
    self.fails(self.request(version=0),409,'HISTORY_CHANGED');self.assertEqual([],self.calls)

 def test_invalid_evidence_is_not_displayed_and_charge_is_settled(self):
    self.save()
    def invalid(p):
        r=fake_careers(p);d=json.loads(r['text']);d['careers'][0]['evidenceIds']=['F999'];r['text']=json.dumps(d);return r
    self.career_call=invalid;self.restart()
    self.fails(self.request(),503,'CAREER_INVALID_EVIDENCE')
    found=self.ok(self.client.get('/api/careers'));self.assertEqual(('failed',[]),(found['status'],found['careers']))
    self.assertEqual('settled',self.sql('SELECT status FROM ai_ledger')[0]['status'])
    self.fails(self.request(),429,'CAREER_RETRY_LATER')

 def test_unknown_usage_stops_new_spend_and_no_fallback_jobs(self):
    self.save();self.career_call=lambda p:{**fake_careers(p),'usage':{}};self.restart()
    self.fails(self.request(),503,'AI_LEDGER_REVIEW_REQUIRED')
    self.assertEqual('review',self.sql('SELECT status FROM ai_ledger')[0]['status'])
    self.assertEqual([],self.ok(self.client.get('/api/careers'))['careers'])

 def test_timeout_retains_budget_and_never_auto_retries(self):
    self.save()
    def timeout(p):self.calls.append(p);raise TimeoutError()
    self.career_call=timeout;self.restart()
    self.fails(self.request(),503,'CAREER_GENERATION_FAILED');self.assertEqual(1,len(self.calls))
    self.client.get('/api/careers');self.client.get('/api/careers');self.assertEqual(1,len(self.calls))
    self.assertEqual('retained',self.sql('SELECT status FROM ai_ledger')[0]['status'])

 def test_budget_blocked_before_model_and_duplicate_inflight(self):
    self.save()
    with db.opened(self.settings.db_path) as conn,db.transaction(conn):
        ledger.reserve(conn,self.settings.policy,'pending','owner',self.clock())
    self.fails(self.request(),409,'AI_BUSY');self.assertEqual([],self.calls)

 def test_history_change_during_call_never_returns_old_advice(self):
    self.save()
    def change(p):self.save(goal='항해사');return fake_careers(p)
    self.career_call=change;self.restart()
    self.fails(self.request(),409,'HISTORY_CHANGED')
    self.assertEqual('not_generated',self.ok(self.client.get('/api/careers'))['status'])

 def test_compaction_is_bounded_has_both_inputs_and_redacts_contacts(self):
    mine={'goal':'정치 상담 010-1234-5678 name@example.com','interests':['정책']*30,
     'courses':[{'title':'정책 글쓰기'+str(i),'term':'2026-1','status':'completed'} for i in range(300)],
     'activities':[{'title':'정책 동아리'+str(i),'summary':'정책 탐색'*100,'skill':'research','level':'needs-practice'} for i in range(100)]}
    facts,counts,full=careers.compact(mine)
    self.assertLessEqual(len(json.dumps({'facts':facts},ensure_ascii=False).encode()),careers.MAX_INPUT_BYTES)
    self.assertTrue({'goal','interest','course','activity'}<=set(x['kind'] for x in facts))
    self.assertNotIn('010-1234-5678',json.dumps(facts));self.assertNotIn('name@example.com',json.dumps(facts))
    self.assertEqual(300,counts['courses']);self.assertEqual(100,counts['activities'])

 def test_provider_boundary_one_call_store_false_and_usage_normalized(self):
    from server.career_model import create_call
    from io import BytesIO
    provider={'status':'completed','model':self.settings.policy['openai']['model'],'id':'test-response','usage':{'input_tokens':900,'output_tokens':200},'output':[{'type':'message','content':[{'type':'output_text','text':'{"careers":[]}'}]}]}
    with patch('server.career_model.urlopen',return_value=BytesIO(json.dumps(provider).encode())) as http:
        result=create_call(self.settings.policy)({'facts':[{'id':'F1','kind':'goal','text':'정치'}]})
    sent=json.loads(http.call_args.args[0].data)
    self.assertEqual(1,http.call_count);self.assertFalse(sent['store']);self.assertEqual({'effort':'none'},sent['reasoning']);self.assertEqual(1600,sent['max_output_tokens'])
    self.assertNotIn('fixture',sent['input']);self.assertEqual({'inputTokens':900,'outputTokens':200},result['usage'])

 def test_duplicate_inflight_does_not_call_model_twice(self):
    self.save();called=[]
    def nested(p):
        called.append(1);self.fails(self.request(),409,'CAREER_RUNNING');return fake_careers(p)
    self.career_call=nested;self.restart();self.ok(self.request());self.assertEqual(1,len(called))

 def test_budget_limit_prevents_call(self):
    self.save();self.settings.policy['budget']['dailyUsd']=0
    self.fails(self.request(),429,'AI_BUDGET_EXCEEDED');self.assertEqual([],self.calls)

 def test_restart_recovers_interrupted_career_without_model_retry(self):
    self.save()
    from server import sessions
    with db.opened(self.settings.db_path) as conn:
        scope=sessions.resolve(conn,self.client.cookies['trackfit_session'],self.clock())
        key=careers.context(conn,scope,self.settings.policy)[3]
        with db.transaction(conn):
            ledger.reserve(conn,self.settings.policy,'interrupted',scope.owner_id,self.clock())
            conn.execute("INSERT INTO career_cache VALUES (?,?,?,'running','interrupted',NULL,NULL,?)",(scope.owner_id,scope.student_id,key,db.iso(self.clock())))
    self.restart();self.assertEqual('failed',self.ok(self.client.get('/api/careers'))['status']);self.assertEqual([],self.calls)
    self.assertEqual('retained',self.sql("SELECT status FROM ai_ledger WHERE job_id='interrupted'")[0]['status'])
