import {chromium} from '../frontend/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const base='http://127.0.0.1:8767';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
  const ctx=await browser.newContext();
  const p=await ctx.newPage(); p.setDefaultTimeout(20000);
  await p.goto(base+'/');
  await p.locator('input[type="radio"][value="SYN-STU-01"]').check();
  await p.getByRole('button',{name:'이 학생으로 시작',exact:true}).click();
  await p.getByTestId('student-profile').waitFor();
  await p.goto(base+'/documents');
  const form=p.getByRole('form',{name:'PDF 올리기'});
  await form.getByRole('combobox',{name:'과목',exact:true}).selectOption('SYN-COURSE-01');
  await form.getByLabel('PDF 파일',{exact:true}).setInputFiles({name:'FAILURE-testing.pdf',mimeType:'application/pdf',buffer:fs.readFileSync('fixtures/week-01/pdf/testing.pdf')});
  await form.getByRole('button',{name:'올리기',exact:true}).click();
  for(let n=0;n<100;n++){
    const docs=await (await ctx.request.get(base+'/api/documents')).json();
    if(docs.some(d=>d.filename==='FAILURE-testing.pdf'&&d.status==='ready'))break;
    if(n===99)throw Error('extraction did not finish');
    await new Promise(r=>setTimeout(r,200));
  }
  await p.reload();
  await p.getByRole('button',{name:'FAILURE-testing.pdf 본문 보기·문항 만들기'}).click();
  await p.getByTestId('document-panel').getByRole('checkbox').first().check();
  await p.getByRole('button',{name:/고른 1쪽으로 문항 만들기 요청/}).click();
  await p.getByTestId('generation-requested').waitFor();
  const href=await p.getByRole('link',{name:'문항 검수 화면',exact:true}).getAttribute('href');
  const params=new URL(href,base).searchParams;
  let injected=0;
  await p.route('**/api/jobs/*',async route=>{ if(injected++===0)await route.abort('failed');else await route.continue(); });
  await p.getByRole('link',{name:'문항 검수 화면',exact:true}).click();
  await p.getByText('NETWORK_ERROR',{exact:true}).waitFor();
  await p.getByRole('button',{name:'다시 불러오기',exact:true}).click();
  await p.getByText(/문항 생성에 실패했습니다.*MODEL_RATE_LIMIT/).waitFor();
  const documentId=params.get('documentId');
  const response=await ctx.request.get(base+'/api/documents/'+documentId+'/quests');
  const quests=await response.json();
  if(!response.ok()||!Array.isArray(quests)||quests.length!==0)throw Error('failed generation saved questions');
  if(await p.getByRole('button',{name:'생성 문항 목록 갱신',exact:true}).count())throw Error('success button visible after failure');
  console.log(JSON.stringify({pass:true,upload:'real PDF via browser',firstRead:'NETWORK_ERROR',retry:'same job',final:'MODEL_RATE_LIMIT',quests:0,successButton:0,realOpenAiCalled:false,documentId,jobId:params.get('jobId')},null,2));
  await p.screenshot({path:'tmp/three-failure-ui.png',fullPage:true});
} finally { await browser.close(); }
