import type { SchoolRecords } from "../history/SchoolRecordsImport";
import { studentChanged } from "../api/client";
import { Link } from "react-router";
import { totalsNote, totalsOf } from "../history/schoolTotals";
import { useSessionResource, useSession } from "../session/SessionProvider";
import { useRoadmapApi } from "../roadmap/useRoadmapApi";
import type { GraduationArea } from "../roadmap/roadmapApi";
import type { History } from "../history/historyApi";
import type { Recommendation } from "../approval/recommendationsApi";

export function ProgressRing({ label, value, detail, ratio, color = "#1768c5" }: {
  label: string; value: string; detail: string; ratio: number | null; color?: string;
}) {
  const progress = ratio === null ? 0 : Math.max(0, Math.min(1, ratio));
  return <div className="progress-unit"><div className="progress-visual" role="img" aria-label={`${label}: ${value}, ${detail}`}>
    <svg viewBox="0 0 140 140" aria-hidden="true"><circle className="ring-track" cx="70" cy="70" r="59" />
      <circle cx="70" cy="70" r="59" fill="none" stroke={color} strokeWidth="10" pathLength="100" strokeDasharray={`${progress * 100} 100`} transform="rotate(-90 70 70)" /></svg>
    <div className="ring-value"><strong>{value}</strong><span>{label}</span></div>
    </div><p>{detail}</p></div>;
}

const credit = (area: GraduationArea | undefined) => area && area.remaining !== null && area.minimum !== null && area.confirmed !== null;
const percent = (area: GraduationArea | undefined) => credit(area) && area!.minimum! > 0 ? area!.confirmed! / area!.minimum! : null;

