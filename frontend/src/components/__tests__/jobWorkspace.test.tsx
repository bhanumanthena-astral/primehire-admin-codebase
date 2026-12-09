import React from 'react';
import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {JobWorkspace} from '../JobWorkspace';
import {JobAssessmentCandidates} from '../JobAssessmentCandidates';
import {fetchJobDetail,sendAssessments} from '../../lib/hiringApi';
import {recruitmentRequest} from '../../lib/recruitmentApi';
vi.mock('../JobDetailsPage',()=>({default:({jobId,onUpload,onShowApplications,onLoaded}:any)=>{
 React.useEffect(()=>{void fetchJobDetail(jobId).then(value=>onLoaded(value.job));},[jobId,onLoaded]);
 return <><button onClick={onUpload}>Upload within job</button><button onClick={onShowApplications}>Show applications</button></>;
}}));
vi.mock('../JobApplicationsPage',()=>({JobApplicationsPage:({job,onBack}:any)=><section><p>Applications scope: {job.jobId}</p><button onClick={onBack}>Back to job</button></section>}));
vi.mock('../ResumeIntakePage',()=>({default:({scopedJob}:any)=><p>Resume scope: {scopedJob.jobId}</p>}));
vi.mock('../recruitment/RecruitmentWorkspace',()=>({RecruitmentWorkspace:({scopedJobId}:any)=><p>Schedule scope: {scopedJobId}</p>}));
vi.mock('../../lib/authContext',()=>({useAuth:()=>({user:{role:'super_admin'}})}));
vi.mock('../../lib/hiringApi',()=>({fetchJobDetail:vi.fn(),sendAssessments:vi.fn(),transitionApplication:vi.fn(),syncJobAssessmentResults:vi.fn(),fetchEmailMode:()=>Promise.resolve({dryRun:true})}));
vi.mock('../../lib/resumeIntakeApi',()=>({intakeGet:()=>Promise.resolve({enabled:true})}));
vi.mock('../../lib/recruitmentApi',async original=>({...await original<any>(),recruitmentRequest:vi.fn()}));
const job:any={jobId:'job-a',jobKey:'A',title:'Engineer',status:'open',assessmentJobId:'assessment-a'};
it('searches names and emails across pages, resets selections and retains the filter on refresh',async()=>{
 const rows=[{applicationId:'app-a',candidate:{name:'Zoe'},currentStage:'SHORTLISTED',atsScore:85}];
 vi.mocked(recruitmentRequest).mockImplementation(async path=>({items:path.includes('&search=')?[]:rows,total:path.includes('&search=')?0:51}) as any);
 render(<JobAssessmentCandidates job={job} onChooseAssessment={vi.fn()}/>);
 await screen.findByText('Zoe');fireEvent.click(screen.getByRole('button',{name:'Next page'}));
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenCalledWith('/applications?jobId=job-a&skip=50&limit=50&invitationCandidates=true&includeInvitedCandidates=false&sortBy=name&descending=false',undefined,'GET',expect.any(AbortSignal)));
 await screen.findByText('Zoe');fireEvent.click(screen.getByRole('checkbox',{name:'Select Zoe'}));
 expect(screen.getByRole('button',{name:'Confirm / shortlist selected (1)'})).toBeEnabled();
 fireEvent.change(screen.getByRole('searchbox',{name:'Search candidates by name or email'}),{target:{value:' alex+test@example.test '}});
 expect(screen.getByRole('button',{name:'Download candidate list'})).toBeDisabled();
 expect(screen.getByRole('button',{name:'Confirm / shortlist selected (0)'})).toBeDisabled();
 const filtered='/applications?jobId=job-a&skip=0&limit=50&invitationCandidates=true&includeInvitedCandidates=false&sortBy=name&descending=false&search=alex%2Btest%40example.test';
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenCalledWith(filtered,undefined,'GET',expect.any(AbortSignal)));
 expect(await screen.findByText('No candidates match your search.')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Refresh results'}));
 await waitFor(()=>expect(vi.mocked(recruitmentRequest).mock.calls.filter(([path])=>path===filtered).length).toBeGreaterThan(1));
 fireEvent.click(screen.getByRole('button',{name:'Clear search'}));
 expect(await screen.findByText('Zoe')).toBeVisible();
 expect(screen.getByRole('searchbox')).toHaveValue('');
});
it('changes the assessment candidate page size and resets to the first page',async()=>{
 vi.mocked(recruitmentRequest).mockResolvedValue({items:[{applicationId:'app-a',candidate:{name:'Zoe'},currentStage:'SHORTLISTED'}],total:120} as any);
 render(<JobAssessmentCandidates job={job} onChooseAssessment={vi.fn()}/>);
 await screen.findByText('Zoe');
 expect(screen.getByRole('combobox',{name:'Candidates per page'}).compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Next page'}));
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenCalledWith(expect.stringContaining('skip=50&limit=50'),undefined,'GET',expect.any(AbortSignal)));
 fireEvent.change(screen.getByRole('combobox',{name:'Candidates per page'}),{target:{value:'100'}});
 await waitFor(()=>expect(recruitmentRequest).toHaveBeenCalledWith(expect.stringContaining('skip=0&limit=100'),undefined,'GET',expect.any(AbortSignal)));
 expect(screen.getByText(/Page 1 of 2/)).toBeVisible();
});
it('downloads the filtered candidate list across API pages',async()=>{
 const create=vi.fn(()=> 'blob:csv');const revoke=vi.fn();
 Object.defineProperty(URL,'createObjectURL',{configurable:true,value:create});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:revoke});
 const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
 vi.mocked(recruitmentRequest).mockImplementation(async path=>({items:Array.from({length:path.includes('limit=100')&&!path.includes('skip=100')?100:1},(_,i)=>({applicationId:`app-${i}`,candidate:{name:'Zoe',email:'z***@example.test'},currentStage:'SHORTLISTED'})),total:path.includes('limit=100')?101:1}) as any);
 render(<JobAssessmentCandidates job={job} onChooseAssessment={vi.fn()}/>);
 await screen.findByText('Zoe');fireEvent.click(screen.getByRole('button',{name:'Download candidate list'}));
 await waitFor(()=>expect(vi.mocked(recruitmentRequest).mock.calls.some(([path])=>path.includes('skip=100&limit=100'))).toBe(true));
 expect(create).toHaveBeenCalledOnce();expect(click).toHaveBeenCalledOnce();expect(revoke).toHaveBeenCalledWith('blob:csv');click.mockRestore();
});
beforeEach(()=>{vi.clearAllMocks();vi.mocked(fetchJobDetail).mockResolvedValue({job} as any);vi.mocked(recruitmentRequest).mockResolvedValue({items:[{applicationId:'app-a',candidate:{name:'Zoe'},currentStage:'SHORTLISTED',atsScore:85,assessment:{score:75,status:'completed'}},{applicationId:'app-b',candidate:{name:'Amy'},currentStage:'PARSED',atsScore:65}],total:2});});
it('keeps resume and scheduling stages under the job and supports exit',async()=>{
 const exit=vi.fn();render(<JobWorkspace jobId="job-a" onBack={exit} onChanged={()=>{}} onDeleted={()=>{}} renderAssessments={j=><p>Assessment scope: {j.jobId}</p>}/>);
 await screen.findByRole('heading',{name:'Engineer'});fireEvent.click(screen.getByText('Upload within job'));expect(await screen.findByText('Resume scope: job-a')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'3. Assessments'}));expect(await screen.findByText('Assessment scope: job-a')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'5. Interview scheduling'}));expect(await screen.findByText('Schedule scope: job-a')).toBeInTheDocument();
 expect(fetchJobDetail).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByRole('button',{name:'Back to jobs'}));expect(exit).toHaveBeenCalledOnce();
});
it('shows scores, selects explicit candidates and queues invitations after confirmation',async()=>{
 vi.mocked(sendAssessments).mockResolvedValue({accepted:1,total:1,items:[{applicationId:'app-a',result:'accepted'}]} as any);
 render(<JobWorkspace jobId="job-a" onBack={()=>{}} onChanged={()=>{}} onDeleted={()=>{}} renderAssessments={(_,open)=><button onClick={()=>open?.({id:"assessment-a",jobTitle:"Engineer"} as any)}>View table</button>}/>);await screen.findByRole('heading',{name:'Engineer'});
 fireEvent.click(screen.getByRole('button',{name:'3. Assessments'}));fireEvent.click(await screen.findByRole('button',{name:'View table'}));await screen.findByText('Zoe');expect(screen.getByText('85')).toBeInTheDocument();expect(screen.getByText('75')).toBeInTheDocument();
 expect(vi.mocked(recruitmentRequest).mock.calls[0][0]).toContain('jobId=job-a');
 fireEvent.click(screen.getByRole('checkbox',{name:'Select Amy'}));fireEvent.click(screen.getByRole('button',{name:'Send email invitations'}));expect(sendAssessments).not.toHaveBeenCalled();
 expect(screen.getByRole('button',{name:'Confirm action'})).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Invitation template'),{target:{value:'tpl-invite'}});
 fireEvent.click(screen.getByRole('button',{name:'Confirm action'}));await waitFor(()=>expect(sendAssessments).toHaveBeenCalledWith(['app-b'],false,expect.objectContaining({id:'tpl-invite'})));
 fireEvent.click(screen.getByRole('button',{name:'WhatsApp (paid add-on)'}));expect(await screen.findByText('WhatsApp invitations cost extra')).toBeInTheDocument();expect(screen.getByRole('button',{name:'A manager can turn this on after the price per message is set up'})).toBeDisabled();
});

