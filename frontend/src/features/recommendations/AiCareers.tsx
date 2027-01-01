import { useCallback, useEffect, useRef, useState } from "react";
import { isApiError, studentChanged, type ApiClient } from "../../api/client";
import { useResource } from "../quests/useResource";
import { CandidateRow } from "./CandidateRow";
import type { Skill } from "./model";

type Source = {id:string;kind:"goal"|"interest"|"course"|"activity";text:string};
type Candidate = {id:string;title:string;description:string;reason:string;evidenceIds:string[];skills:Skill[];nextStep:string};
export type CareerResult = {evidenceCoverage?:Record<string,number>;usage?:{inputTokens:number|null;outputTokens:number|null;status:string}|null;basis:{studentId:string;historyVersion:number;inputHash:string};status:"not_generated"|"needs_input"|"running"|"failed"|"ready";careers:Candidate[];sources:Source[];inputCounts:Record<string,number>;sentCounts:Record<string,number>;cached:boolean;model:string;errorCode:string|null};
const kinds={goal:"목표",interest:"관심 분야",course:"수강·이수 입력",activity:"활동 입력"};
export function AiCareers({client,studentId,historyVersion,selectedTitle,onSelect,onSkills,onStale}:{client?:ApiClient;studentId:string;historyVersion?:number;selectedTitle?:string;onSelect(title:string):void;onSkills(skills:Skill[]):void;onStale?():void}) {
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
  <p className="sub">저장한 목표·관심·수강 이력·활동을 AI가 함께 참고합니다. 누를 때만 AI를 쓰고, 같은 입력이면 저장된 결과를 다시 씁니다.</p>
  {!client?<p>서버 연결 후 진로 추천을 사용할 수 있습니다.</p>:!resource.state?<p role="status">저장된 진로 추천을 확인하고 있습니다…</p>:resource.state.error?<p role="alert">진로 추천 상태를 불러오지 못했습니다. <button type="button" onClick={resource.retry}>상태 다시 확인</button></p>:null}
  {result&&<>
   {result.status==="needs_input"&&<p>내 이력에 목표·관심 분야·수업·활동 중 하나 이상을 저장해주세요. <a href="/history">내 이력에서 적기</a></p>}
   {result.status==="running"&&<p role="status">같은 입력으로 생성 중입니다. 잠시 뒤 상태를 확인하세요.</p>}
   {result.status==="failed"&&<p role="alert">이전 생성이 완료되지 않았습니다. 자동으로 다시 호출하지 않습니다.</p>}
   {result.status==="ready"?<p role="status">{result.cached?"저장된 추천 재사용 · 추가 API 호출 없음":"AI 추천 생성 완료"}</p>:<button type="button" disabled={pending||result.status==="needs_input"||result.status==="running"} onClick={()=>void generate()}>{pending?"AI가 진로를 추천하고 있습니다…":"AI 진로 추천받기"}</button>}
   {result.status==="running"&&<button type="button" onClick={resource.retry}>상태 다시 확인</button>}
   {result.careers.length>0&&<div className="pick-list">{result.careers.map(role=><CandidateRow key={role.id} title={role.title} line={role.description} labels={["목표로 담기","목표로 담았어요"]} chosen={selectedTitle===role.title} onToggle={()=>onSelect(role.title)}>
    <p>{role.reason}</p><p><strong>다음 탐색</strong> · {role.nextStep}</p>
    <details><summary>내 입력 근거</summary><ul>{role.evidenceIds.map(id=>{const source=result.sources.find(s=>s.id===id);return source?<li key={id}>{kinds[source.kind]} · {source.text}</li>:null;})}</ul></details>
   </CandidateRow>)}</div>}
   <details><summary>무엇을 보냈나요?</summary>
    <p>입력 {result.inputCounts.courses}과목·{result.inputCounts.activities}개 활동 중 관련 요약 {result.sentCounts.courses}과목·{result.sentCounts.activities}개 활동 사용 · 목표·관심 포함</p>
    {result.evidenceCoverage && <p>실제 추천 근거로 인용 · 교과 {result.evidenceCoverage.course??0}개 · 활동 {result.evidenceCoverage.activity??0}개</p>}
    {result.usage?.status==="settled"&&<p>이 결과 생성 시 사용량 · 입력 {result.usage.inputTokens} / 출력 {result.usage.outputTokens} 토큰</p>}
    {!!result.careers.length&&<p>입력과 AI 추론을 연결한 탐색 제안입니다. 이수 입력을 역량 보유나 취업 자격으로 확정하지 않습니다.</p>}
    <p><a href="/history">내 이력에서 목표·관심·수강·활동 수정</a></p>
   </details>
  </>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
