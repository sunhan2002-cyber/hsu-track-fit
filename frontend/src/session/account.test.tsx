import {afterEach,it,expect} from "vitest";
import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import {AccountPanel,LogoutButton} from "./AccountPanel";
import {SessionProvider,useSession} from "./SessionProvider";
import {createFakeServer,json,sessionRequired,apiError,students} from "../test/fakeServer";
afterEach(cleanup);
function Harness(){const {state}=useSession();return state.status==="active"?<><p>회원 로그인 완료</p><LogoutButton/></>:state.status==="none"?<AccountPanel/>:<p>연결 중</p>;}
it("signup validates confirmation then restores account; logout clears current session",async()=>{
 let active=false;
 const server=createFakeServer({"GET /auth/profile-options":()=>json(200,{colleges:["IT공과대학"],tracks:[]}),"GET /demo/sessions/current":()=>active?json(200,{student:{...students.noGoal,isSynthetic:false},scopeId:"own"}):sessionRequired(),"POST /auth/register":()=>{active=true;return json(201,{});},"POST /auth/logout":()=>{active=false;return json(204,undefined);}});
 render(<SessionProvider api={server.api}><Harness/></SessionProvider>);
 fireEvent.click(await screen.findByRole("button",{name:"회원가입"}));
 fireEvent.change(screen.getByLabelText("아이디"),{target:{value:"user1"}});fireEvent.change(screen.getByLabelText("비밀번호",{exact:true}),{target:{value:"test-fixture-pass"}});
 fireEvent.change(screen.getByLabelText("비밀번호 확인"),{target:{value:"different"}});fireEvent.submit(screen.getByRole("form",{name:"회원가입"}));
 expect(await screen.findByRole("alert")).toBeTruthy();expect(server.count("POST","/auth/register")).toBe(0);
 fireEvent.change(screen.getByLabelText("학년",{exact:true}),{target:{value:"1"}});await screen.findByRole("option",{name:"IT공과대학"});fireEvent.change(screen.getByLabelText("소속 단과대학"),{target:{value:"IT공과대학"}});
 fireEvent.change(screen.getByLabelText("비밀번호 확인"),{target:{value:"test-fixture-pass"}});fireEvent.submit(screen.getByRole("form",{name:"회원가입"}));
 await screen.findByText("회원 로그인 완료");expect(server.count("POST","/auth/register")).toBe(1);
 fireEvent.click(screen.getByRole("button",{name:"로그아웃"}));await screen.findByRole("form",{name:"로그인"});
});
it("invalid credentials stay on login without success",async()=>{
 const server=createFakeServer({"GET /demo/sessions/current":sessionRequired,"POST /auth/login":()=>apiError(401,"INVALID_CREDENTIALS","아이디 또는 비밀번호가 올바르지 않습니다.")});
 render(<SessionProvider api={server.api}><Harness/></SessionProvider>);await screen.findByRole("form",{name:"로그인"});
 fireEvent.change(screen.getByLabelText("아이디"),{target:{value:"user1"}});fireEvent.change(screen.getByLabelText("비밀번호"),{target:{value:"wrong"}});fireEvent.submit(screen.getByRole("form",{name:"로그인"}));
 expect(await screen.findByRole("alert")).toBeTruthy();expect(screen.queryByText("회원 로그인 완료")).toBeNull();
});
it("로그인이 몰려 늦어져도 실패로 보이지 않고 차례를 기다린다",async()=>{
 let active=false;
 const server=createFakeServer({"GET /demo/sessions/current":()=>active?json(200,{student:{...students.noGoal,isSynthetic:false},scopeId:"own"}):sessionRequired(),
  "POST /auth/login":()=>new Promise(done=>setTimeout(()=>{active=true;done(json(200,{student:students.noGoal}));},400))},{timeoutMs:100});
 render(<SessionProvider api={server.api}><Harness/></SessionProvider>);await screen.findByRole("form",{name:"로그인"});
 fireEvent.change(screen.getByLabelText("아이디"),{target:{value:"user1"}});fireEvent.change(screen.getByLabelText("비밀번호"),{target:{value:"test-fixture-pass"}});fireEvent.submit(screen.getByRole("form",{name:"로그인"}));
 await screen.findByText("회원 로그인 완료",{},{timeout:5000});expect(server.count("POST","/auth/login")).toBe(1);
});
