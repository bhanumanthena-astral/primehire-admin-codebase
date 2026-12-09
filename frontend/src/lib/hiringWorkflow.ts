import {authFetch} from './authFetch';
export async function workflowRequest<T=any>(path:string,body?:unknown,method=body===undefined?'GET':'POST'):Promise<T>{
 const res=await authFetch('/api/hiring-workflow'+path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 const data=await res.json();if(!res.ok)throw new Error(typeof data.detail==='string'?data.detail:'Something went wrong. Please try again.');
 return data;
}
export const SOURCE_LABELS:Record<string,string>={unknown:'Unknown',local:'From laptop',linkedin:'LinkedIn',naukri:'Naukri',indeed:'Indeed',wellfound:'Wellfound',career_portal:'Company Career Portal',referral:'Employee Referral',agency:'Agency / External Recruiter',email:'Email',other:'Other'};
export const sourceLabel=(value?:string)=>SOURCE_LABELS[value||'unknown']||'Unknown';
export type HiringTemplateCategory='rejection'|'candidate_reminder'|'company_reminder'|'report_share'|'interview_candidate'|'interview_company';
export type TemplateFormat='text'|'html';
export type HiringTemplate={id:string;name:string;category:HiringTemplateCategory;subject:string;body:string;format?:TemplateFormat};
export type TemplatePreset=HiringTemplate&{format:TemplateFormat};
export type RenderedEmail={subject:string;html:string};
/** Categories that may use the sanitized HTML format (server enforces the same list). */
export const HTML_TEMPLATE_CATEGORIES:HiringTemplateCategory[]=['interview_candidate','interview_company','candidate_reminder','company_reminder'];
export const TEMPLATE_CATEGORY_LABELS:Record<HiringTemplateCategory,string>={
 interview_candidate:'Interview invitation · candidate',interview_company:'Interview invitation · interviewer',
 candidate_reminder:'Candidate-side reminder',company_reminder:'Company-side reminder',
 rejection:'Rejection Email',report_share:'Sharing reports inside your company',
};
export const TEMPLATE_VARIABLES=['candidate_name','interviewer_name','job_title','round_type','interview_date','start_time','end_time','meeting_link','location','company_name','recruiter_name','email_heading'];
export const canManageTemplates=(role?:string)=>role==='admin'||role==='super_admin';
/** Server-rendered, sanitized preview. Values are optional overrides of the sample data. */
export function renderTemplatePreview(template:Pick<HiringTemplate,'category'|'subject'|'body'|'format'>,values:Record<string,string>={},signal?:AbortSignal):Promise<RenderedEmail>{
 const clean=Object.fromEntries(Object.entries(values).filter(([key,value])=>TEMPLATE_VARIABLES.includes(key)&&typeof value==='string'&&value.trim()).map(([key,value])=>[key,value.slice(0,300)]));
 return workflowRequestWithSignal('/templates/preview',{template:{category:template.category,format:template.format||'text',subject:template.subject,body:template.body},values:clean},signal);
}
async function workflowRequestWithSignal<T>(path:string,body:unknown,signal?:AbortSignal):Promise<T>{
 const res=await authFetch('/api/hiring-workflow'+path,{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await res.json();if(!res.ok)throw new Error(typeof data.detail==='string'?data.detail:'We could not render the preview.');
 return data;
}
export type HiringPreferences={revision:number;templates:HiringTemplate[];defaultRejectionId:string|null};
export type Trait={id:string;name:string;description:string;active:boolean};
export type TraitConfiguration={revision:number;traits:Trait[]};
export function templatePreview(value:string,fields:Record<string,string>={}):string{
 const samples:Record<string,string>={
  candidate_name:'Example candidate',job_title:'Example opening',company:'Your company',company_name:'Your company',
  application_reference:'Example application',hr_contact:'Your HR team',report_summary:'Technical and Managerial report summaries',
  round_type:'Technical',start_time:'Selected interview time',end_time:'Selected interview end time',meeting_link:'Selected meeting link',
  interviewer_name:'Assigned interviewer',interview_date:'Selected interview date',location:'Interview location',
  recruiter_name:'Your recruitment team',email_heading:'Interview invitation',
 };
 return value.replace(/\{\{(\w+)\}\}/g,(token,key)=>fields[key]??samples[key]??token);
}
