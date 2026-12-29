import {afterEach,it,expect,vi} from "vitest";
import {cleanup,render,screen,fireEvent,within} from "@testing-library/react";
import {AddItemForm} from "./PlanForms";
afterEach(cleanup);
it("search and category compose; changing filters clears stale selection",()=>{
 const base={credits:3,sourceStatus:"verified",applicabilityStatus:"needs_review"};
 const add=vi.fn();render(<AddItemForm catalog={{courses:[{...base,courseId:"GEN1",title:"사고와 표현",category:"liberal_required"},{...base,courseId:"CSE1",title:"컴퓨터 구조",category:"major_required"},{...base,courseId:"GEN2",title:"정치와 사회",category:"liberal_elective"}],rules:[],calendar:[]}} terms={[]} disabled={false} problem={()=>null} onAdd={add}/>);
 fireEvent.change(screen.getByRole("searchbox",{name:"과목 검색"}),{target:{value:"정치"}});
 expect(within(screen.getByRole("combobox",{name:"과목"})).getAllByRole("option")).toHaveLength(2);
 expect(screen.queryByRole("option",{name:/사고와 표현/})).toBeNull();
 fireEvent.change(screen.getByRole("combobox",{name:"과목"}),{target:{value:"GEN2"}});
 fireEvent.change(screen.getByRole("combobox",{name:"이수구분"}),{target:{value:"major_required"}});
 expect((screen.getByRole("combobox",{name:"과목"}) as HTMLSelectElement).value).toBe("");
 expect(screen.getByText(/검색 결과 0개/)).toBeTruthy();
 fireEvent.change(screen.getByRole("searchbox",{name:"과목 검색"}),{target:{value:"cse1"}});
 expect(screen.getByRole("option",{name:/컴퓨터 구조/})).toBeTruthy();
});
