import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {HiringTemplateSettings} from '../HiringTemplateSettings';
import {ScheduleDialog} from '../recruitment/ScheduleDialog';
import {renderTemplatePreview,workflowRequest} from '../../lib/hiringWorkflow';
import {recruitmentRequest} from '../../lib/recruitmentApi';
import {chooseSelect} from '../../test-select';

let role='admin';
vi.mock('../../lib/authContext',()=>({useAuth:()=>({user:{role}})}));
vi.mock('../../lib/hiringWorkflow',async original=>({...await original<any>(),workflowRequest:vi.fn(),renderTemplatePreview:vi.fn()}));
vi.mock('../../lib/recruitmentApi',async original=>({...await original<any>(),recruitmentRequest:vi.fn()}));
vi.mock('../../lib/googleApi',()=>({googleRequest:vi.fn()}));

const preset={id:'premium-candidate',name:'Premium invitation · candidate',category:'interview_candidate',format:'html',subject:'{{email_heading}} for {{job_title}}',body:'<p>Dear {{candidate_name}}</p>'};
const companyPreset={...preset,id:'premium-company',name:'Premium assignment · interviewer',category:'interview_company',body:'<p>Hello {{interviewer_name}}</p>'};
const candidateTemplate={id:'cand',name:'Designed invite',category:'interview_candidate',format:'html',subject:'Invite {{candidate_name}}',body:'<p>Hi {{candidate_name}}</p>'};
const companyTemplate={id:'staff',name:'Interviewer brief',category:'interview_company',format:'html',subject:'Interview with {{candidate_name}}',body:'<p>{{candidate_name}}</p>'};

beforeEach(()=>{
 vi.resetAllMocks();role='admin';
 vi.mocked(renderTemplatePreview).mockResolvedValue({subject:'Rendered subject',html:'<!DOCTYPE html><p>Rendered body</p>'});
});

function settingsWith(templates:any[]){
 vi.mocked(workflowRequest).mockImplementation(async(path:string,body?:any)=>{
  if(path==='/templates/presets')return {items:[preset,companyPreset]} as any;
  if(path==='/templates/test-send')return {queued:true,to:'a***@example.test'} as any;
  if(body)return {...body,revision:body.expectedRevision+1} as any;
  return {revision:1,templates,defaultRejectionId:null} as any;
 });
}

it('adds a designed candidate interview email, previews it sandboxed and saves it',async()=>{
 settingsWith([]);
 render(<HiringTemplateSettings/>);
 const add=await screen.findByRole('button',{name:'Add candidate interview email'});
 await waitFor(()=>expect(workflowRequest).toHaveBeenCalledWith('/templates/presets'));
 fireEvent.click(add);
 await userEvent.click(screen.getByText(/Candidate interview invitation · Interview invitation · candidate · HTML/));
 expect(screen.getByRole('radio',{name:'Designed HTML'})).toBeChecked();
 expect(screen.getByRole('textbox',{name:'Email body (HTML)'})).toHaveValue(preset.body);
 const frame=await screen.findByTitle('Email preview · Candidate interview invitation');
 expect(frame).toHaveAttribute('sandbox','');
 expect(frame).toHaveAttribute('srcdoc','<!DOCTYPE html><p>Rendered body</p>');
 expect(renderTemplatePreview).toHaveBeenCalledWith(expect.objectContaining({format:'html',category:'interview_candidate'}),{},expect.any(AbortSignal));
 fireEvent.click(screen.getByRole('button',{name:'Save templates'}));
 await waitFor(()=>expect(workflowRequest).toHaveBeenCalledWith('/settings',expect.objectContaining({
  templates:[expect.objectContaining({category:'interview_candidate',format:'html',body:preset.body})]}),'PUT'));
});

it('inserts variables at the cursor and sends a test only to the signed-in admin',async()=>{
 settingsWith([{...candidateTemplate,body:'<p>Hi </p>'}]);
 render(<HiringTemplateSettings/>);
 await userEvent.click(await screen.findByText(/Designed invite/));
 const body=screen.getByRole('textbox',{name:'Email body (HTML)'}) as HTMLTextAreaElement;
 body.setSelectionRange(6,6); // Between "<p>Hi " and "</p>".
 fireEvent.click(within(screen.getByRole('group',{name:'Insert a variable'})).getByRole('button',{name:'candidate_name'}));
 expect(body).toHaveValue('<p>Hi {{candidate_name}}</p>');
 fireEvent.click(screen.getByRole('button',{name:'Send test to me'}));
 await waitFor(()=>expect(workflowRequest).toHaveBeenCalledWith('/templates/test-send',{
  template:{category:'interview_candidate',format:'html',subject:'Invite {{candidate_name}}',body:'<p>Hi {{candidate_name}}</p>'},
  requestId:expect.any(String)}));
});