it('opens the complete applications directory inside the job and returns to details',async()=>{
 render(<JobWorkspace jobId="job-a" onBack={()=>{}} onChanged={()=>{}} onDeleted={()=>{}} renderAssessments={(_,open)=><button onClick={()=>open?.({id:"assessment-a",jobTitle:"Engineer"} as any)}>View table</button>}/>);
 await screen.findByRole('heading',{name:'Engineer'});fireEvent.click(screen.getByRole('button',{name:'Show applications'}));
 expect(await screen.findByText('Applications scope: job-a')).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'Back to job'}));
 expect(await screen.findByRole('button',{name:'Show applications'})).toBeVisible();
});

it('generates links separately without requesting email delivery',async()=>{
 vi.mocked(sendAssessments).mockResolvedValue({accepted:1,total:1,items:[{applicationId:'app-a',result:'accepted'}]} as any);
 render(<JobWorkspace jobId="job-a" onBack={()=>{}} onChanged={()=>{}} onDeleted={()=>{}} renderAssessments={(_,open)=><button onClick={()=>open?.({id:"assessment-a",jobTitle:"Engineer"} as any)}>View table</button>}/>);
 await screen.findByRole('heading',{name:'Engineer'});
 fireEvent.click(screen.getByRole('button',{name:'3. Assessments'}));fireEvent.click(await screen.findByRole('button',{name:'View table'}));await screen.findByText('Zoe');
 fireEvent.click(screen.getByRole('checkbox',{name:'Select Amy'}));fireEvent.click(screen.getByRole('button',{name:'Generate links'}));
 expect(await screen.findByText('Create assessment links without sending them?')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Confirm action'}));await waitFor(()=>expect(sendAssessments).toHaveBeenCalledWith(['app-b'],true));
});

it('routes an unlinked job to assessment selection',async()=>{
 vi.mocked(fetchJobDetail).mockResolvedValue({job:{...job,assessmentJobId:null}} as any);
 render(<JobWorkspace jobId="job-a" onBack={()=>{}} onChanged={()=>{}} onDeleted={()=>{}} renderAssessments={(_,open)=><><p>Assessment selector stage</p><button onClick={()=>open?.({id:"assessment-a",jobTitle:"Engineer"} as any)}>View table</button></>}/>);
 await screen.findByRole('heading',{name:'Engineer'});fireEvent.click(screen.getByRole('button',{name:'3. Assessments'}));fireEvent.click(await screen.findByRole('button',{name:'View table'}));
 await screen.findByText('Zoe');expect(screen.getByRole('button',{name:'Generate links'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Choose assessment'}));expect(await screen.findByText('Assessment selector stage')).toBeVisible();
});

it('shows shortened link and password and copies their full values',async()=>{
 const link='https://assessment.example.test/opaque-candidate-token';const password='PrivateCode123';
 const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 vi.mocked(recruitmentRequest).mockResolvedValue({items:[{applicationId:'app-a',candidate:{name:'Zoe'},currentStage:'SHORTLISTED',assessment:{status:'link_created',link,password}}],total:1});
 render(<JobWorkspace jobId="job-a" onBack={()=>{}} onChanged={()=>{}} onDeleted={()=>{}} renderAssessments={(_,open)=><button onClick={()=>open?.({id:"assessment-a",jobTitle:"Engineer"} as any)}>View table</button>}/>);
 await screen.findByRole('heading',{name:'Engineer'});fireEvent.click(screen.getByRole('button',{name:'3. Assessments'}));fireEvent.click(await screen.findByRole('button',{name:'View table'}));await screen.findByText('Zoe');
 expect(screen.getByText(`Link: ${link.slice(0,Math.ceil(link.length/2))}…`)).toBeVisible();
 expect(screen.getByText(`Password: ${password.slice(0,Math.ceil(password.length/2))}••••`)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Copy password'}));await waitFor(()=>expect(writeText).toHaveBeenCalledWith(password));
 fireEvent.click(screen.getByRole('button',{name:'Copy link'}));await waitFor(()=>expect(writeText).toHaveBeenCalledWith(link));
});

it('includes candidates awaiting their first invitation in the assessment stage',async()=>{
 const row={applicationId:'app-new',candidate:{name:'Awaiting invitation'},currentStage:'SHORTLISTED',atsScore:75};
 vi.mocked(recruitmentRequest).mockResolvedValue({items:[row],total:1} as any);
 render(<JobAssessmentCandidates job={job} pipelineStage="linksSent" embedded onChooseAssessment={vi.fn()}/>);
 await screen.findByText('Awaiting invitation');
 const calls=vi.mocked(recruitmentRequest).mock.calls.filter(([path])=>path.startsWith('/applications?'));
 expect(calls.at(-1)?.[0]).not.toContain('pipelineStage=linksSent');
 fireEvent.click(screen.getByRole('button',{name:'Select all in range'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Confirm / shortlist selected (1)'})).toBeEnabled());
});

it('replaces the previous selection with only scored candidates inside the new range',async()=>{
 const rows=[0,1,100,null].map((atsScore,i)=>({applicationId:String(i),candidate:{name:'Candidate '+i},currentStage:'PARSED',atsScore}));
 vi.mocked(recruitmentRequest).mockResolvedValue({items:rows,total:rows.length} as any);
 render(<JobAssessmentCandidates job={job} embedded onChooseAssessment={vi.fn()}/>);
 await screen.findByText('Candidate 0');
 const select=screen.getByRole('button',{name:'Select all in range'});
 fireEvent.click(select);
 await screen.findByRole('button',{name:'Confirm / shortlist selected (3)'});
 fireEvent.keyDown(screen.getByRole('slider',{name:'Minimum Match score range'}),{key:'ArrowRight'});
 await waitFor(()=>expect(select).toBeEnabled());
 fireEvent.click(select);
 await screen.findByRole('button',{name:'Confirm / shortlist selected (2)'});
 expect(screen.getByRole('checkbox',{name:'Select Candidate 1'})).toBeChecked();
 expect(screen.getByRole('checkbox',{name:'Select Candidate 2'})).toBeChecked();
});

it('hides invited candidates by default and never selects them when included',async()=>{
 let count=10;
 const rows=()=>Array.from({length:count},(_,i)=>({applicationId:'app-'+i,candidate:{name:'Person '+i},currentStage:'SHORTLISTED',atsScore:80,invitation:{status:i<5?'invited':'not_invited',canInvite:i>=5,sentAt:i<5?'2026-11-01T10:00:00Z':undefined}}));
 vi.mocked(recruitmentRequest).mockImplementation(async path=>{
  const all=path.includes('includeInvitedCandidates=true');const items=rows().filter((_,i)=>all||i>=5);
  return {items,total:items.length,eligibleTotal:count-5} as any;
 });
 render(<JobAssessmentCandidates job={job} pipelineStage="linksSent" embedded onChooseAssessment={vi.fn()}/>);
 await screen.findByText('Person 5');
 const toggle=screen.getByRole('switch',{name:'Include Invited Candidates'});
 expect(toggle).not.toBeChecked();expect(screen.queryByText('Person 0')).not.toBeInTheDocument();
 expect(screen.getByText(/5 candidates.*5 eligible/)).toBeVisible();
 count=13;fireEvent.click(screen.getByRole('button',{name:'Refresh results'}));
 expect(await screen.findByText('Person 12')).toBeVisible();expect(screen.getByText(/8 candidates.*8 eligible/)).toBeVisible();
 fireEvent.click(toggle);expect(await screen.findByText('Person 0')).toBeVisible();
 expect(screen.getByText(/13 candidates.*8 eligible/)).toBeVisible();
 expect(screen.getByRole('checkbox',{name:'Select Person 0'})).toHaveAttribute('aria-disabled','true');
 fireEvent.click(screen.getByRole('checkbox',{name:'Select candidates on this page'}));
 expect(screen.getByRole('button',{name:'Confirm / shortlist selected (8)'})).toBeEnabled();
 expect(sendAssessments).not.toHaveBeenCalled();
 fireEvent.click(toggle);await waitFor(()=>expect(screen.queryByText('Person 0')).not.toBeInTheDocument());
 expect(screen.getByRole('button',{name:'Confirm / shortlist selected (0)'})).toBeDisabled();
});
