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
    await page.getByLabel("학년",{exact:true}).selectOption("1");await page.getByLabel("소속 단과대학",{exact:true}).selectOption("IT공과대학");
    await page.getByRole("button",{name:"회원가입하고 시작",exact:true}).click();await page.getByTestId("student-profile").waitFor();
    const current=await api(ctx,"GET","/api/students/me");studentId=current.studentId;
    expect(!current.isSynthetic,"회원가입이 가상 학생으로 연결됐습니다.");
    return {isSynthetic:false};
   });
   await step(page,"ACCOUNT-POLITICAL-CAREER","저장한 정치 관심은 정치·정책 후보로 연결되고 무관한 기본 직무는 없다",async()=>{
    await api(ctx,"PATCH","/api/history",{expectedVersion:0,goal:"정치",interests:["정책"],courses:[],activities:[]});
    await page.goto(base+"/recommendations");await page.getByRole("button",{name:"AI 진로 추천받기",exact:true}).click();await page.getByRole("heading",{name:"정책 분석·연구",exact:true}).waitFor();
    await page.getByText("내 입력 근거",{exact:true}).waitFor();await page.reload();await page.getByText("저장된 추천 재사용 · 추가 API 호출 없음",{exact:true}).waitFor();
    expect(await page.getByRole("heading",{name:"UX 리서처",exact:true}).count()===0,"정치 관심에 고정 UX 후보가 남았습니다.");
    await page.getByText(/이수 내역이 없어 이미 들은 과목을 제외할 수 없습니다/).waitFor();
    return {politicalCandidate:true,unrelatedDefault:false};
   });
   await step(page,"ACCOUNT-UPPER-TRACK-NAMES","2학년 이상은 단과대학과 두 트랙명을 필수 입력하고 코드는 서버가 연결한다",async()=>{
    const another=await browser.newContext(),p=await another.newPage();p.setDefaultTimeout(15000);
    try{await p.goto(base);await p.getByRole("button",{name:"회원가입",exact:true}).click();await p.getByLabel("아이디",{exact:true}).fill(username+"-upper");await p.getByLabel("비밀번호",{exact:true}).fill(password);await p.getByLabel("비밀번호 확인").fill(password);
    await p.getByLabel("학년",{exact:true}).selectOption("1");expect(await p.getByLabel("제1트랙명",{exact:true}).count()===0,"1학년에게 트랙을 강제합니다.");
    await p.getByLabel("학년",{exact:true}).selectOption("3");await p.getByLabel("소속 단과대학").selectOption("IT공과대학");
    expect(await p.getByLabel("제1트랙명",{exact:true}).getAttribute("required")!==null&&await p.getByLabel("제2트랙명",{exact:true}).getAttribute("required")!==null,"두 트랙이 필수가 아닙니다.");
    await p.getByLabel("제1트랙명",{exact:true}).fill("모바일소프트웨어트랙");await p.getByLabel("제2트랙명",{exact:true}).fill("빅데이터트랙");await p.getByRole("button",{name:"회원가입하고 시작",exact:true}).click();await p.getByTestId("student-profile").waitFor();
    const me=await api(another,"GET","/api/students/me");expect(me.primaryTrackCode==="V021"&&me.secondaryTrackCode==="V022"&&me.trackNames[0]==="모바일소프트웨어트랙","이름과 코드가 연결되지 않았습니다.");return {namesMapped:true,firstYearTracksHidden:true};
    }finally{await another.close();}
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
