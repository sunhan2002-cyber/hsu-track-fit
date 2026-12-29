import { careers } from "./data";
import type { RecommendationData, Profile } from "./model";
export function careerMatches(profile: Profile, data: RecommendationData, selectedInterest: string, selectedGoal?: string) {
 const context=data.careerContext;
 const goal=selectedGoal ?? context?.goal ?? profile.goal;
 const explicit=[selectedInterest,goal??"",...(context?.interests??[])].filter(Boolean);
 const activity=(context?.activities??[]).join(" ").toLocaleLowerCase();
 const text=explicit.join(" ").toLocaleLowerCase();
 const ranked=careers.map(career=>{
  const words=[career.title,career.interest,...(career.keywords??[])];
  const reasons:string[]=[];
  if(career.interest===selectedInterest) reasons.push("선택한 관심 분야");
  if(goal&&words.some(w=>goal.toLocaleLowerCase().includes(w.toLocaleLowerCase())))reasons.push("입력한 목표 직무와 연결");
  if((context?.interests??[]).some(i=>words.some(w=>i.toLocaleLowerCase().includes(w.toLocaleLowerCase()))))reasons.push("저장한 관심 분야와 연결");
  if(words.some(w=>activity.includes(w.toLocaleLowerCase())))reasons.push("저장한 활동 이력과 연결");
  if(!text&&!activity&&career.trackIds.some(id=>profile.trackIds.includes(id)))reasons.push("학생 트랙과 연결");
  return {...career,reasons};
 }).sort((a,b)=>b.reasons.length-a.reasons.length);
 // Explicit preferences are authoritative: never fill their results with unrelated default careers.
 return explicit.length||activity ? ranked.filter(c=>c.reasons.length>0).slice(0,6) : ranked.filter(c=>["research","planning","content"].includes(c.id));
}
