import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {SchoolRecordsImport} from './SchoolRecordsImport';
const {request}=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../session/SessionProvider',()=>({useSession:()=>({api:{request}})}));
afterEach(cleanup);beforeEach(()=>request.mockReset());
it('학교 조회는 미리보기만 하고 비밀번호를 지우며 확인 후에만 저장한다',async()=>{
 const saved=vi.fn();request.mockResolvedValueOnce({token:'preview-test',grades:{summary:{gpa:3.6,earnedCredits:3},courses:[{term:'2026-S',courseCode:'SYN-X',title:'합성 계절 과목',credits:3,grade:'A+',status:'completed'}]},points:{totalPoints:1000,recognizedPoints:800}}).mockResolvedValueOnce({status:'ready'});
 render(<SchoolRecordsImport studentId="SYN-STU-01" version={2} disabled={false} onSaved={saved}/>);
 fireEvent.change(screen.getByLabelText('학교 학번'),{target:{value:'synthetic-student'}});fireEvent.change(screen.getByLabelText('학교 비밀번호'),{target:{value:'synthetic-password'}});
 fireEvent.click(screen.getByRole('button',{name:'학교 자료 조회'}));await screen.findByTestId('school-preview');
 expect(request).toHaveBeenCalledTimes(1);expect(saved).not.toHaveBeenCalled();expect((screen.getByLabelText('학교 비밀번호')as HTMLInputElement).value).toBe('');
 expect(screen.getByTestId('school-preview').textContent).toContain('2026학년도 하계 계절학기');
 fireEvent.click(screen.getByRole('button',{name:'확인 후 학교 자료 저장'}));await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(request.mock.calls[1][1].body).toEqual({studentId:'SYN-STU-01',expectedHistoryVersion:2,token:'preview-test'});
});
it('학교 조회 실패는 오류를 표시하고 저장 요청을 하지 않는다',async()=>{
 request.mockRejectedValueOnce(new Error('학교 조회에 실패했습니다.'));
 render(<SchoolRecordsImport studentId="SYN-STU-01" version={0} disabled={false} onSaved={vi.fn()}/>);
 fireEvent.submit(screen.getByRole('button',{name:'학교 자료 조회'}).closest('form')!);
 await screen.findByRole('alert');expect(request).toHaveBeenCalledTimes(1);expect(screen.queryByTestId('school-preview')).toBeNull();
});
