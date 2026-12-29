/** Real local API+SQLite+browser account flows. No school credentials or paid AI. */
export async function accountScenarios({browser,base,step,group,expect,api}) {
 await group("개인 계정과 관심 분야", async()=>{
  const ctx=await browser.newContext({viewport:{width:1280,height:900}}), page=await ctx.newPage();page.setDefaultTimeout(15000);
  const username="e2e-user-"+Date.now(),password="fixture-password-123";
  let studentId;
  try {
   await step(page,"ACCOUNT-REGISTER","일반 접속은 로그인·회원가입이며 시연 학생 선택이 없다",async()=>{
    await page.goto(base);await page.getByRole("form",{name:"로그인"}).waitFor();
    expect(await page.getByRole("radio").count()===0,"일반 진입에 시연 학생이 보입니다.");
    await api(ctx,"POST","/api/demo/sessions",{studentId:"SYN-STU-01"},201);await page.reload();await page.getByRole("form",{name:"로그인"}).waitFor();
    expect(await page.getByRole("radio").count()===0,"이전 시연 쿠키가 로그인 화면을 우회했습니다.");
    await page.getByRole("button",{name:"회원가입",exact:true}).click();
    await page.getByLabel("아이디",{exact:true}).fill(username);await page.getByLabel("비밀번호",{exact:true}).fill(password);await page.getByLabel("비밀번호 확인").fill(password);
    await page.getByRole("button",{name:"회원가입하고 시작",exact:true}).click();await page.getByTestId("student-profile").waitFor();
    const current=await api(ctx,"GET","/api/students/me");studentId=current.studentId;
    expect(!current.isSynthetic,"회원가입이 가상 학생으로 연결됐습니다.");
    return {isSynthetic:false};
   });
   await step(page,"ACCOUNT-POLITICAL-CAREER","저장한 정치 관심은 정치·정책 후보로 연결되고 무관한 기본 직무는 없다",async()=>{
    await api(ctx,"PATCH","/api/history",{expectedVersion:0,goal:"정치",interests:["정책"],courses:[],activities:[]});
    await page.goto(base+"/recommendations");await page.getByRole("heading",{name:"정책 분석·연구",exact:true}).waitFor();
    expect(await page.getByRole("heading",{name:"UX 리서처",exact:true}).count()===0,"정치 관심에 고정 UX 후보가 남았습니다.");
    await page.getByText(/이수 내역이 없어 이미 들은 과목을 제외할 수 없습니다/).waitFor();
    return {politicalCandidate:true,unrelatedDefault:false};
   });
   await step(page,"ACCOUNT-LOGIN-RESTORE","로그아웃은 세션을 끝내고 비밀번호 재로그인은 기존 이력을 복원한다",async()=>{
    await page.goto(base);await page.getByRole("button",{name:"로그아웃",exact:true}).click();await page.getByRole("form",{name:"로그인"}).waitFor();
    const blocked=await ctx.request.get(base+"/api/history");expect(blocked.status()===401,"로그아웃한 세션이 유효합니다.");
    await page.getByLabel("아이디",{exact:true}).fill(username);await page.getByLabel("비밀번호",{exact:true}).fill(password);await page.getByRole("button",{name:"로그인",exact:true}).click();await page.getByTestId("student-profile").waitFor();
    const saved=await api(ctx,"GET","/api/history");expect(saved.goal==="정치"&&saved.studentId===studentId,"재로그인 후 기존 이력이 사라졌습니다.");
    await page.reload();await page.getByTestId("student-profile").waitFor();
    return {historyPreserved:true};
   });
  }finally{await ctx.close();}
 });
}
