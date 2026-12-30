import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CsvImport } from "./CsvImport";
import { createApiClient } from "../api/client";

afterEach(cleanup);
const row = {line:1,shifted:false,form:{term:"2026-1",courseCode:"SYN-IMPORT-01",title:"합성 이력 과목",credits:"3",category:"major_elective",trackSlot:"",status:"completed"}};
it("엑셀은 미리보기 API만 호출하고 선택 적용 전에는 이력을 바꾸지 않는다",async()=>{
 const apply=vi.fn(),calls:string[]=[];
 const client=createApiClient({fetch:async(url,init)=>{calls.push(String(url));expect(init?.body).toBeInstanceOf(FormData);return new Response(JSON.stringify({rows:[row],encoding:"UTF-8",ignoredColumns:[],warnings:["파일 상태를 확인하세요"]}),{status:200});}});
 render(<CsvImport client={client} studentId="SYN-STU-01" existing={[]} disabled={false} onApply={apply}/>);
 fireEvent.change(screen.getByLabelText("이력 파일 (엑셀·PDF·CSV)"),{target:{files:[new File(["bytes"],"school.xlsx")]}});
 await screen.findByTestId("csv-preview");expect(apply).not.toHaveBeenCalled();expect(calls).toEqual(["/api/history/import-preview"]);
 fireEvent.click(screen.getByRole("button",{name:"고른 1행을 편집본에 넣기"}));expect(apply).toHaveBeenCalledTimes(1);expect(apply.mock.calls[0][0][0].credits).toBe(3);
});
it("PDF 분석 오류를 보여주며 이력은 그대로 둔다",async()=>{
 const apply=vi.fn();const client=createApiClient({fetch:async()=>new Response(JSON.stringify({code:"HISTORY_FILE_UNREADABLE",message:"스캔 PDF는 읽을 수 없습니다.",requestId:"req-test",details:null}),{status:422})});
 render(<CsvImport client={client} studentId="SYN-STU-01" existing={[]} disabled={false} onApply={apply}/>);
 fireEvent.change(screen.getByLabelText("이력 파일 (엑셀·PDF·CSV)"),{target:{files:[new File(["bytes"],"school.pdf")]}});
 await screen.findByText("스캔 PDF는 읽을 수 없습니다.");expect(apply).not.toHaveBeenCalled();expect(screen.queryByTestId("csv-preview")).toBeNull();
 await waitFor(()=>expect((screen.getByLabelText("이력 파일 (엑셀·PDF·CSV)") as HTMLInputElement).disabled).toBe(false));
});
