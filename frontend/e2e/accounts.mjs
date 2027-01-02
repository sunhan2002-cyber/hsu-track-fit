/** Real local API+SQLite+browser account flows. No school credentials or paid AI. */
export async function accountScenarios({browser,base,step,group,expect,api,shot}) {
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
    await page.getByRole("button",{name:"회원가입하고 다음",exact:true}).click();await page.getByRole("button",{name:"나중에 하기",exact:true}).click();await page.getByTestId("ask-home").waitFor();
    const current=await api(ctx,"GET","/api/students/me");studentId=current.studentId;
    expect(!current.isSynthetic,"회원가입이 가상 학생으로 연결됐습니다.");
    return {isSynthetic:false};
   });
   await step(page,"ACCOUNT-POLITICAL-CAREER","저장한 정치 관심은 정치·정책 후보로 연결되고 무관한 기본 직무는 없다",async()=>{
    await api(ctx,"PATCH","/api/history",{expectedVersion:0,goal:"정치",interests:["정책"],courses:[],activities:[]});
    await page.goto(base+"/recommendations");await page.getByRole("button",{name:"AI 진로 추천받기",exact:true}).click();await page.getByRole("heading",{name:"정책 분석·연구",exact:true}).waitFor();
    await page.getByText("근거와 출처",{exact:true}).waitFor();await page.getByRole("heading",{name:"부족한 경험 3개",exact:true}).waitFor();await page.reload();await page.getByText("저장된 추천 재사용 · 추가 API 호출 없음",{exact:true}).waitFor();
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
    await p.getByLabel("제1트랙명",{exact:true}).fill("모바일소프트웨어트랙");await p.getByLabel("제2트랙명",{exact:true}).fill("빅데이터트랙");await p.getByRole("button",{name:"회원가입하고 다음",exact:true}).click();await p.getByRole("button",{name:"나중에 하기",exact:true}).click();await p.getByTestId("ask-home").waitFor();
    const me=await api(another,"GET","/api/students/me");expect(me.primaryTrackCode==="V021"&&me.secondaryTrackCode==="V022"&&me.trackNames[0]==="모바일소프트웨어트랙","이름과 코드가 연결되지 않았습니다.");return {namesMapped:true,firstYearTracksHidden:true};
    }finally{await another.close();}
   });
   await step(page,"ACCOUNT-SIGNUP-SCHOOL","가입하면서 학교 자료를 조회하고 확인한 뒤에만 수강·이수 과목으로 저장한다(합성 조회 결과)",async()=>{
    const signUp=async(suffix)=>{const c=await browser.newContext({viewport:{width:390,height:844}}),p=await c.newPage();p.setDefaultTimeout(15000);
     await p.goto(base);await p.getByRole("button",{name:"회원가입",exact:true}).click();await p.getByLabel("아이디",{exact:true}).fill(username+suffix);await p.getByLabel("비밀번호",{exact:true}).fill(password);await p.getByLabel("비밀번호 확인").fill(password);
     await p.getByLabel("학년",{exact:true}).selectOption("1");await p.getByLabel("소속 단과대학",{exact:true}).selectOption("IT공과대학");await p.getByRole("button",{name:"회원가입하고 다음",exact:true}).click();
     await p.getByRole("heading",{name:"학교 성적과 비교과를 불러올까요?"}).waitFor();return {c,p};};
    const look=async(p,pass)=>{await p.getByLabel("학교 학번").fill("synthetic-id");await p.getByLabel("학교 비밀번호").fill(pass);await p.getByRole("button",{name:"학교 자료 조회",exact:true}).click();};
    const good=await signUp("-school"),bad=await signUp("-wrong");
    try{
     await look(good.p,"e2e-school-pass");await good.p.getByTestId("school-preview").waitFor();
     expect((await api(good.c,"GET","/api/history")).version===0,"확인 전에 이력이 저장됐습니다.");
     expect(await good.p.getByLabel("학교 비밀번호").inputValue()==="","조회 뒤에도 학교 비밀번호가 화면에 남았습니다.");
     const overflow=await good.p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);expect(overflow<=0,"390px에서 가로로 넘칩니다.");
     await good.p.screenshot({path:shot("signup-school-preview-390.png"),fullPage:true});
     await good.p.getByRole("button",{name:"확인 후 학교 자료 저장",exact:true}).click();await good.p.getByText(/이수 4과목 · 수강 중 1과목 · 미이수 1과목과 비교과 활동 1개/).waitFor();
     await good.p.getByRole("link",{name:"학년·학기별 수강과목 보기"}).click();
     const second=good.p.getByRole("region",{name:"2학년 2026학년도 2학기"});await second.getByText("합성 수강 과목").waitFor();await second.getByText("수강 중",{exact:true}).waitFor();
     await good.p.getByRole("region",{name:"1학년 2025학년도 하계 계절학기"}).getByText("합성 계절 과목").waitFor();
     await good.p.getByTestId("points-panel").getByText("+120pt").waitFor();
     expect(await good.p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=0,"마이페이지가 390px에서 가로로 넘칩니다.");
     await good.p.screenshot({path:shot("mypage-390.png"),fullPage:true});
     await good.p.setViewportSize({width:1280,height:900});await good.p.screenshot({path:shot("mypage-1280.png"),fullPage:true});
     await good.p.getByRole("button",{name:"1학년",exact:true}).click();expect(await second.count()===0,"학년 선택이 과목을 거르지 않습니다.");
     const saved=await api(good.c,"GET","/api/history");
     expect(saved.courses.map(c=>c.status).sort().join()==="completed,completed,completed,completed,failed,registered","수강·이수 상태가 다르게 저장됐습니다.");
     await look(bad.p,"wrong-pass");await bad.p.getByRole("alert").getByText(/학교 로그인을 확인하지 못했습니다/).waitFor();
     expect((await api(bad.c,"GET","/api/history")).version===0,"실패한 조회가 이력을 바꿨습니다.");
     await bad.p.getByRole("button",{name:"나중에 하기",exact:true}).click();await bad.p.getByTestId("ask-home").waitFor();
     return {savedAfterConfirm:true,accountKeptOnFailure:true};
    }finally{await good.c.close();await bad.c.close();}
   });
   await step(page,"ACCOUNT-ECLASS-WEEK","e-Class를 조회해 확인한 뒤에만 이번 주 영상·과제·퀴즈·출결로 저장한다(합성 화면, 로드맵 없음)",async()=>{
    const look=async(pass)=>{await page.getByLabel("e-Class 학번").fill("synthetic-id");await page.getByLabel("e-Class 비밀번호").fill(pass);await page.getByRole("button",{name:"e-Class 조회",exact:true}).click();};
    const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=0);
    await page.setViewportSize({width:1280,height:900});await page.goto(base+"/today");await look("e2e-school-pass");await page.getByTestId("eclass-preview").waitFor();
    expect((await api(ctx,"GET","/api/eclass")).status==="not_imported","확인 전에 e-Class 목록이 저장됐습니다.");
    await page.getByRole("button",{name:"확인 후 저장",exact:true}).click();await page.getByText("e-Class 할 일을 저장했습니다.").waitFor();await page.reload();
    const week=page.getByTestId("eclass-week");await week.waitFor();
    const titles=await week.locator("a").allTextContents();expect(titles.join()==="과제 가,같은 제목","이번 주 목록이나 순서가 다릅니다.",{titles});
    await week.getByText("내일 마감").waitFor();await page.getByText(/이번 주 수업: 15주차/).waitFor();await page.getByText("마감이 지난 것").click();await page.getByText("퀴즈 가").waitFor();
    await page.screenshot({path:shot("today-eclass-1280.png"),fullPage:true});
    await page.setViewportSize({width:390,height:844});expect(await fits(),"이번 주 할 일이 390px에서 가로로 넘칩니다.");await page.screenshot({path:shot("today-eclass-390.png"),fullPage:true});
    await page.setViewportSize({width:1280,height:900});
    return {titles,savedAfterConfirm:true};
   });
   await step(page,"ACCOUNT-LOGIN-RESTORE","로그아웃은 세션을 끝내고 비밀번호 재로그인은 기존 이력을 복원한다",async()=>{
    await page.goto(base);await page.getByRole("button",{name:"로그아웃",exact:true}).click();await page.getByRole("form",{name:"로그인"}).waitFor();
    const blocked=await ctx.request.get(base+"/api/history");expect(blocked.status()===401,"로그아웃한 세션이 유효합니다.");
    await page.getByLabel("아이디",{exact:true}).fill(username);await page.getByLabel("비밀번호",{exact:true}).fill(password);await page.getByRole("button",{name:"로그인",exact:true}).click();await page.getByTestId("ask-home").waitFor();
    const saved=await api(ctx,"GET","/api/history");expect(saved.goal==="정치"&&saved.studentId===studentId,"재로그인 후 기존 이력이 사라졌습니다.");
    await page.reload();await page.getByTestId("ask-home").waitFor();
    return {historyPreserved:true};
   });
  }finally{await ctx.close();}
 });
}
