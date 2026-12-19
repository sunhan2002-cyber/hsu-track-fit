/** Explicit, bounded paid verification. No fake model, no API-key/cookie output. */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {spawn,execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {chromium} from '../../frontend/node_modules/playwright-core/index.mjs';

const {values:args}=parseArgs({options:{'allow-live-openai':{type:'boolean',default:false},python:{type:'string'},chrome:{type:'string'},out:{type:'string'},fixtures:{type:'string'}}});
if(!args['allow-live-openai']||!process.env.OPENAI_API_KEY)throw Error('Explicit live-call flag and server key environment required.');
const root=process.cwd();
const python=args.python??'python';
const out=path.resolve(args.out??'tmp/live-week1');
fs.mkdirSync(out,{recursive:true});
if(fs.existsSync(path.join(out,'generation-started.json')))throw Error('Previous live attempt exists. Inspect it; never automatically repeat paid calls.');
const data=path.join(out,'private-data');
fs.mkdirSync(data,{recursive:true});
const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const env={...process.env,PYTHONPATH:root,PYTHONUTF8:'1',TRACKFIT_DATA_DIR:data,TRACKFIT_FRONTEND_DIST:path.join(root,'frontend/dist'),TRACKFIT_COOKIE_SECURE:'false',TRACKFIT_COMMIT_SHA:sha};
execFileSync(python,['-m','server.seed'],{env,stdio:'ignore'});
const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const base='http://127.0.0.1:'+port;
const selectedFixtures=(args.fixtures??'structures.pdf,testing.pdf').split(',');
checkFixtures();
function checkFixtures(){if(!selectedFixtures.length||new Set(selectedFixtures).size!==selectedFixtures.length||selectedFixtures.some(f=>!['structures.pdf','testing.pdf'].includes(f)))throw Error('Only distinct synthetic fixture PDFs are permitted');}
let server,browser,log;
const report={sha,realOpenAiCalled:false,maximumGenerationRequests:2,startedAt:new Date().toISOString(),checks:[],documents:[],completed:false};
function check(condition,message){if(!condition)throw Error(message);}
async function start(){
 log=fs.openSync(path.join(out,'server.log'),'a');
 server=spawn(python,['-m','uvicorn','server.app:app','--host','127.0.0.1','--port',String(port)],{env,stdio:['ignore',log,log]});
 for(let i=0;i<100;i++){
  try{const response=await fetch(base+'/api/health');if(response.ok){report.health=await response.json();return;}}catch{}
  await new Promise(r=>setTimeout(r,100));
 }
 throw Error('Server failed startup.');
}
async function stop(){
 if(server&&server.exitCode===null&&server.signalCode===null){
  server.kill();
  await Promise.race([new Promise(r=>server.once('exit',r)),new Promise((_,reject)=>setTimeout(()=>reject(Error('Server did not stop')),10000))]);
 }
 if(log!==undefined){fs.closeSync(log);log=undefined;}
}
try{
 await start();
 browser=await chromium.launch({headless:true,...(args.chrome?{executablePath:args.chrome}:{channel:'chrome'})});
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();page.setDefaultTimeout(20000);
 let generationRequests=0;
 await page.route('**/api/documents/*/quests',async route=>{
  if(route.request().method()==='POST'){
   generationRequests++;
   if(generationRequests>2){await route.abort();throw Error('Paid request cap exceeded');}
   report.realOpenAiCalled=true;
   fs.writeFileSync(path.join(out,'generation-started.json'),JSON.stringify({generationRequests,startedAt:new Date().toISOString(),noAutomaticRetries:true}));
  }
  await route.continue();
 });
 async function api(method,endpoint,body,expected=200){
  const r=await context.request.fetch(base+endpoint,{method,...(body===undefined?{}:{data:body})});
  check(r.status()===expected,`${method} ${endpoint}: ${r.status()} expected ${expected}`);return r.json();
 }
 await page.goto(base+'/');
 await page.getByRole('radio',{name:/SYN-STU-01/}).check();
 await page.getByRole('button',{name:'이 학생으로 시작',exact:true}).click();
 await page.getByTestId('student-profile').waitFor();
 await context.storageState({path:path.join(data,'browser-state.json')}); // ignored private data; never publish cookies
 await page.getByRole('link',{name:'로드맵',exact:true}).click();
 await page.getByRole('button',{name:/SYN-COURSE-01.*2027-1 삭제$/}).click();
 await page.getByRole('button',{name:'변경 확인',exact:true}).click();
 await page.getByRole('button',{name:'확인하고 저장',exact:true}).click();
 await page.locator('[data-code="REQUIRED_COURSE_MISSING"]').waitFor();
 report.checks.push('UI roadmap save and required-course warning');
 for(const fixture of selectedFixtures){
  const course=fixture==='structures.pdf'?'SYN-COURSE-01':'SYN-COURSE-02';
  const name='LIVE-'+fixture;
  await page.goto(base+'/documents');
  const form=page.getByRole('form',{name:'PDF 올리기'});
  await form.getByRole('combobox',{name:'과목',exact:true}).selectOption(course);
  await form.getByLabel('PDF 파일',{exact:true}).setInputFiles({name,mimeType:'application/pdf',buffer:fs.readFileSync(path.join(root,'fixtures/week-01/pdf',fixture))});
  await form.getByRole('button',{name:'올리기',exact:true}).click();
  let doc;
  for(let i=0;i<150;i++){
   doc=(await api('GET','/api/documents')).find(d=>d.filename===name);
   if(doc?.status==='ready')break;
   check(doc?.status!=='failed','PDF extraction failed');await new Promise(r=>setTimeout(r,200));
  }
  check(doc?.status==='ready','PDF extraction timed out');
  await page.reload();
  await page.getByRole('button',{name:name+' 본문 보기·문항 만들기'}).click();
  await page.getByTestId('document-panel').getByRole('checkbox').first().check();
  await page.getByRole('button',{name:/고른 1쪽으로 문항 만들기 요청/}).click();
  await page.getByTestId('generation-requested').waitFor();
  const link=page.getByRole('link',{name:'문항 검수 화면',exact:true});
  const params=new URL(await link.getAttribute('href'),base).searchParams;
  const jobId=params.get('jobId');
  await link.click();
  let job;
  for(let i=0;i<170;i++){
   job=await api('GET','/api/jobs/'+jobId);
   if(['succeeded','failed'].includes(job.status))break;
   await new Promise(r=>setTimeout(r,500));
  }
  report.documents.push({fixture,documentId:doc.documentId,jobId,status:job.status,errorCode:job.errorCode});
  check(job.status==='succeeded','Real generation failed: '+job.errorCode);
  await page.getByRole('button',{name:'생성 문항 목록 갱신',exact:true}).click({timeout:10000});
  const quests=await api('GET',`/api/documents/${doc.documentId}/quests`);
  check(quests.length===3,'Expected three real questions');
  report.documents.at(-1).drafts=quests;
  const q=quests[0];
  check(quests.every(q=>q.status==='draft'&&q.validationErrors.length===0&&q.documentId===doc.documentId&&q.courseId===course),'Source or draft validation failed');
  await page.getByRole('combobox',{name:'검수 문항',exact:true}).selectOption(q.questId);
  await page.screenshot({path:path.join(out,fixture+'-review.png'),fullPage:true});
  await page.getByRole('button',{name:'문항 승인',exact:true}).click();
  await page.getByText('문항을 승인했습니다. 풀이에서 확인할 수 있습니다.').waitFor();
  await page.getByRole('button',{name:'풀이',exact:true}).click();
  const correctText=q.options.find(option=>option.optionId===q.correctOptionId).text;
  await page.getByRole('radio',{name:correctText,exact:true}).check();
  await page.getByRole('button',{name:'답안 제출',exact:true}).click();
  await page.getByRole('link',{name:'채점 결과 보기',exact:true}).click();
  await page.getByText('정답입니다.',{exact:true}).waitFor();
  const attempts=await api('GET','/api/attempts');
  check(attempts.some(a=>a.questId===q.questId&&a.documentId===doc.documentId),'Result not saved');
  await page.reload();await page.getByText('정답입니다.',{exact:true}).waitFor();
  report.checks.push(fixture+': actual PDF -> real OpenAI -> review -> UI approval -> click -> saved correct result -> reload');
  await page.screenshot({path:path.join(out,fixture+'-result.png'),fullPage:true});
 }
 const before={roadmaps:await api('GET','/api/roadmaps'),attempts:await api('GET','/api/attempts'),documents:await api('GET','/api/documents')};
 await stop();await start();
 const after={roadmaps:await api('GET','/api/roadmaps'),attempts:await api('GET','/api/attempts'),documents:await api('GET','/api/documents')};
 check(JSON.stringify(before)===JSON.stringify(after),'Data changed after real process restart');
 report.checks.push('Actual process restart restores same session, roadmap, PDFs and attempts');
 const stranger=await browser.newContext();
 await stranger.request.post(base+'/api/demo/sessions',{data:{studentId:'SYN-STU-01'}});
 const blocked=await stranger.request.get(base+'/api/attempts/'+before.attempts[0].attemptId);
 check(blocked.status()===404,'Other owner can read result');await stranger.close();
 report.checks.push('Different owner of same student cannot read saved result');
 check(generationRequests===selectedFixtures.length,'Unexpected generation request count');
 report.generationRequests=generationRequests;
 report.completed=true;
}catch(error){report.failure=String(error.message).slice(0,500);process.exitCode=1;}
finally{
 await browser?.close();await stop();
 const ledgerCode="import sqlite3,json,sys; c=sqlite3.connect(sys.argv[1]); c.row_factory=sqlite3.Row; print(json.dumps([dict(r) for r in c.execute('SELECT status,charged_nano,input_tokens,output_tokens,request_id,model FROM ai_ledger')]))";
 report.ledger=JSON.parse(execFileSync(python,['-c',ledgerCode,path.join(data,'trackfit.sqlite3')],{encoding:'utf8'}));
 report.finishedAt=new Date().toISOString();
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({completed:report.completed,failure:report.failure,checks:report.checks,generationRequests:report.generationRequests,ledger:report.ledger},null,2));
}
