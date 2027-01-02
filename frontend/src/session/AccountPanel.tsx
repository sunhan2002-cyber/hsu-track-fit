import { useState, useEffect, type FormEvent } from "react";
import { forgetPast } from "../ask/past";
import { useSession } from "./SessionProvider";
import { announceSessionChange } from "./scopeEvents";
import type { Student } from "./sessionApi";

export function AccountPanel({onRegistered}:{onRegistered?(studentId:string):void}={}) {
  const {api,retry}=useSession();
  const [register,setRegister]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState("");
  const [year,setYear]=useState("");
  const [options,setOptions]=useState<{colleges:string[];tracks:{name:string;college:string}[]}>();
  const [optionsError,setOptionsError]=useState("");
  useEffect(()=>{if(!register)return;const abort=new AbortController();setOptionsError("");
    api.request<{colleges:string[];tracks:{name:string;college:string}[]}>("/auth/profile-options",{signal:abort.signal})
      .then(data=>{if(!abort.signal.aborted)setOptions(data);},()=>{if(!abort.signal.aborted)setOptionsError("학교 선택 목록을 불러오지 못했습니다. 로그인 화면으로 돌아간 뒤 다시 시도하세요.");});
    return()=>abort.abort();
  },[api,register]);
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();if(pending)return;const f=new FormData(e.currentTarget);
    const password=String(f.get("password"));
    if(register&&password!==f.get("confirm")){setError("비밀번호 확인이 일치하지 않습니다.");return;}
    if(register&&(!year||!f.get("college")||(Number(year)>1&&(!f.get("track1")||!f.get("track2"))))){setError("학년·단과대학과 2학년 이상의 제1·제2트랙명을 입력하세요.");return;}
    setPending(true);setError("");
    try {
      const body={username:String(f.get("username")).trim(),password,...(register?{
        cohortYear:f.get("cohort")?Number(f.get("cohort")):null,year:Number(year),
        collegeId:String(f.get("college")||"")||null,
        trackNames:Number(year)===1?[]:[f.get("track1"),f.get("track2")].map(x=>String(x||"").trim()).filter(Boolean),
      }:{})};
      // 한꺼번에 몰리면 서버가 순서대로 확인한다. 먼저 포기하면 가입은 됐는데 실패로 보이므로 오래 기다린다.
      const created=await api.request<{student?:Student}>(register?"/auth/register":"/auth/login",{method:"POST",body,timeoutMs:60000});
      if(register&&created?.student)onRegistered?.(created.student.studentId);
      sessionStorage.removeItem("trackfit.demo");announceSessionChange("start");retry();
    }catch(e){setError(e instanceof Error?e.message:"로그인에 실패했습니다.");}finally{setPending(false);}
  }
  return <div className="account-panel"><form onSubmit={submit} className="quiz-stack" aria-label={register?"회원가입":"로그인"}>
    <p className="hint">{register?"1 / 2단계 · 트랙 fit 전용 계정을 만듭니다. 학교 비밀번호와 다르게 정하세요. 학교 성적·비교과는 다음 단계에서 학번으로 불러옵니다.":"트랙 fit 전용 계정입니다. 학교 계정 비밀번호를 입력하지 마세요."}</p>
    <label>아이디<input name="username" autoComplete="username" required minLength={register?4:1} maxLength={40} placeholder="아이디" disabled={pending}/></label>
    <label>비밀번호<input name="password" type="password" autoComplete={register?"new-password":"current-password"} required minLength={register?10:1} maxLength={128} placeholder={register?"10자 이상":"비밀번호"} disabled={pending}/></label>
    {register&&<><label>비밀번호 확인<input name="confirm" type="password" autoComplete="new-password" required maxLength={128} disabled={pending}/></label>
    <fieldset><legend>학업 정보</legend><p className="hint">1학년은 단과대학만 선택하고 트랙을 비워 둡니다. 2학년 이상은 두 트랙명을 입력하세요. 입력값은 본인 진술이며 학교 확인 학적과 구분합니다.</p>
    <label>학년<select aria-label="학년" name="year" required value={year} onChange={e=>setYear(e.target.value)}><option value="">학년 선택</option>{[1,2,3,4,5,6].map(y=><option key={y} value={y}>{y}학년</option>)}</select></label>
    <label>소속 단과대학<select aria-label="소속 단과대학" name="college" required disabled={!options}><option value="">단과대학 선택</option>{options?.colleges.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>입학년도 (선택)<input name="cohort" type="number" min="1990" max="2030"/></label>
    {Number(year)>1&&<><label>제1트랙명<input name="track1" list="track-name-options" required minLength={2} maxLength={100} placeholder="예: 모바일소프트웨어트랙"/></label>
    <label>제2트랙명<input name="track2" list="track-name-options" required minLength={2} maxLength={100} placeholder="예: 빅데이터트랙"/></label>
    <datalist id="track-name-options">{options?.tracks.map(t=><option key={t.name} value={t.name}>{t.college}</option>)}</datalist></>}
    {optionsError&&<p role="alert">{optionsError}</p>}</fieldset></>}
    {error&&<p role="alert">{error}</p>}
    <button type="submit" className="primary" disabled={pending || (register && !options)}>{pending?"처리 중…":register?"회원가입하고 다음":"로그인"}</button>
    <button type="button" disabled={pending} onClick={()=>{setRegister(!register);setError("");}}>{register?"로그인으로 돌아가기":"회원가입"}</button>
    {register&&<p className="hint">아이디·비밀번호를 잊으면 자동 복구할 수 없습니다. 현재 한 계정당 최근 로그인 1개를 유지합니다.</p>}
  </form></div>;
}

export function LogoutButton() {
  const {api,retry}=useSession();const [error,setError]=useState("");const [pending,setPending]=useState(false);
  return <><button type="button" disabled={pending} onClick={async()=>{setPending(true);try{await api.request("/auth/logout",{method:"POST",body:{}});forgetPast();announceSessionChange("start");retry();}catch(e){setError(e instanceof Error?e.message:"로그아웃 실패");}finally{setPending(false);}}}>로그아웃</button>{error&&<p role="alert">{error}</p>}</>;
}
