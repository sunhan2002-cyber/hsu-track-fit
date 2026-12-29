import {describe,it,expect} from "vitest";
import {careerMatches} from "./careerMatching";
import type {RecommendationData} from "./model";
const p={studentId:"S",cohortYear:2024,trackIds:["SYN-TRACK-01"],goal:null};
const data:RecommendationData={kind:"connected",observed:[],courses:[],graduation:null};
describe("saved career personalization",()=>{
 it("no declared preference offers broad exploration rather than only the original three",()=>expect(careerMatches(p,data,"")).toHaveLength(14));
 it("political history replaces unrelated default roles",()=>{
  const result=careerMatches(p,{...data,careerContext:{goal:"정치",interests:["정책"],activities:[]}},"");
  expect(result.length).toBeGreaterThan(0);expect(result.every(x=>x.interest==="정치·정책")).toBe(true);expect(result.some(x=>x.id==="research")).toBe(false);
 });
 it("unmapped goals do not receive unrelated jobs",()=>expect(careerMatches(p,{...data,careerContext:{goal:"항해사",interests:[],activities:[]}},"")).toEqual([]));
 it("activities are used even without a goal",()=>expect(careerMatches(p,{...data,careerContext:{goal:null,interests:[],activities:["국회 정책 보고서 작성"]}},"").some(x=>x.id==="policy")).toBe(true));
 it("switching to a design interest offers design",()=>expect(careerMatches(p,data,"디자인").some(x=>x.id==="design")).toBe(true));
});
