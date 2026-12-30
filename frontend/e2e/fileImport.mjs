/** School-format synthetic files through the real parser, API, SQLite and browser. No paid AI. */
import {fileURLToPath} from 'node:url';
export async function fileImportScenarios({browser,base,step,group,expect,api}) {
 await group('엑셀·PDF 이력 가져오기',async()=>{
  const ctx=await browser.newContext({viewport:{width:1280,height:900}}),page=await ctx.newPage();page.setDefaultTimeout(35000);
  try {
   await api(ctx,'POST','/api/auth/register',{username:'import-e2e-'+Date.now(),password:'synthetic-password-123',year:1,collegeId:'IT공과대학'},201);
   let studentId;
   await step(page,'FILE-IMPORT-XLSX-PDF-PREVIEW','학교 형식 엑셀·PDF는 변환 없이 미리보기하고 취소하면 저장하지 않는다',async()=>{
    const before=await api(ctx,'GET','/api/history');studentId=before.studentId;
    await page.goto(base+'/history');
    for(const suffix of ['xlsx','xls','pdf']) {
     await page.getByLabel('이력 파일 (엑셀·PDF·CSV)',{exact:true}).setInputFiles(fileURLToPath(new URL('../../fixtures/history-import/synthetic-transcript.'+suffix,import.meta.url)));
     await page.getByTestId('csv-preview').waitFor();expect((await page.getByTestId('csv-summary').innerText()).includes('전체 2행'),'두 과목을 읽지 못했습니다.');
     expect(JSON.stringify(await api(ctx,'GET','/api/history'))===JSON.stringify(before),'미리보기에서 이력이 저장됐습니다.');
     await page.getByRole('button',{name:'가져오기 취소',exact:true}).click();
    }
    return {formats:['xlsx','xls','pdf'],savedBeforeConfirmation:false};
   });
   await step(page,'FILE-IMPORT-SAVE-RESTORE','선택 적용 후에도 저장 전에는 DB가 그대로이며 확인 저장·새로고침·중복 검사가 된다',async()=>{
    await page.getByLabel('이력 파일 (엑셀·PDF·CSV)',{exact:true}).setInputFiles(fileURLToPath(new URL('../../fixtures/history-import/synthetic-transcript.pdf',import.meta.url)));
    await page.getByRole('button',{name:'고른 2행을 편집본에 넣기',exact:true}).click();expect((await api(ctx,'GET','/api/history')).courses.length===0,'편집본 적용만으로 저장됐습니다.');
    await page.getByRole('button',{name:'변경 확인',exact:true}).click();await page.getByRole('button',{name:'확인하고 저장',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('[data-testid=history]')?.dataset.version==='1');await page.reload();
    const saved=await api(ctx,'GET','/api/history');expect(saved.courses.length===2&&saved.courses.some(c=>c.status==='failed'),'F 과목 또는 저장 복원이 틀립니다.');
    expect(saved.courses.every(c=>c.recognitionStatus==='needs_review'),'학생 업로드가 승인 원장으로 바뀌었습니다.');
    await page.getByLabel('이력 파일 (엑셀·PDF·CSV)',{exact:true}).setInputFiles(fileURLToPath(new URL('../../fixtures/history-import/synthetic-transcript.pdf',import.meta.url)));
    await page.getByTestId('csv-preview').waitFor();expect((await page.getByTestId('csv-summary').innerText()).includes('가져올 것 없음 2행'),'중복 과목을 다시 추가합니다.');
    await page.getByRole('button',{name:'가져오기 취소',exact:true}).click();
    const career=await api(ctx,'POST','/api/careers',{studentId,expectedHistoryVersion:1});expect(career.status==='ready'&&career.inputCounts.courses===2,'진로 추천이 업로드 이력을 받지 못했습니다.');
    const recommendations=await api(ctx,'GET','/api/recommendations');expect(recommendations.basis.historyVersion===1,'교과 추천 이력 버전이 다릅니다.');
    return {restoredCourses:2,failedRemainsFailed:true,duplicatesExcluded:true,careerModel:'explicit fake'};
   });
  } finally {await ctx.close();}
 });
}