it('switching to a category without HTML falls back to plain text',async()=>{
 settingsWith([candidateTemplate]);
 render(<HiringTemplateSettings/>);
 await userEvent.click(await screen.findByText(/Designed invite/));
 fireEvent.change(screen.getByLabelText('Category'),{target:{value:'rejection'}});
 expect(screen.queryByRole('radio',{name:'Designed HTML'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Save templates'}));
 await waitFor(()=>expect(workflowRequest).toHaveBeenCalledWith('/settings',expect.objectContaining({
  templates:[expect.objectContaining({category:'rejection',format:'text'})]}),'PUT'));
});

it('shows templates read-only to HR without save, delete or test controls',async()=>{
 role='hr';settingsWith([candidateTemplate]);
 render(<HiringTemplateSettings/>);
 expect(await screen.findByText('Only administrators can change email templates. You can view them here.')).toBeVisible();
 await userEvent.click(await screen.findByText(/Designed invite/));
 expect(screen.getByRole('textbox',{name:'Subject'})).toBeDisabled();
 for(const name of ['Save templates','Delete template','Send test to me','Add template'])
  expect(screen.queryByRole('button',{name})).not.toBeInTheDocument();
 expect(workflowRequest).not.toHaveBeenCalledWith('/templates/presets');
});

it('schedules with company templates for candidate and interviewer and previews real details',async()=>{
 settingsWith([candidateTemplate,companyTemplate]);
 const staff={userId:'rahul',name:'Rahul Developer',role:'technical_interviewer',googleCalendarConnected:false};
 vi.mocked(recruitmentRequest).mockImplementation(async(path:string,body?:any)=>path.startsWith('/staff?')
  ?{items:[staff],total:1,selected:null} as any:{...body,googleCalendarStatus:'not_connected'} as any);
 const saved=vi.fn();
 render(<ScheduleDialog application={{applicationId:'application',currentStage:'ASSESSMENT_COMPLETED',jobTitle:'Backend Engineer',candidate:{name:'Synthetic Candidate'}} as any} onClose={vi.fn()} onSaved={saved}/>);
 await screen.findByRole('option',{name:'Designed invite · designed'});
 await chooseSelect(screen.getByLabelText('Assigned interviewer'),'rahul');
 fireEvent.change(screen.getByLabelText('Interview starts'),{target:{value:'2026-12-14T10:30'}});
 fireEvent.change(screen.getByLabelText('Interview ends'),{target:{value:'2026-12-14T11:30'}});
 fireEvent.change(screen.getByLabelText('Scheduling reason'),{target:{value:'Recruiter approved this interview'}});
 fireEvent.change(screen.getByLabelText('Candidate email template'),{target:{value:'tpl:cand'}});
 fireEvent.change(screen.getByLabelText('Interviewer email template'),{target:{value:'staff'}});
 expect(await screen.findByTitle('Candidate email preview')).toHaveAttribute('sandbox','');
 await waitFor(()=>expect(renderTemplatePreview).toHaveBeenCalledWith(expect.objectContaining({id:'cand'}),expect.objectContaining({
  candidate_name:'Synthetic Candidate',job_title:'Backend Engineer',interviewer_name:'Rahul Developer',
  interview_date:'Monday, 14 December 2026',start_time:'10:30 AM IST',end_time:'11:30 AM IST'}),expect.any(AbortSignal)));
 fireEvent.submit(screen.getByRole('button',{name:/^Schedule interview$/}).closest('form')!);
 await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(recruitmentRequest).toHaveBeenCalledWith('/interviews',expect.objectContaining({
  interviewerId:'rahul',emailTemplate:'standard',candidateInviteTemplateId:'cand',companyInviteTemplateId:'staff'}),'POST');
});

it('keeps the built-in emails when no company template is chosen',async()=>{
 settingsWith([]);
 vi.mocked(recruitmentRequest).mockImplementation(async(path:string,body?:any)=>path.startsWith('/staff?')
  ?{items:[{userId:'rahul',name:'Rahul Developer',role:'technical_interviewer'}],total:1,selected:null} as any:{...body} as any);
 const saved=vi.fn();
 render(<ScheduleDialog application={{applicationId:'application',currentStage:'ASSESSMENT_COMPLETED',candidate:{name:'Synthetic Candidate'}} as any} onClose={vi.fn()} onSaved={saved}/>);
 await chooseSelect(screen.getByLabelText('Assigned interviewer'),'rahul');
 fireEvent.change(screen.getByLabelText('Interview starts'),{target:{value:'2026-12-14T10:30'}});
 fireEvent.change(screen.getByLabelText('Interview ends'),{target:{value:'2026-12-14T11:30'}});
 fireEvent.change(screen.getByLabelText('Scheduling reason'),{target:{value:'Recruiter approved this interview'}});
 fireEvent.change(screen.getByLabelText('Candidate email template'),{target:{value:'brief'}});
 expect(screen.getByRole('region',{name:'Interview invitation preview'})).toBeVisible();
 fireEvent.submit(screen.getByRole('button',{name:/^Schedule interview$/}).closest('form')!);
 await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(recruitmentRequest).toHaveBeenCalledWith('/interviews',expect.objectContaining({
  emailTemplate:'brief',candidateInviteTemplateId:null,companyInviteTemplateId:null}),'POST');
 expect(renderTemplatePreview).not.toHaveBeenCalled();
});
