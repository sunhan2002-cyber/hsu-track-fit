from tests.server.support import ServerCase
from server import recommendations

class AccountTests(ServerCase):
    def register(self,client,name='student1'):
        return self.ok(client.post('/api/auth/register',json={'username':name,'password':'fixture-password-123','cohortYear':2024,'year':3,'collegeId':'IT공과대학','trackNames':['모바일소프트웨어트랙','빅데이터트랙']}),201)

    def test_register_logout_login_keeps_owned_data_and_rotates_session(self):
        c=self.guest(); info=self.register(c); sid=info['student']['studentId']
        self.assertFalse(info['student']['isSynthetic']); self.assertEqual('V021',info['student']['primaryTrackCode'])
        self.assertEqual([],self.ok(c.get('/api/roadmaps')))
        self.ok(c.patch('/api/history',json={'expectedVersion':0,'goal':'정치','interests':['정책'],'courses':[],'activities':[]}))
        old=c.cookies['trackfit_session']
        self.ok(c.post('/api/auth/logout',json={}),204)
        self.fails(c.get('/api/history'),401,'SESSION_REQUIRED')
        self.fails(c.post('/api/auth/login',json={'username':'student1','password':'wrong'}),401,'INVALID_CREDENTIALS')
        self.ok(c.post('/api/auth/login',json={'username':'STUDENT1','password':'fixture-password-123'}))
        self.assertNotEqual(old,c.cookies['trackfit_session'])
        self.assertEqual('정치',self.ok(c.get('/api/history'))['goal'])
        self.assertEqual(sid,self.ok(c.get('/api/students/me'))['studentId'])
        self.shutdown();self.boot()
        self.assertEqual('정치',self.ok(c.get('/api/history'))['goal'])

    def test_account_isolation_profile_not_public_and_demo_cannot_impersonate(self):
        a,b=self.guest(),self.guest();p=self.register(a);q=self.register(b,'student2')
        plan=self.ok(a.post('/api/roadmaps',json={'items':[]}),201)
        self.fails(b.get('/api/roadmaps/'+plan['roadmapId']),404,'ROADMAP_NOT_FOUND')
        self.assertNotIn(p['student']['studentId'],[x['studentId'] for x in self.ok(b.get('/api/demo/students'))])
        self.fails(b.post('/api/demo/sessions',json={'studentId':p['student']['studentId']}),403,'DEMO_ONLY')
        self.fails(a.put('/api/demo/sessions/current',json={'studentId':'SYN-STU-01'}),403,'DEMO_ONLY')
        hashes=self.sql('SELECT password_hash FROM accounts')
        self.assertTrue(all(x['password_hash'].startswith('scrypt$') and 'fixture-password' not in x['password_hash'] for x in hashes))

    def test_validation_duplicate_origin_and_throttle(self):
        c=self.guest();self.register(c)
        self.fails(c.post('/api/auth/register',json={'username':'student1','password':'another-password','year':1,'collegeId':'IT공과대학'}),409,'USERNAME_TAKEN')
        self.fails(c.post('/api/auth/register',json={'username':'other','password':'short'}),400,'INVALID_INPUT')
        self.fails(c.post('/api/auth/login',headers={'Origin':'https://other.example'},json={'username':'student1','password':'fixture-password-123'}),403,'ORIGIN_NOT_ALLOWED')
        for i in range(18):
            self.fails(c.post('/api/auth/login',json={'username':'student1','password':'wrong'}),401,'INVALID_CREDENTIALS')
        self.fails(c.post('/api/auth/login',json={'username':'student1','password':'wrong'}),429,'AUTH_RATE_LIMIT')

    def test_saved_political_context_transmitted_and_unknown_history_warning(self):
        c=self.session()
        self.ok(c.patch('/api/history',json={'expectedVersion':0,'goal':'정치','interests':['정책'],'courses':[],'activities':[]}))
        rec=self.ok(c.get('/api/recommendations'))
        self.assertEqual('정치',rec['careerContext']['goal']);self.assertEqual(['정책'],rec['careerContext']['interests'])
        self.assertIn('이수 내역이 없어',rec['historyNotice'])

    def test_course_exclusion_by_normalized_title_and_code_preserves_failed_retake(self):
        courses={'GEN1':{'title':'사고와 표현','offerings':[{'term':'2026-2'}]},'GEN2':{'title':'기술과 사회','offerings':[{'term':'2026-2'}]}}
        mine={'courses':[{'courseCode':'old1','title':'사고와표현','status':'completed'}]}
        self.assertEqual(['GEN2'],list(recommendations._choices(courses,None,mine)))
        mine['courses'][0]['status']='failed'
        self.assertEqual(2,len(recommendations._choices(courses,None,mine)))


    def test_first_year_requires_college_and_tracks_are_empty(self):
        c=self.guest()
        self.fails(c.post('/api/auth/register',json={'username':'firstyear','password':'fixture-pass-123','year':1}),400,'INVALID_INPUT')
        found=self.ok(c.post('/api/auth/register',json={'username':'firstyear','password':'fixture-pass-123','year':1,'collegeId':'IT공과대학'}),201)['student']
        self.assertEqual([],found['trackNames']);self.assertEqual([],found['trackIds']);self.assertIsNone(found['primaryTrackCode'])

    def test_upper_year_requires_distinct_names_not_codes(self):
        c=self.guest();base={'username':'upperyear','password':'fixture-pass-123','year':3,'collegeId':'IT공과대학'}
        for names in [[],['모바일소프트웨어트랙'],['모바일소프트웨어트랙','모바일소프트웨어트랙']]:
            self.fails(c.post('/api/auth/register',json={**base,'trackNames':names}),400,'INVALID_INPUT')
        self.fails(c.post('/api/auth/register',json={**base,'trackNames':['V021','V022']}),400,'TRACK_NAME_REQUIRED')
        found=self.ok(c.post('/api/auth/register',json={**base,'trackNames':['모바일소프트웨어트랙','빅데이터트랙']}),201)['student']
        self.assertEqual(['V021','V022'],found['trackIds']);self.assertEqual('모바일소프트웨어트랙',found['trackNames'][0])

    def test_unmapped_track_name_keeps_self_report_without_inventing_code(self):
        c=self.guest();found=self.ok(c.post('/api/auth/register',json={'username':'customtrack','password':'fixture-pass-123','year':2,'collegeId':'창의융합대학','trackNames':['나의 승인 설계전공','빅데이터트랙']}),201)['student']
        self.assertEqual('needs_review',found['trackMappingStatus']);self.assertIsNone(found['primaryTrackCode']);self.assertEqual('V022',found['secondaryTrackCode'])
