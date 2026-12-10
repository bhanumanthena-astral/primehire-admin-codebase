import {expect,it,vi,beforeEach} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {MemoryRouter,Routes,Route,useNavigate} from 'react-router-dom';
import {DeveloperAssessments} from '../recruitment/DeveloperAssessments';
import {recruitmentBlob,recruitmentRequest} from '../../lib/recruitmentApi';
vi.mock('../../lib/recruitmentApi',async original=>({...await original<any>(),recruitmentRequest:vi.fn(),recruitmentBlob:vi.fn()}));
const job={jobId:'job',title:'Backend Engineer',jdText:'Build Python services'};
const candidate={applicationId:'app',jobId:'job',candidate:{name:'Candidate'},currentStage:'ASSESSMENT_COMPLETED',assessment:{score:82,status:'completed'},atsScore:75};
beforeEach(()=>{
 vi.clearAllMocks();
 vi.mocked(recruitmentRequest).mockImplementation(async(path,body)=>path==='/applications/shortlist-bulk'
  ? {shortlistedIds:(body as any).applicationIds,failed:[]} as any : {items:[candidate],total:1} as any);
});
const show=(changed=vi.fn())=>render(<MemoryRouter><DeveloperAssessments job={job} canShortlist readOnly={false} onChanged={changed}/></MemoryRouter>);
it('shows a sortable table and sends the developer shortlist decision',async()=>{
 const changed=vi.fn();show(changed);
 fireEvent.click(screen.getByText('Job description'));
 expect(screen.getByText('Build Python services')).toBeVisible();
 expect(await screen.findByRole('table',{name:'Candidate assessments'})).toBeVisible();
 fireEvent.click(await screen.findByRole('button',{name:'Shortlist for interview'}));
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenCalledWith('/applications/shortlist-bulk',{applicationIds:['app']},'POST',expect.any(AbortSignal)));
 await waitFor(()=>expect(changed).toHaveBeenCalled());
 expect(screen.getByText(/1 candidates shortlisted/)).toBeVisible();
});
it('prevents changes in view-as mode and without review permission',async()=>{
 const {rerender}=render(<MemoryRouter><DeveloperAssessments job={job} canShortlist readOnly onChanged={vi.fn()}/></MemoryRouter>);
 expect(await screen.findByRole('button',{name:'Shortlist for interview'})).toBeDisabled();
 expect(screen.getByRole('button',{name:'Select all in range'})).toBeDisabled();
 expect(screen.getByRole('checkbox',{name:'Select Candidate'})).toBeDisabled();
 rerender(<MemoryRouter><DeveloperAssessments job={job} canShortlist={false} readOnly={false} onChanged={vi.fn()}/></MemoryRouter>);
 expect(screen.queryByRole('button',{name:'Shortlist for interview'})).not.toBeInTheDocument();
});
it('sorts each data column on the server and reverses its direction',async()=>{
 show();await screen.findByRole('button',{name:'Shortlist for interview'});
 for(const [label,key] of [['ATS score','ats'],['Pipeline stage','stage'],['Assessment status','status'],['Assessment score','score'],['Candidate','name']]){
  await waitFor(()=>expect(screen.getByRole('button',{name:label})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:label}));
  await waitFor(()=>expect(recruitmentRequest).toHaveBeenLastCalledWith(expect.stringContaining(`sortBy=${key}&descending=false`),undefined,'GET',expect.any(AbortSignal)));
  await waitFor(()=>expect(screen.getByRole('button',{name:label})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:label}));
  await waitFor(()=>expect(recruitmentRequest).toHaveBeenLastCalledWith(expect.stringContaining(`sortBy=${key}&descending=true`),undefined,'GET',expect.any(AbortSignal)));
 }
});
it('uses two accessible range handles and selects matching candidates across all pages',async()=>{
 const matches=Array.from({length:101},(_,index)=>({...candidate,currentStage:'PARSED',assessment:undefined,applicationId:`app${index}`,candidate:{name:`Candidate ${index}`}}));
 vi.mocked(recruitmentRequest).mockImplementation(async(path,body)=>{
  if(path==='/applications/shortlist-bulk')return {shortlistedIds:(body as any).applicationIds,failed:[]} as any;
  const query=new URLSearchParams(path.split('?')[1]);
  return {items:matches.slice(Number(query.get('skip')),Number(query.get('skip'))+Number(query.get('limit'))),total:101} as any;
 });
 show();await screen.findByRole('checkbox',{name:'Select Candidate 0'});
 expect(screen.getByRole('slider',{name:'Minimum ATS score'})).toBeVisible();
 expect(screen.getByRole('slider',{name:'Maximum ATS score'})).toBeVisible();
 fireEvent.change(screen.getByLabelText('Minimum score percentage'),{target:{value:'60'}});
 fireEvent.change(screen.getByLabelText('Maximum score percentage'),{target:{value:'90'}});
 fireEvent.click(screen.getByRole('button',{name:'Select all in range'}));
 const shortlist=await screen.findByRole('button',{name:'Shortlist selected (101)'});
 await waitFor(()=>expect(shortlist).toBeEnabled());
 expect(vi.mocked(recruitmentRequest).mock.calls.some(([path])=>path.includes('scoreField=ats&minimum=60&maximum=90')&&path.includes('skip=100'))).toBe(true);
 fireEvent.click(shortlist);
 await screen.findByText(/101 candidates shortlisted/);
 expect(vi.mocked(recruitmentRequest).mock.calls.filter(([path])=>path==='/applications/shortlist-bulk').map(([,body])=>(body as any).applicationIds.length)).toEqual([100,1]);
});
it('keeps failed selections and reports partial success without hiding the error on refresh',async()=>{
 vi.mocked(recruitmentRequest).mockImplementation(async(path)=>path==='/applications/shortlist-bulk'
  ? {shortlistedIds:['app'],failed:[{applicationId:'changed',message:'Application changed; refresh first'}]} as any
  : {items:[candidate,{...candidate,applicationId:'changed',candidate:{name:'Changed Candidate'}}],total:2} as any);
 show();await screen.findByRole('checkbox',{name:'Select Candidate'});
 fireEvent.click(screen.getByRole('checkbox',{name:'Select candidates on this page'}));
 fireEvent.click(screen.getByRole('button',{name:'Shortlist selected (2)'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Changed Candidate: Application changed');
 await waitFor(()=>expect(screen.getByRole('button',{name:'Shortlist selected (1)'})).toBeEnabled());
 expect(screen.getByRole('alert')).toHaveTextContent('Application changed');
});
it('excludes incomplete assessments from page selection and resets selection on job change',async()=>{
 vi.mocked(recruitmentRequest).mockResolvedValue({items:[candidate,{...candidate,applicationId:'pending',candidate:{name:'Pending Candidate'},currentStage:'ASSESSMENT_PENDING',assessment:{}}],total:2} as any);
 const view=show();await screen.findByRole('checkbox',{name:'Select Candidate'});
 expect(screen.getByRole('checkbox',{name:'Select Pending Candidate'})).toBeDisabled();
 fireEvent.click(screen.getByRole('checkbox',{name:'Select candidates on this page'}));
 expect(screen.getByRole('button',{name:'Shortlist selected (1)'})).toBeEnabled();
 view.rerender(<MemoryRouter><DeveloperAssessments job={{...job,jobId:'other'}} canShortlist readOnly={false} onChanged={vi.fn()}/></MemoryRouter>);
 expect(screen.getByText('0 selected across all pages')).toBeVisible();
});

for(const scoreField of ['ats','assessment'])it(`keeps the ${scoreField} range and sorting after opening a report and returning`,async()=>{
 function Report(){const navigate=useNavigate();return <button onClick={()=>navigate(-1)}>Return to assessments</button>;}
 render(<MemoryRouter><Routes><Route path="/" element={<DeveloperAssessments job={job} canShortlist readOnly={false} onChanged={vi.fn()}/>}/><Route path="/reports/applications/app" element={<Report/>}/></Routes></MemoryRouter>);
 await screen.findByRole('button',{name:'View assessment reports'});
 fireEvent.change(screen.getByLabelText('Score to filter by'),{target:{value:scoreField}});
 fireEvent.change(screen.getByLabelText('Minimum score percentage'),{target:{value:'60'}});
 fireEvent.change(screen.getByLabelText('Maximum score percentage'),{target:{value:'90'}});
 fireEvent.click(screen.getByRole('button',{name:'Apply range'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'ATS score'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'ATS score'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'ATS score'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'View assessment reports'}));
 fireEvent.click(screen.getByRole('button',{name:'Return to assessments'}));
 expect(screen.getByLabelText('Minimum score percentage')).toHaveValue(60);
 expect(screen.getByLabelText('Maximum score percentage')).toHaveValue(90);
 expect(screen.getByLabelText('Score to filter by')).toHaveValue(scoreField);
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenLastCalledWith(expect.stringContaining(`sortBy=ats&descending=false&scoreField=${scoreField}&minimum=60&maximum=90`),undefined,'GET',expect.any(AbortSignal)));
 fireEvent.click(screen.getByRole('button',{name:'Clear range filter'}));
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenLastCalledWith(expect.not.stringContaining('minimum='),undefined,'GET',expect.any(AbortSignal)));
});

it('keeps existing rows visible while a new sort loads',async()=>{
 show();await screen.findByRole('button',{name:'Shortlist for interview'});
 let release:(v:any)=>void=()=>{};
 vi.mocked(recruitmentRequest).mockImplementation(()=>new Promise(resolve=>{release=resolve;}) as any);
 fireEvent.click(screen.getByRole('button',{name:'ATS score'}));
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenCalledWith(expect.stringContaining('sortBy=ats'),undefined,'GET',expect.any(AbortSignal)));
 expect(screen.getByRole('rowheader',{name:/Candidate/})).toBeVisible();
 expect(screen.queryByText('Loading assessments…')).not.toBeInTheDocument();
 expect(screen.getByRole('table',{name:'Candidate assessments'})).toHaveAttribute('aria-busy','true');
 release({items:[],total:0});
 expect(await screen.findByText('No candidates match your filters.')).toBeVisible();
});
it('opens the original PDF resume in a dialog and closes it',async()=>{
 vi.mocked(recruitmentRequest).mockImplementation(async()=>({items:[{...candidate,candidate:{name:'Candidate',hasResume:true}}],total:1}) as any);
 vi.mocked(recruitmentBlob).mockResolvedValue(new Blob(['%PDF-1.4 x'],{type:'application/octet-stream'}));
 (URL as any).createObjectURL=vi.fn(()=>'blob:resume');(URL as any).revokeObjectURL=vi.fn();
 show();
 fireEvent.click(await screen.findByRole('button',{name:'View resume'}));
 expect(await screen.findByRole('dialog',{name:'Resume of Candidate'})).toBeVisible();
 expect(recruitmentBlob).toHaveBeenCalledWith('/applications/app/resume');
 expect(screen.getByTitle('Original resume')).toHaveAttribute('src','blob:resume');
 fireEvent.click(screen.getByRole('button',{name:'Close'}));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('disables View resume when the candidate has no resume',async()=>{
 show();expect(await screen.findByRole('button',{name:'View resume'})).toBeDisabled();
});
it('shows an error when the resume cannot be opened',async()=>{
 vi.mocked(recruitmentRequest).mockImplementation(async()=>({items:[{...candidate,candidate:{name:'Candidate',hasResume:true}}],total:1}) as any);
 vi.mocked(recruitmentBlob).mockRejectedValue(new Error('Resume is unavailable'));
 show();
 fireEvent.click(await screen.findByRole('button',{name:'View resume'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Resume is unavailable');
});
it('rejects a candidate only after a reason is given, and hides Reject without review permission',async()=>{
 const changed=vi.fn();show(changed);
 fireEvent.click(await screen.findByRole('button',{name:'Reject'}));
 const confirm=screen.getByRole('button',{name:'Reject candidate'});
 expect(confirm).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Skills do not match'}});
 fireEvent.click(confirm);
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenCalledWith('/applications/app/reject',{reason:'Skills do not match'}));
 await waitFor(()=>expect(changed).toHaveBeenCalled());
 expect(screen.getByText(/Candidate was rejected/)).toBeVisible();
});
it('does not show Reject without review permission',async()=>{
 render(<MemoryRouter><DeveloperAssessments job={job} canShortlist={false} readOnly={false} onChanged={vi.fn()}/></MemoryRouter>);
 await screen.findByRole('table',{name:'Candidate assessments'});
 expect(screen.queryByRole('button',{name:'Reject'})).not.toBeInTheDocument();
});
