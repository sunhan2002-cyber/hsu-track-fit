import {afterEach,it,expect,vi} from "vitest";
import {cleanup,render,screen,fireEvent,waitFor} from "@testing-library/react";
import {AiCareers,type CareerResult} from "./AiCareers";
import {createFakeServer,json,apiError,deferred} from "../../test/fakeServer";
import {careerFixture} from "../../test/careerFixture";
afterEach(cleanup);
const ready=()=>careerFixture("A",1) as CareerResult;
const pending=()=>({...ready(),careers:[],status:"not_generated" as const,cached:false});
function open(server:ReturnType<typeof createFakeServer>){return render(<AiCareers client={server.api} studentId="A" historyVersion={1} onSelect={vi.fn()} onSkills={vi.fn()}/>);}
it("status load never generates; click once shows exact input evidence",async()=>{
 const server=createFakeServer({"GET /careers":()=>json(200,pending()),"POST /careers":()=>json(200,{...ready(),cached:false})});open(server);
 const button=await screen.findByRole("button",{name:"AI 진로 추천받기"});expect(server.count("POST","/careers")).toBe(0);fireEvent.click(button);
 await screen.findByRole("heading",{name:"서비스 기획자"});expect(screen.getByText(/목표 · 서비스 기획 탐색/)).toBeTruthy();expect(server.count("POST","/careers")).toBe(1);
 expect(screen.getByText("입력한 목표와 연결")).toBeTruthy();expect(screen.getByText(/다음 탐색/)).toBeTruthy();
});
it("cached careers need no generation and cannot trigger another paid call",async()=>{
 const server=createFakeServer({"GET /careers":()=>json(200,ready())});open(server);await screen.findByText("저장된 추천 재사용 · 추가 API 호출 없음");
 expect(screen.queryByRole("button",{name:"AI 진로 추천받기"})).toBeNull();expect(server.count("POST","/careers")).toBe(0);
});
it("API failure displays no static fallback and does not retry",async()=>{
 const server=createFakeServer({"GET /careers":()=>json(200,pending()),"POST /careers":()=>apiError(503,"CAREER_MODEL_UNAVAILABLE","AI 연결에 실패했습니다.")});open(server);
 fireEvent.click(await screen.findByRole("button",{name:"AI 진로 추천받기"}));await screen.findByRole("alert");expect(screen.queryByRole("heading",{name:"서비스 기획자"})).toBeNull();expect(server.count("POST","/careers")).toBe(1);
});
it("empty history disables the model call",async()=>{
 const server=createFakeServer({"GET /careers":()=>json(200,{...pending(),status:"needs_input"})});open(server);const b=await screen.findByRole("button",{name:"AI 진로 추천받기"});expect((b as HTMLButtonElement).disabled).toBe(true);expect(server.count("POST","/careers")).toBe(0);
});
it("late result after unmount cannot affect the next student view",async()=>{
 const late=deferred<Response>();const server=createFakeServer({"GET /careers":()=>json(200,pending()),"POST /careers":()=>late.promise});const view=open(server);fireEvent.click(await screen.findByRole("button",{name:"AI 진로 추천받기"}));view.unmount();late.resolve(json(200,ready()));await waitFor(()=>expect(server.count("POST","/careers")).toBe(1));expect(screen.queryByRole("heading",{name:"서비스 기획자"})).toBeNull();
});
