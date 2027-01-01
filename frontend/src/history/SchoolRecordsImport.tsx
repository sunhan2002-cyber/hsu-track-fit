import {useState,type FormEvent} from 'react';
import {useSession} from '../session/SessionProvider';
import {CourseTerms,type TermSummary} from './CourseTerms';
import {GradeAverages} from './GradeAverages';
import {LatestTerm,type LatestTermState} from './LatestTerm';
import {PointsPanel} from './PointsPanel';
import {totalsNote,totalsOf,type LatestTotals,type SchoolTotals} from './schoolTotals';

export type SchoolCourse={term:string;courseCode:string;title:string;credits:number;category?:string|null;status:string;grade:string|null};
export type SchoolRecords={studentId?:string;status?:string;checkedAt?:string;token?:string;
 grades?:{courses:SchoolCourse[];summary:SchoolTotals;combined?:LatestTotals;termSummaries?:Record<string,TermSummary>;sourceUrl:string;latest?:LatestTermState;summaryExcludes?:string}|null;
 points?:{recognizedPoints:number;totalPoints:number;sourceUrl:string;activities?:{title:string;url:string;summary?:string|null}[];awards?:{title:string;url:string;points:number;date:string|null}[];historyPages?:number}|null};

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
  try{await api.request('/school-records/apply',{method:'POST',body:{studentId,expectedHistoryVersion:version,token:preview.token}});setPreview(null);setNotice('학교 조회 자료를 저장했습니다. 마이페이지에서 학년·학기별 과목과 비교과를 확인하세요.');onSaved();}
  catch(e){setError(e instanceof Error?e.message:'저장하지 못했습니다.');}finally{setBusy(false);}
 }
 async function cancel(){
  if(!preview?.token)return;setBusy(true);setError(null);
  try{await api.request('/school-records/preview/'+encodeURIComponent(preview.token),{method:'DELETE'});setPreview(null);}
  catch(e){setError(e instanceof Error?e.message:'취소 요청을 확인하지 못했습니다.');}finally{setBusy(false);}
 }
 return <section className="school-import" aria-label="학교 성적·비교과 가져오기">
  <h2>학교 성적·비교과 가져오기</h2>
  <p className="sub">종합정보시스템의 성적조회(누적)와 비교과 포털을 조회합니다. 누적 화면에 최근 학기 성적이 없으면 성적조회(현학기)도 엽니다. 학교 비밀번호는 이번 조회에만 사용하며 저장하지 않습니다. 조회만으로 이력을 바꾸지 않습니다.</p>
  <form onSubmit={fetchRecords} className="upload-form">
   <label>학교 학번<input value={username} onChange={e=>setUsername(e.target.value)} autoComplete="off" maxLength={40} required disabled={disabled||busy}/></label>
   <label>학교 비밀번호<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="off" maxLength={128} required disabled={disabled||busy}/></label>
   <label className="check-line"><input type="checkbox" checked={grades} onChange={e=>setGrades(e.target.checked)} disabled={busy}/>누적 성적·이수내역</label>
   <label className="check-line"><input type="checkbox" checked={points} onChange={e=>setPoints(e.target.checked)} disabled={busy}/>비교과 포인트·활동 이력</label>
   <button type="submit" className="primary" disabled={disabled||busy||(!grades&&!points)}>{busy?'조회·저장 중…':'학교 자료 조회'}</button>
  </form>
  {disabled&&<p className="hint">편집 중인 이력을 먼저 저장하거나 취소하세요.</p>}
  {error&&<p className="error-notice" role="alert">{error}</p>}{notice&&<p className="notice" role="status">{notice}</p>}
  {preview&&<div data-testid="school-preview" className="confirm-box">
   <h3>학교 조회 미리보기 · 아직 저장하지 않았습니다</h3>
   {preview.grades&&<><LatestTerm latest={preview.grades.latest}/><p>취득 {totalsOf(preview.grades).earnedCredits}학점 · 평균평점 {totalsOf(preview.grades).gpa.toFixed(2)} / 4.50 · {preview.grades.courses.length}과목 ({['completed','registered','failed','cancelled'].map(s=>[s,preview.grades!.courses.filter(c=>c.status===s).length] as const).filter(([,n])=>n>0).map(([s,n])=>`${statusLabel[s]} ${n}`).join(' · ')})</p>{preview.grades.combined&&<p className="hint">{totalsNote(preview.grades)}</p>}
    <GradeAverages courses={preview.grades.courses} summaries={preview.grades.termSummaries} official={preview.grades.summary.gpa} excluded={preview.grades.summaryExcludes}/>
    <CourseTerms courses={preview.grades.courses} summaries={preview.grades.termSummaries}/></>}
   {preview.points&&<><h3>가져올 비교과</h3><PointsPanel points={preview.points} required={preview.grades?.summary.requiredPoints}/></>}
   <p>같은 학기·과목코드는 학교 조회 내용으로 갱신합니다. 다른 과목과 활동은 유지합니다. 학과별 졸업요건 충족 여부는 별도 점검합니다.</p>
   <div className="buttons stay"><button type="button" className="primary" disabled={disabled||busy} onClick={()=>void save()}>확인 후 학교 자료 저장</button>
   <button type="button" disabled={busy} onClick={()=>void cancel()}>학교 가져오기 취소</button></div>
  </div>}
 </section>;
}