export function AcademicDashboard() {
  const { api } = useSession(); const roadmapApi = useRoadmapApi();
  const result = useSessionResource(async (signal, student) => {
    const [graduation, plans, history, recommendations, school] = await Promise.allSettled([
      roadmapApi.graduation(null, signal), roadmapApi.list(signal), api.request<History>("/history", { signal }), api.request<Recommendation>("/recommendations", { signal }), api.request<SchoolRecords>("/school-records",{signal}),
    ]);
    if (school.status === "fulfilled" && school.value.studentId && school.value.studentId !== student.studentId) throw studentChanged();
    if (graduation.status === "fulfilled" && graduation.value &&
        "studentId" in graduation.value.basis && graduation.value.basis.studentId !== student.studentId) throw studentChanged();
    if ((history.status === "fulfilled" && history.value.studentId !== student.studentId) ||
        (plans.status === "fulfilled" && plans.value.some(p => p.studentId !== student.studentId)) ||
        (recommendations.status === "fulfilled" && recommendations.value.basis?.studentId !== student.studentId)) throw studentChanged();
    return { school: school.status === "fulfilled" ? school.value : null, graduation: graduation.status === "fulfilled" ? graduation.value : null,
      plans: plans.status === "fulfilled" ? plans.value : [], history: history.status === "fulfilled" ? history.value : null,
      recommendations: recommendations.status === "fulfilled" ? recommendations.value : null };
  });
  const data = result.status === "ready" ? result.value : null;
  const aligned = data?.graduation && data.history && data.graduation.basis.historyVersion === data.history.version;
  const areas = aligned ? data!.graduation!.areas : [];
  const total = areas.find(a => a.areaId === "total"), points = areas.find(a => a.areaId === "points");
  const known = areas.length > 0 && areas.every(a => a.status !== "needs_review");
  const met = areas.filter(a => a.status === "met").length;
  const plan = data?.plans[0];
  const school = data?.school?.status === 'ready' ? data.school : null;
  const schoolGrades=school?.grades ? totalsOf(school.grades) : undefined;
  const latestTerm=school?.grades?.combined?.term;
  const schoolPoints=school?.points;
  const imported = data?.history?.courses.filter(c=>c.status==='completed') ?? [];
  const enteredCredits=imported.length ? [...new Map(imported.map(c=>[c.courseCode.toUpperCase(),c.credits])).values()].reduce((a,b)=>a+b,0) : null;
  return <div className="home-dashboard">
    <section className="home-intro"><div><span className="eyebrow">MY ACADEMIC JOURNEY</span><h2>나의 학업 현황</h2><p>이수 기록을 확인하고, 다음 학기를 계획하세요.</p></div><Link className="primary-link" to="/roadmap">진로 로드맵 작성 <span>↗</span></Link></section>
    <div className="dashboard-grid"><section className="academic-overview portal-panel">
      <div className="panel-heading"><h2>학업 이수 현황</h2><Link to="/mypage">수강과목·비교과 보기 ↗</Link></div>
      {(result.status === "loading" || result.status === "idle") && <p role="status">저장된 이수 기록을 확인하고 있습니다…</p>}
      {result.status === "error" && <p role="alert" className="dashboard-note">현황을 불러오지 못했습니다. <button type="button" onClick={result.reload}>다시 확인</button></p>}
      <div className="progress-rings">
        <ProgressRing label="취득 학점" value={schoolGrades ? `${schoolGrades.earnedCredits}` : credit(total) ? `${total!.confirmed}` : enteredCredits !== null ? `${enteredCredits}` : "—"} ratio={schoolGrades?.requiredCredits ? schoolGrades.earnedCredits/schoolGrades.requiredCredits : percent(total)} detail={schoolGrades ? latestTerm ? `학교 누적성적에 ${latestTerm} 더함` : "학교 누적성적 조회 기준" : credit(total) ? `${total!.minimum}학점 중 확정 취득` : enteredCredits !== null ? "입력 이력 합계 · 졸업 인정 별도" : "이수 기록·인정 확인 필요"} />
        <ProgressRing label="졸업 요건" value={known ? `${met}/${areas.length}` : "—"} ratio={known ? met / areas.length : null} color="#20a38f" detail={known ? "등록된 점검 항목 충족" : "학번·이수 조건 확인 필요"} />
        <ProgressRing label="비교과 포인트" value={schoolPoints ? `${schoolPoints.recognizedPoints}` : credit(points) ? `${points!.confirmed}` : "—"} ratio={percent(points)} color="#7a75c6" detail={schoolPoints ? `학교 졸업 인정 · 누적 ${schoolPoints.totalPoints}pt` : credit(points) ? `${points!.minimum}pt 기준 · 확정 포인트` : "인정된 포인트 확인 필요"} />
      </div>
      {schoolGrades && <p className="dashboard-note" data-testid="school-gpa">누적 평균평점 <strong>{schoolGrades.gpa.toFixed(2)} / 4.50</strong> · 신청 {schoolGrades.attemptedCredits ?? '—'}학점 · 학교 조회 {school?.checkedAt?.slice(0,10)}</p>}
      {latestTerm && <p className="dashboard-note" data-testid="school-latest">{totalsNote(school!.grades!)}</p>}
      {schoolGrades?.requiredCredits !== undefined && <p className="dashboard-note" data-testid="school-remaining">학교 누적조회 기준 총 {schoolGrades.requiredCredits}학점 중 {Math.max(0,schoolGrades.requiredCredits-schoolGrades.earnedCredits)}학점 남음 · 전공·교양 세부 요건 및 최종 졸업(가)사정 별도</p>}
      {data?.school?.status === 'stale' && <p role="status">학교 조회 후 이력이 수정되었습니다. 성적을 다시 불러오세요.</p>}
      <div className="academic-breakdown">{[["major1", "제1트랙"], ["major2", "제2트랙"], ["liberal", "교양"]].map(([id, label]) => {
        const area = areas.find(a => a.areaId === id);
        return <div key={id}><span>{label}</span><strong>{credit(area) ? `${area!.confirmed} / ${area!.minimum}` : "확인 필요"}</strong><small>{credit(area) ? `확정 잔여 ${area!.remaining}학점` : "기준·인정 내역 확인"}</small></div>;
      })}</div>
      <p className="dashboard-note">수강 중·계획 학점은 확정 취득과 구분합니다. 확인되지 않은 값은 0으로 계산하지 않습니다.</p>
      {!aligned && result.status === "ready" && <button type="button" className="text-button" onClick={result.reload}>이수 기록 다시 확인</button>}
    </section>
    <aside className="portal-panel home-next"><div className="panel-heading"><h2>나의 다음 단계</h2><span className="tiny-label">ROADMAP</span></div>
      <div className="next-step-index">01 <span>기록에서 계획으로</span></div><h3>{plan ? "작성한 계획을 이어가세요" : "첫 로드맵을 만들어보세요"}</h3>
      <p>{plan ? `${plan.items.length}개 교과와 ${plan.activities?.length ?? 0}개 활동이 저장되어 있습니다.` : "수업과 활동을 기록하면 나에게 필요한 다음 학기 계획을 세울 수 있습니다."}</p>
      <Link className="next-step-link" to={plan ? "/roadmap" : "/history"}>{plan ? "내 로드맵 열기" : "수강·활동 이력 작성"} <span>→</span></Link>
      <div className="home-track-path"><span>이력 입력</span><i>→</i><span>추천 확인</span><i>→</i><span>계획 승인</span></div>
    </aside></div>
    <div className="dashboard-bottom"><section className="portal-panel"><div className="panel-heading"><h2>나를 위한 교과 탐색</h2><Link to="/recommendations">전체보기 ↗</Link></div>
      {data?.recommendations?.courses.length ? <ul className="home-course-list">{data.recommendations.courses.slice(0,3).map(c => <li key={c.id}><span className="course-kind">{c.kind === "major" ? "전공" : "교양"}</span><div><Link to="/recommendations">{c.title}</Link><p>{c.term} · {c.offering === "confirmed" ? "개설 확인" : "개설 참고·조건 확인"}</p></div><span>↗</span></li>)}</ul> : <div className="home-empty"><p>관심 분야와 수강 이력을 바탕으로 교과를 탐색하세요.</p><Link to="/recommendations">교과·비교과 추천 열기 →</Link></div>}
    </section><section className="portal-panel campus-help"><div className="panel-heading"><h2>학업 지원 바로가기</h2></div><Link to="/history"><span>01</span> 성적·이수 내역 입력 <b>↗</b></Link><Link to="/recommendations"><span>02</span> 비교과·진로 탐색 <b>↗</b></Link><Link to="/documents"><span>03</span> 강의자료로 학습하기 <b>↗</b></Link><Link to="/today"><span>04</span> 이번 주 할 일 <b>↗</b></Link></section></div>
  </div>;
}
