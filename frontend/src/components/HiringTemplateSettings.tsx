import {toast} from '@/components/ui/toast';
import {CheckCircle2,Loader2,Send} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {
 workflowRequest,templatePreview,canManageTemplates,HTML_TEMPLATE_CATEGORIES,TEMPLATE_CATEGORY_LABELS,TEMPLATE_VARIABLES,
 type HiringPreferences,type HiringTemplate,type TemplatePreset,
} from '../lib/hiringWorkflow';
import {useAuth} from '../lib/authContext';
import {EmailPreviewFrame} from './EmailPreviewFrame';

const categories=TEMPLATE_CATEGORY_LABELS;
const PRESET_SIDE:Record<string,string>={interview_candidate:'interview_candidate',candidate_reminder:'interview_candidate',interview_company:'interview_company',company_reminder:'interview_company'};

function TemplateEditor({template,busy,canEdit,isDefault,presets,onChange,onDelete,onDefault}:{
 template:HiringTemplate;busy:boolean;canEdit:boolean;isDefault:boolean;presets:TemplatePreset[];
 onChange:(patch:Partial<HiringTemplate>)=>void;onDelete:()=>void;onDefault:()=>void;
}){
 const [open,setOpen]=useState(false),[testing,setTesting]=useState(false);
 const body=useRef<HTMLTextAreaElement>(null);
 const htmlCapable=HTML_TEMPLATE_CATEGORIES.includes(template.category);
 const format=htmlCapable?template.format||'text':'text';
 const designs=presets.filter(preset=>preset.category===PRESET_SIDE[template.category]);
 const locked=busy||!canEdit;
 function insertVariable(name:string){
  const token=`{{${name}}}`,area=body.current,value=template.body;
  const start=area?.selectionStart??value.length,end=area?.selectionEnd??value.length;
  onChange({body:value.slice(0,start)+token+value.slice(end)});
  requestAnimationFrame(()=>{if(area){area.focus();area.setSelectionRange(start+token.length,start+token.length);}});
 }
 function applyDesign(id:string){
  const design=designs.find(item=>item.id===id);if(!design)return;
  if(template.body.trim()&&!window.confirm('Replace the current subject and message with this design?'))return;
  onChange({format:'html',subject:design.subject,body:design.body});
 }
 async function sendTest(){
  setTesting(true);
  try{
   const result=await workflowRequest<{to:string}>('/templates/test-send',{template:{category:template.category,format,subject:template.subject,body:template.body},requestId:crypto.randomUUID()});
   toast.success('Test email queued',{description:`It will arrive at ${result.to||'your email address'} shortly, filled with sample details.`});
  }catch(e){toast.error('We could not send the test email',{description:(e as Error).message});}
  finally{setTesting(false);}
 }
 return <details className="rounded-xl border p-4" onToggle={e=>setOpen((e.currentTarget as HTMLDetailsElement).open)}>
  <summary className="cursor-pointer font-semibold">{template.name} · {categories[template.category]}{format==='html'?' · HTML':''}{isDefault?' · Default rejection email':''}</summary>
  <div className="mt-4 grid gap-3">
   <label>Name<Input disabled={locked} value={template.name} onChange={e=>onChange({name:e.target.value})}/></label>
   <label>Category<select disabled={locked} className="block rounded border bg-background p-2" value={template.category} onChange={e=>{
    const category=e.target.value as HiringTemplate['category'];
    onChange({category,...(HTML_TEMPLATE_CATEGORIES.includes(category)?{}:{format:'text'})});
   }}>{Object.entries(categories).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   {htmlCapable&&<fieldset className="space-y-2 rounded-lg border p-3" disabled={locked}>
    <legend className="px-1 text-sm font-medium">Email format</legend>
    <div className="flex flex-wrap gap-4 text-sm">
     <label className="flex items-center gap-2"><input type="radio" name={'format-'+template.id} checked={format==='text'} onChange={()=>onChange({format:'text'})}/>Plain text (we add a clean layout)</label>
     <label className="flex items-center gap-2"><input type="radio" name={'format-'+template.id} checked={format==='html'} onChange={()=>onChange({format:'html'})}/>Designed HTML</label>
    </div>
    {format==='html'&&canEdit&&designs.length>0&&<label className="block text-sm">Start from a design
     <select aria-label="Start from a design" className="mt-1 block w-full rounded border bg-background p-2" value="" onChange={e=>applyDesign(e.target.value)}>
      <option value="">Choose a ready-made design…</option>{designs.map(design=><option key={design.id} value={design.id}>{design.name}</option>)}
     </select></label>}
    {format==='html'&&<p className="text-xs text-muted-foreground">For safety, scripts, forms, embedded frames and unsafe links are removed when you save. Use inline styles and tables; email apps such as Gmail and Outlook ignore style sheets.</p>}
   </fieldset>}
   <label>Subject<Input disabled={locked} value={template.subject} onChange={e=>onChange({subject:e.target.value})}/></label>
   {canEdit&&htmlCapable&&<div className="flex flex-wrap items-center gap-1.5" aria-label="Insert a variable" role="group">
    <span className="text-xs text-muted-foreground">Insert:</span>
    {TEMPLATE_VARIABLES.map(name=><Button key={name} type="button" size="sm" variant="outline" className="h-7 px-2 font-mono text-[0.6875rem]" disabled={busy} onClick={()=>insertVariable(name)}>{name}</Button>)}
   </div>}
   <label>{format==='html'?'Email body (HTML)':'Email body'}<Textarea ref={body} disabled={locked} rows={format==='html'?14:6} className={format==='html'?'font-mono text-xs':''} value={template.body} onChange={e=>onChange({body:e.target.value})}/></label>
   {htmlCapable&&<p className="text-xs text-muted-foreground">Wrap optional parts in a section such as {'{{#meeting_link}} … {{/meeting_link}}'}; it is left out when that detail is empty.</p>}
   {htmlCapable
    ?(open&&<EmailPreviewFrame template={{...template,format}} label={'Email preview · '+template.name}/>)
    :<details><summary>Email preview</summary><p className="text-xs text-muted-foreground">Example values</p><h3>{templatePreview(template.subject)}</h3><p className="whitespace-pre-wrap">{templatePreview(template.body)}</p></details>}
   {canEdit&&<div className="flex flex-wrap gap-2">
    {template.category==='rejection'&&<Button variant="outline" disabled={busy} onClick={onDefault}>Set as Default Rejection Email</Button>}
    {htmlCapable&&<Button type="button" variant="outline" disabled={busy||testing||!template.subject.trim()||!template.body.trim()} onClick={()=>void sendTest()}>
     {testing?<Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin"/>:<Send aria-hidden="true" className="mr-2 h-4 w-4"/>}{testing?'Sending test…':'Send test to me'}</Button>}
    <Button variant="outline" disabled={busy} onClick={onDelete}>Delete template</Button>
   </div>}
  </div>
 </details>;
}

export function HiringTemplateSettings(){
 const {user}=useAuth();
 const canEdit=canManageTemplates(user?.role);
 const [settings,setSettings]=useState<HiringPreferences|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [presets,setPresets]=useState<TemplatePreset[]>([]);
 useEffect(()=>{void workflowRequest('/settings').then(setSettings).catch(e=>setError(e.message));},[]);
 useEffect(()=>{if(!canEdit)return;void workflowRequest<{items?:TemplatePreset[]}>('/templates/presets').then(value=>setPresets(Array.isArray(value?.items)?value.items:[])).catch(()=>setPresets([]));},[canEdit]);
 if(!['super_admin','admin','hr'].includes(user?.role||''))return null;
 async function save(defaultId=settings?.defaultRejectionId){if(!settings||busy||!canEdit)return;setNotice('');if(settings.templates.some(template=>!template.name.trim()||!template.subject.trim()||!template.body.trim())){setError("Each template needs a name, a subject and an email message.");return;}setBusy(true);setError('');try{setSettings(await workflowRequest('/settings',{templates:settings.templates,defaultRejectionId:defaultId,expectedRevision:settings.revision},'PUT'));setNotice('Email templates saved.');toast.success('Email templates saved.');}catch(e){const message=(e as Error).message;setError(message);toast.error('We could not save the templates', {description:message});}finally{setBusy(false);}}
 function change(id:string,patch:Partial<HiringTemplate>){setNotice('');setSettings(s=>s?{...s,templates:s.templates.map(t=>t.id===id?{...t,...patch}:t)}:s);}
 function add(template:HiringTemplate){setNotice('');setSettings(s=>s?{...s,templates:[...s.templates,template]}:s);}
 function addInterviewTemplate(category:'interview_candidate'|'interview_company'){
  const design=presets.find(preset=>preset.category===category);
  add({id:crypto.randomUUID(),name:category==='interview_candidate'?'Candidate interview invitation':'Interviewer interview invitation',category,
   format:design?'html':'text',subject:design?.subject||'{{email_heading}}: {{round_type}} interview for {{job_title}}',
   body:design?.body||'Dear {{candidate_name}},\nYour {{round_type}} interview is on {{interview_date}} at {{start_time}}.'});
 }
 return <section className="space-y-4 rounded-2xl border p-5" aria-label="Hiring email templates"><h2 className="text-lg font-semibold">Hiring email templates</h2>
 <p className="text-sm text-muted-foreground">Templates are saved for your company. Interview and reminder templates can use a designed HTML layout. Variables include candidate_name, interviewer_name, job_title, round_type, interview_date, start_time, end_time, meeting_link, location, company_name and recruiter_name, enclosed in double braces.</p>
 {!canEdit&&<p className="rounded-lg border bg-muted/40 p-3 text-sm">Only administrators can change email templates. You can view them here.</p>}
 {!settings&&!error&&<p role="status">Loading templates…</p>}{!settings&&error&&<Button variant="outline" onClick={()=>{setError('');void workflowRequest('/settings').then(setSettings).catch(e=>setError(e.message));}}>Retry settings</Button>}
 {settings&&settings.templates.length===0&&<p className="text-sm text-muted-foreground">No templates yet.{canEdit?' Add an interview template to start from a ready-made design.':''}</p>}
 {settings?.templates.map(template=><TemplateEditor key={template.id} template={template} busy={busy} canEdit={canEdit} presets={presets}
   isDefault={settings.defaultRejectionId===template.id} onChange={patch=>change(template.id,patch)} onDefault={()=>void save(template.id)}
   onDelete={()=>{setNotice('');setSettings(s=>s?{...s,defaultRejectionId:s.defaultRejectionId===template.id?null:s.defaultRejectionId,templates:s.templates.filter(t=>t.id!==template.id)}:s);}}/>)}
 {canEdit&&<div className="sticky bottom-0 space-y-3 rounded-xl border bg-background p-3 shadow-sm">{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}{notice&&<p role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"><CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0"/>{notice}</p>}<div className="flex flex-wrap gap-2">
  <Button variant="outline" disabled={!settings||busy} onClick={()=>add({id:crypto.randomUUID(),name:'New email template',category:'rejection',subject:'Application update for {{job_title}}',body:'Dear {{candidate_name}},\nThank you for your interest in {{company}}.'})}>Add template</Button>
  <Button variant="outline" disabled={!settings||busy} onClick={()=>addInterviewTemplate('interview_candidate')}>Add candidate interview email</Button>
  <Button variant="outline" disabled={!settings||busy} onClick={()=>addInterviewTemplate('interview_company')}>Add interviewer email</Button>
  <Button disabled={!settings||busy} onClick={()=>void save()}>{busy&&<Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin"/>}{busy?'Saving…':'Save templates'}</Button></div></div>}
 {!canEdit&&error&&settings&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 </section>;
}
