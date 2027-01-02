import { useCallback, useEffect, useRef, useState } from "react";
import { isApiError, studentChanged, type ApiClient } from "../../api/client";
import { useResource } from "../quests/useResource";
import { plainDay } from "../../roadmap/labels";
import { CareerCard, type Career, type CareerSource, type Picking } from "./CareerCard";
import type { Skill } from "./model";

export type CareerResult = {evidenceCoverage?:Record<string,number>;usage?:{inputTokens:number|null;outputTokens:number|null;status:string}|null;basis:{studentId:string;historyVersion:number;inputHash:string};status:"not_generated"|"needs_input"|"running"|"failed"|"ready";careers:Career[];madeAt:string|null;trackGuide:{checkedOn:string;tracks:{name:string;jobs:string[];introUrl:string}[]};sources:CareerSource[];inputCounts:Record<string,number>;sentCounts:Record<string,number>;cached:boolean;model:string;errorCode:string|null};
export function AiCareers({client,studentId,historyVersion,selectedTitle,picks,onSelect,onSkills,onStale}:{client?:ApiClient;studentId:string;historyVersion?:number;selectedTitle?:string;picks:Picking;onSelect(title:string):void;onSkills(skills:Skill[]):void;onStale?():void}) {
 const [generated,setGenerated]=useState<CareerResult>(),[pending,setPending]=useState(false),[error,setError]=useState("");
 const alive=useRef(true),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const own=useCallback((value:CareerResult)=>{
  if(value.basis.studentId!==studentId)throw studentChanged();
  if(historyVersion!==undefined&&value.basis.historyVersion!==historyVersion)throw new Error("저장 이력이 바뀌었습니다. 추천 자료를 다시 불러오세요.");
  return value;
 },[studentId,historyVersion]);
 const load=useCallback(async(signal:AbortSignal)=>client?own(await client.request<CareerResult>("/careers",{signal})):null,[client,own]);
 const resource=useResource(load);const result=generated??resource.state?.value;
 useEffect(()=>{onSkills(result?.careers.flatMap(c=>c.skills)??[]);},[result,onSkills]);
 async function generate(){
  if(!client||!result||lock.current)return;lock.current=true;setPending(true);setError("");
  try{const value=own(await client.request<CareerResult>("/careers",{method:"POST",body:{studentId,expectedHistoryVersion:result.basis.historyVersion},timeoutMs:75000}));if(alive.current)setGenerated(value);}
  catch(e){if(alive.current){setError(e instanceof Error?e.message:"AI 추천에 실패했습니다.");if(isApiError(e,"STUDENT_CHANGED"))onStale?.();}}
  finally{lock.current=false;if(alive.current)setPending(false);}
 }
 return <section aria-labelledby="pick-career"><h3 id="pick-career">진로 후보</h3>
  <p className="sub">저장한 목표·관심·수강 이력·활동과 내 트랙의 공식 진로를 AI가 함께 참고해, 직무마다 필요한 역량을 내 이력·계획과 견줍니다. 누를 때만 AI를 쓰고, 같은 입력이면 저장된 결과를 다시 씁니다.</p>
  {!client?<p>서버 연결 후 진로 추천을 사용할 수 있습니다.</p>:!resource.state?<p role="status">저장된 진로 추천을 확인하고 있습니다…</p>:resource.state.error?<p role="alert">진로 추천 상태를 불러오지 못했습니다. <button type="button" onClick={resource.retry}>상태 다시 확인</button></p>:null}
  {result&&<>
   {result.status==="needs_input"&&<p>내 이력에 목표·관심 분야·수업·활동 중 하나 이상을 저장해주세요. <a href="/history">내 이력에서 적기</a></p>}
   {result.status==="running"&&<p role="status">같은 입력으로 생성 중입니다. 잠시 뒤 상태를 확인하세요.</p>}
   {result.status==="failed"&&<p role="alert">이전 생성이 완료되지 않았습니다. 자동으로 다시 호출하지 않습니다.</p>}
   {result.status==="ready"?<p role="status">{result.cached?"저장된 추천 재사용 · 추가 API 호출 없음":"AI 추천 생성 완료"}</p>:<button type="button" disabled={pending||result.status==="needs_input"||result.status==="running"} onClick={()=>void generate()}>{pending?"AI가 진로를 추천하고 있습니다…":"AI 진로 추천받기"}</button>}
   {result.status==="running"&&<button type="button" onClick={resource.retry}>상태 다시 확인</button>}
   {result.careers.length>0&&<div className="pick-list careers">{result.careers.map(role=><CareerCard key={role.id} career={role} sources={result.sources} madeOn={result.madeAt&&plainDay(result.madeAt)} checkedOn={result.trackGuide.checkedOn} chosen={selectedTitle===role.title} onSelect={()=>onSelect(role.title)} picks={picks}/>)}</div>}
   {result.trackGuide.tracks.length>0&&<details><summary>학교가 안내하는 내 트랙의 진로</summary>
    <ul>{result.trackGuide.tracks.map(track=><li key={track.name}>{track.name} · {track.jobs.join(", ")} <a href={track.introUrl} target="_blank" rel="noreferrer">안내 열기 (새 탭)</a></li>)}</ul>
    <p>확인 {result.trackGuide.checkedOn}</p>
   </details>}
   <details><summary>무엇을 보냈나요?</summary>
    <p>입력 {result.inputCounts.courses}과목·{result.inputCounts.activities}개 활동 중 관련 요약 {result.sentCounts.courses}과목·{result.sentCounts.activities}개 활동 사용 · 목표·관심 포함</p>
    <p>내 트랙의 공식 진로와 역량, 채울 수 있는 과목과 비교과의 이름도 함께 보냅니다. 성적과 학번, 로드맵은 보내지 않습니다.</p>
    {result.evidenceCoverage && <p>실제 추천 근거로 인용 · 교과 {result.evidenceCoverage.course??0}개 · 활동 {result.evidenceCoverage.activity??0}개</p>}
    {result.usage?.status==="settled"&&<p>이 결과 생성 시 사용량 · 입력 {result.usage.inputTokens} / 출력 {result.usage.outputTokens} 토큰</p>}
    {!!result.careers.length&&<p>입력과 AI 추론을 연결한 탐색 제안입니다. 이수 입력을 역량 보유나 취업 자격으로 확정하지 않습니다.</p>}
    <p><a href="/history">내 이력에서 목표·관심·수강·활동 수정</a></p>
   </details>
  </>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
