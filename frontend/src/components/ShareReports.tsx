import {ApplicationEmailStatus} from './ApplicationEmailStatus';
import {useEffect,useState} from 'react';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {Button} from '@/components/ui/button';
import {InfoDisclosure} from './ui/InfoDisclosure';
import {workflowRequest,type HiringTemplate} from '../lib/hiringWorkflow';
export function ShareReports({applicationId,canEmail=true}:{applicationId:string;canEmail?:boolean}){
 const [open,setOpen]=useState(false),[items,setItems]=useState<any[]>([]),[recipients,setRecipients]=useState<any[]>([]),[templates,setTemplates]=useState<HiringTemplate[]>([]);
 const [selected,setSelected]=useState<string[]>([]),[recipient,setRecipient]=useState(''),[template,setTemplate]=useState(''),[gmail,setGmail]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState<any>(null),[provider,setProvider]=useState('company');
 const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
 const [statusRevision,setStatusRevision]=useState(0);
 useEffect(()=>{if(!open)return;setPreview(null);setTemplate('');setError('');setItems([]);setSelected([]);setRecipients([]);setRecipient('');setTemplates([]);let active=true;void Promise.all([workflowRequest('/applications/'+applicationId+'/shareable'),workflowRequest('/hr-recipients?applicationId='+encodeURIComponent(applicationId)),workflowRequest('/settings'),workflowRequest('/integration-status')]).then(([reports,people,settings,status])=>{if(!active)return;setItems(reports.items);setSelected(reports.items.map((r:any)=>r.id));setRecipients(people.items);setRecipient(people.items[0]?.userId||'');setTemplates(settings.templates.filter((t:HiringTemplate)=>t.category==='report_share'));setGmail(status.connected&&status.gmailAuthorized);}).catch(e=>setError(e.message));return()=>{active=false;};},[open,applicationId]);
 const payload={reportIds:selected,recipientUserId:recipient,templateId:template,provider,requestId};
 function invalidate(){setPreview(null);setRequestId(crypto.randomUUID());}
 async function copy(links:boolean){try{const text=items.filter(item=>selected.includes(item.id)).map(item=>links?new URL(item.url,window.location.origin).href:item.summary).join('\n\n');await navigator.clipboard.writeText(text);setNotice(links?'Report links copied. People need to sign in to open them.':'Report summaries copied.');}catch{setError('We could not copy the reports. Please allow clipboard access and try again.');}}
 return <details className="space-y-3 rounded-xl border p-4" onToggle={e=>setOpen(e.currentTarget.open)}><summary className="cursor-pointer font-semibold">Share Reports with HR</summary>{open&&<div className="mt-4 space-y-3">
 {error&&<p role="alert" className="text-destructive">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {items.map(item=><label key={item.id} className="flex gap-2 text-sm"><input type="checkbox" disabled={busy} checked={selected.includes(item.id)} onChange={e=>{setSelected(e.target.checked?[...selected,item.id]:selected.filter(id=>id!==item.id));invalidate();}}/>{item.round} · {item.kind==='review'?'Final interviewer feedback':'Assessment report'} · Version {item.version}</label>)}
 {!items.length&&<p>There are no final reports to share yet.</p>}
 <div className="grid gap-2 sm:grid-cols-2">
  {[
   {label:'Copy Report Summary', links:false, help:'Copies the selected report summaries as text that you can paste into a message or document.'},
   {label:'Copy Secure Report Link', links:true, help:'Copies links to the selected reports. People must sign in and have access to open them.'},
  ].map(({label,links,help})=><div key={label} className="relative min-w-0 rounded-lg border">
   <Button variant="ghost" className="h-auto min-h-10 w-full justify-start whitespace-normal px-2 pr-10 text-left" disabled={!selected.length} onClick={()=>void copy(links)}>{label}</Button>
   <InfoDisclosure label={`About ${label}`}>{help}</InfoDisclosure>
  </div>)}
 </div>
 <label className="block text-sm">HR recipient<select disabled={busy} className="block w-full rounded border bg-background p-2" value={recipient} onChange={e=>{setRecipient(e.target.value);invalidate();}}><option value="">Choose recipient</option>{recipients.map(person=><option key={person.userId} value={person.userId}>{person.name} · {person.email}</option>)}</select></label>
 <label className="block text-sm">Company report template<select disabled={busy} className="block w-full rounded border bg-background p-2" value={template} onChange={e=>{setTemplate(e.target.value);invalidate();}}><option value="">Choose template</option>{templates.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
 {!gmail&&<p className="text-sm text-muted-foreground">Connect your Google account and allow sending email to use Send with Gmail.</p>}
 <div className="flex gap-2">{[['company','Email Reports'],['gmail','Send via Gmail']].map(([id,label])=><Button key={id} variant="outline" disabled={!canEmail||busy||!selected.length||!recipient||!template||id==='gmail'&&!gmail} onClick={async()=>{setBusy(true);setError('');try{setProvider(id);setPreview(await workflowRequest('/applications/'+applicationId+'/share-preview',{...payload,provider:id}));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>{label}</Button>)}</div>
 {preview&&<section className="space-y-2 rounded border p-3"><h4 className="font-semibold">Confirm report email</h4><p>{preview.to}</p><label className="block">Subject<Input disabled={busy} value={preview.subject} onChange={e=>setPreview({...preview,subject:e.target.value})}/></label><label className="block">Email body<Textarea rows={10} disabled={busy} value={preview.body} onChange={e=>setPreview({...preview,body:e.target.value})}/></label><Button disabled={busy} onClick={async()=>{setBusy(true);try{await workflowRequest('/applications/'+applicationId+'/share',{...payload,subject:preview.subject,body:preview.body});setNotice('Report email is on its way. Delivery status is shown below.');setPreview(null);setStatusRevision(value=>value+1);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>Confirm email</Button></section>}
 <ApplicationEmailStatus applicationId={applicationId} revision={statusRevision}/>
 </div>}</details>;
}
