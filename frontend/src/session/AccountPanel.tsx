import { useState, type FormEvent } from "react";
import { useSession } from "./SessionProvider";
import { announceSessionChange } from "./scopeEvents";

export function AccountPanel() {
  const {api,retry}=useSession();
  const [register,setRegister]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState("");
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();if(pending)return;const f=new FormData(e.currentTarget);
    const password=String(f.get("password"));
    if(register&&password!==f.get("confirm")){setError("비밀번호 확인이 일치하지 않습니다.");return;}
    setPending(true);setError("");
    try {
      const body={username:String(f.get("username")).trim(),password,...(register?{
        cohortYear:f.get("cohort")?Number(f.get("cohort")):null,year:f.get("year")?Number(f.get("year")):null,
        collegeId:String(f.get("college")||"")||null,
        trackIds:[f.get("track1"),f.get("track2")].map(x=>String(x||"").trim()).filter(Boolean),
      }:{})};
      await api.request(register?"/auth/register":"/auth/login",{method:"POST",body});
      sessionStorage.removeItem("trackfit.demo");announceSessionChange("start");retry();
    }catch(e){setError(e instanceof Error?e.message:"로그인에 실패했습니다.");}finally{setPending(false);}
  }
  return <div className="account-panel"><form onSubmit={submit} className="quiz-stack" aria-label={register?"회원가입":"로그인"}>
    <p className="hint">트랙 fit 전용 계정입니다. 학교 계정 비밀번호를 입력하지 마세요.</p>
    <label>아이디<input name="username" autoComplete="username" required minLength={register?4:1} maxLength={40} placeholder="아이디" disabled={pending}/></label>
    <label>비밀번호<input name="password" type="password" autoComplete={register?"new-password":"current-password"} required minLength={register?10:1} maxLength={128} placeholder={register?"10자 이상":"비밀번호"} disabled={pending}/></label>
    {register&&<><label>비밀번호 확인<input name="confirm" type="password" autoComplete="new-password" required maxLength={128} disabled={pending}/></label>
    <details><summary>학업 정보 입력 (선택)</summary><p className="hint">입력값은 본인 진술이며 학교에서 확인된 학적이 아닙니다. 모르면 비워 두세요.</p>
    <label>입학년도<input name="cohort" type="number" min="1990" max="2030"/></label>
    <label>학년<input name="year" type="number" min="1" max="6"/></label>
    <label>소속 단과대학<input name="college" maxLength={100}/></label>
    <label>제1트랙 코드<input name="track1" maxLength={40} placeholder="예: V021"/></label>
    <label>제2트랙 코드<input name="track2" maxLength={40} placeholder="예: V022"/></label></details></>}
    {error&&<p role="alert">{error}</p>}
    <button type="submit" className="primary" disabled={pending}>{pending?"처리 중…":register?"회원가입하고 시작":"로그인"}</button>
    <button type="button" disabled={pending} onClick={()=>{setRegister(!register);setError("");}}>{register?"로그인으로 돌아가기":"회원가입"}</button>
    {register&&<p className="hint">아이디·비밀번호를 잊으면 자동 복구할 수 없습니다. 현재 한 계정당 최근 로그인 1개를 유지합니다.</p>}
  </form></div>;
}

export function LogoutButton() {
  const {api,retry}=useSession();const [error,setError]=useState("");const [pending,setPending]=useState(false);
  return <><button type="button" disabled={pending} onClick={async()=>{setPending(true);try{await api.request("/auth/logout",{method:"POST",body:{}});announceSessionChange("start");retry();}catch(e){setError(e instanceof Error?e.message:"로그아웃 실패");}finally{setPending(false);}}}>로그아웃</button>{error&&<p role="alert">{error}</p>}</>;
}
