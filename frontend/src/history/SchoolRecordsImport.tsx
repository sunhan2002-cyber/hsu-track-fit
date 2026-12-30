import {useState,type FormEvent} from 'react';
import {useSession} from '../session/SessionProvider';

export type SchoolCourse={term:string;courseCode:string;title:string;credits:number;status:string;grade:string|null};
export type SchoolRecords={studentId?:string;status?:string;checkedAt?:string;token?:string;
 grades?:{courses:SchoolCourse[];summary:{earnedCredits:number;gpa:number;attemptedCredits?:number;requiredCredits?:number;requiredPoints?:number};sourceUrl:string}|null;
 points?:{recognizedPoints:number;totalPoints:number;sourceUrl:string;activities?:{title:string;url:string}[];historyPages?:number}|null};

const statusLabel:Record<string,string>={completed:'이수',registered:'수강 중',failed:'미이수',cancelled:'취소'};

export function SchoolRecordsImport({studentId,version,disabled,onSaved}:{studentId:string;version:number;disabled:boolean;onSaved():void}) {
 const {api}=useSession();
 const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[grades,setGrades]=useState(true),[points,setPoints]=useState(true);
 const [preview,setPreview]=useState<SchoolRecords|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[notice,setNotice]=useState('');
 async function fetchRecords(event:FormEvent){
  event.preventDefault();setError(null);setNotice('');setBusy(true);setPreview(null);
  try{setPreview(await api.request<SchoolRecords>('/school-records/preview',{method:'POST',body:{username,password,includeGrades:grades,includePoints:points},timeoutMs:90000}));}
  catch(e){setError(e instanceof Error?e.message:'학교 조회에 실패했습니다.');}
  finally{setPassword('');setBusy(false);}
 }
 async function save(){
  if(!preview?.token)return;setBusy(true);setError(null);
  try{await api.request('/school-records/apply',{method:'POST',body:{studentId,expectedHistoryVersion:version,token:preview.token}});setPreview(null);setNotice('학교 조회 자료를 저장했습니다. 홈에서 성적과 비교과 포인트를 확인하세요.');onSaved();}
  catch(e){setError(e instanceof Error?e.message:'저장하지 못했습니다.');}finally{setBusy(false);}
 }
 async function cancel(){
  if(!preview?.token)return;setBusy(true);setError(null);
  try{await api.request('/school-records/preview/'+encodeURIComponent(preview.token),{method:'DELETE'});setPreview(null);}
  catch(e){setError(e instanceof Error?e.message:'취소 요청을 확인하지 못했습니다.');}finally{setBusy(false);}
 }
 return <section className="portal-panel" aria-label="학교 성적·비교과 가져오기">
  <h2>학교 성적·비교과 가져오기</h2>
  <p>종합정보시스템의 성적조회(누적)와 비교과 포털을 조회합니다. 학교 비밀번호는 이번 조회에만 사용하며 저장하지 않습니다. 조회만으로 이력을 바꾸지 않습니다.</p>
  <form onSubmit={fetchRecords} className="upload-form">
   <label>학교 학번<input value={username} onChange={e=>setUsername(e.target.value)} autoComplete="off" maxLength={40} required disabled={disabled||busy}/></label>
   <label>학교 비밀번호<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="off" maxLength={128} required disabled={disabled||busy}/></label>
   <label><input type="checkbox" checked={grades} onChange={e=>setGrades(e.target.checked)} disabled={busy}/>누적 성적·이수내역</label>
   <label><input type="checkbox" checked={points} onChange={e=>setPoints(e.target.checked)} disabled={busy}/>비교과 포인트·활동 이력</label>
   <button type="submit" disabled={disabled||busy||(!grades&&!points)}>{busy?'조회·저장 중…':'학교 자료 조회'}</button>
  </form>
  {disabled&&<p className="hint">편집 중인 이력을 먼저 저장하거나 취소하세요.</p>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {preview&&<div data-testid="school-preview" className="confirm-box">
   <h3>학교 조회 미리보기 · 아직 저장하지 않았습니다</h3>
   {preview.grades&&<><p>취득 {preview.grades.summary.earnedCredits}학점 · 평균평점 {preview.grades.summary.gpa.toFixed(2)} / 4.50 · {preview.grades.courses.length}과목 ({['completed','registered','failed','cancelled'].map(s=>[s,preview.grades!.courses.filter(c=>c.status===s).length] as const).filter(([,n])=>n>0).map(([s,n])=>`${statusLabel[s]} ${n}`).join(' · ')})</p>
    <div style={{overflowX:'auto'}}><table className="data-table"><thead><tr><th>학기</th><th>과목</th><th>학점</th><th>성적</th><th>상태</th></tr></thead><tbody>{preview.grades.courses.map(c=><tr key={c.term+'|'+c.courseCode}><td>{c.term}</td><td>{c.title} ({c.courseCode})</td><td>{c.credits}</td><td>{c.grade??'—'}</td><td>{statusLabel[c.status]??c.status}</td></tr>)}</tbody></table></div></>}
   {preview.points&&<p>비교과 전체 누적 {preview.points.totalPoints}pt · 졸업 인정 {preview.points.recognizedPoints}pt · 참여 지급 이력 {preview.points.activities?.length??0}개 ({preview.points.historyPages??1}페이지)</p>}
   {!!preview.points?.activities?.length && <details><summary>가져올 비교과 참여 기록 {preview.points.activities.length}개 확인</summary><p>포인트 지급 기록이며 수료·역량 습득을 확정하지 않습니다.</p><ul>{preview.points.activities.map(a=><li key={a.url}><a href={a.url} target="_blank" rel="noopener noreferrer">{a.title}</a></li>)}</ul></details>}
   <p>같은 학기·과목코드는 학교 조회 내용으로 갱신합니다. 다른 과목과 활동은 유지합니다. 학과별 졸업요건 충족 여부는 별도 점검합니다.</p>
   <button type="button" disabled={disabled||busy} onClick={()=>void save()}>확인 후 학교 자료 저장</button>{' '}
   <button type="button" disabled={busy} onClick={()=>void cancel()}>학교 가져오기 취소</button>
  </div>}
 </section>;
}
