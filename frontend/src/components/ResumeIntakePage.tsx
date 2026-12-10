import {hiringTerm} from '../lib/hrTerminology';
import {sourceLabel} from '../lib/hiringWorkflow';
import {Progress} from '@/components/ui/progress';
import {RadioGroup, RadioGroupItem} from '@/components/ui/radio-group';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {AppSelect} from '@/src/components/ui/AppSelect';
import {Checkbox} from '@/components/ui/checkbox';
import {Textarea} from '@/components/ui/textarea';
import React, {useEffect, useRef, useState} from 'react';
import {Archive, FileSpreadsheet, FileText, Upload, Loader2, Settings2, Download, RefreshCw, Users, ShieldCheck} from 'lucide-react';
import {useAuth} from '../lib/authContext';
import {Job, fetchJobsPage} from '../lib/hiringApi';
import {acceptsResumes, hasJobAccess} from '../lib/jobAccess';
import {Capabilities, IntakeItem, IntakeBatch, BatchPage, CandidateRow, Limits, intakeGet, intakeMutate, intakeUpload, intakeDownload} from '../lib/resumeIntakeApi';
import {ResumeBulkSelection} from './ResumeBulkSelection';
import {ResumeReviewTable} from './ResumeReviewTable';
import {JobResumeList} from './JobResumeList';
import {JobResumeAtsReview} from './JobResumeAtsReview';
import {ResumeAtsRange} from './ResumeAtsRange';
import {uploadResumeSelection} from '../lib/resumeBulkUpload';
import {ResumeFilePicker} from './ResumeFilePicker';
import {ResumeProfileDialog, IntakeStatus} from './ResumeProfileDialog';
import {EmptyNote, PAButton, SectionHeader} from './ui/primitives';
import {Modal} from './ui/Modal';

const MODES = [{key:'single',label:'Single resume',icon:FileText},{key:'files',label:'Bulk Resume Upload',icon:Upload},{key:'zip',label:'ZIP File Upload',icon:Archive},{key:'excel',label:'Excel Candidate Import',icon:FileSpreadsheet}];
const SOURCE = ['local','linkedin','naukri','indeed','wellfound','career_portal','referral','agency','email','other','unknown'];
const STATUS = ['uploaded','queued','processing','review_required','duplicate_suspected','confirming','completed','duplicate','failed','rejected','unsupported_format','scan_required','virus_detected','password_protected','ocr_required','conversion_required','confirmation_paused','deleted'];
const label = (value:string) => value.replaceAll('_',' ').replace(/^./, s=>s.toUpperCase());

export default function ResumeIntakePage({capabilities, initialJobKey='', scopedJob, initialView, onChanged, compact=false}:{capabilities:Capabilities;initialJobKey?:string;scopedJob?:Job;initialView?:'upload'|'batches';onChanged?:()=>void;compact?:boolean}) {
  const {user} = useAuth();
  const [caps,setCaps] = useState(capabilities);
  const [view,setView] = useState<'upload'|'batches'|'candidates'>(initialView==='batches'?'batches':caps.canUpload?'upload':'batches');
  const [mode,setMode] = useState('single'); const [source,setSource] = useState('local');
  const [jobs,setJobs] = useState<Job[]>(scopedJob?[scopedJob]:[]); const [jobId,setJobId] = useState(scopedJob?.jobId||''); const [jobSearch,setJobSearch] = useState(''); const [jobPage,setJobPage] = useState(0); const [moreJobs,setMoreJobs] = useState(false);
  const [files,setFiles] = useState<File[]>([]); const [archive,setArchive] = useState<File[]>([]); const [consent,setConsent] = useState(false);
  const [uploading,setUploading] = useState(false); const [uploadProgress,setUploadProgress] = useState(0); const [busy,setBusy] = useState(false); const [error,setError] = useState(''); const [message,setMessage] = useState('');
  const [batches,setBatches] = useState<IntakeBatch[]>([]); const [batchPage,setBatchPage] = useState(0); const [moreBatches,setMoreBatches] = useState(false); const [batchId,setBatchId] = useState('');
  const [showAllResumes,setShowAllResumes]=useState(false);
  const [allBatches,setAllBatches]=useState(!!scopedJob);
  const [data,setData] = useState<BatchPage|null>(null); const [page,setPage] = useState(0); const [status,setStatus] = useState(''); const [search,setSearch] = useState(''); const [loading,setLoading] = useState(false); const [reload,setReload] = useState(0);
  useEffect(()=>setShowAllResumes(false),[batchId,page]);
  const [scoreBand,setScoreBand] = useState(''); const [creationOpen,setCreationOpen] = useState(false);
  const [review,setReview] = useState<IntakeItem|null>(null); const [deleteItem,setDeleteItem] = useState<IntakeItem|null>(null); const [reason,setReason] = useState(''); const [settingsOpen,setSettingsOpen] = useState(false);
  const [candidates,setCandidates] = useState<CandidateRow[]>([]); const [candidatePage,setCandidatePage] = useState(0); const [moreCandidates,setMoreCandidates] = useState(false);
  const key = useRef(''); const uploadAbort = useRef<AbortController|null>(null); const latestStatus = useRef('');
  const selectedJob = jobs.find(job=>job.jobId===jobId);
  const eligible = !!selectedJob && acceptsResumes(selectedJob) && hasJobAccess(user,'upload',selectedJob);
  const changed = () => {setReload(n=>n+1);onChanged?.()};
  const resetUpload = () => {key.current='';setConsent(false);};
  useEffect(()=>()=>uploadAbort.current?.abort(),[]);
  useEffect(()=>{
    const controller=new AbortController();let inFlight=false;
    const timer=setInterval(async()=>{
      if(document.hidden||inFlight)return;inFlight=true;
      try{const fresh=await intakeGet<Capabilities>('/capabilities',controller.signal);if(!controller.signal.aborted)setCaps(fresh);}
      catch{/* Existing upload files and results remain usable during a temporary outage. */}
      finally{inFlight=false;}
    },30000);
    return()=>{controller.abort();clearInterval(timer);};
  },[]);

  useEffect(()=>{
    if(scopedJob)return;
    let cancelled=false;
    const timer=setTimeout(()=>{
      void fetchJobsPage({q:jobSearch,status:view==='upload'?'OPEN':undefined,skip:jobPage*50,limit:50,sort:'createdAt',order:'desc'}).then(result=>{
        if(cancelled)return;
        const incoming=view==='upload'?result.items.filter(job=>acceptsResumes(job)&&hasJobAccess(user,'upload',job)):result.items;
        setJobs(prev=>jobPage?[...prev,...incoming.filter(job=>!prev.some(p=>p.jobId===job.jobId))]:incoming);
        setMoreJobs((jobPage+1)*50<result.total);
        if(!jobId||!jobSearch&&jobPage===0&&!incoming.some(job=>job.jobId===jobId))setJobId(incoming.find(job=>job.jobKey===initialJobKey)?.jobId||incoming[0]?.jobId||'');
      }).catch(e=>{if(!cancelled)setError(e.message);});
    },250);
    return()=>{cancelled=true;clearTimeout(timer);};
  },[jobSearch,jobPage,view,user?.userId]);
  useEffect(()=>{
    const controller=new AbortController();
    void intakeGet<{items:IntakeBatch[];hasMore:boolean}>(`/batches?skip=${batchPage*10}&limit=10${scopedJob?`&jobId=${encodeURIComponent(scopedJob.jobId)}`:""}`,controller.signal).then(result=>{
      setBatches(result.items);setMoreBatches(result.hasMore);if(result.items.length)setBatchId(current=>current||result.items[0].batchId);
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return()=>controller.abort();
  },[batchPage,reload]);
  useEffect(()=>{
    if(!batchId||(scopedJob&&allBatches))return;
    const controller=new AbortController();let inFlight=false;
    setLoading(true);
    async function refresh() {
      if(inFlight)return;inFlight=true;
      try {
        const query=new URLSearchParams({skip:String(page*25),limit:'25',q:search});if(status)query.set('status',status);if(scoreBand)query.set('scoreBand',scoreBand);
        const result=await intakeGet<BatchPage>(`/batches/${batchId}?${query}`,controller.signal);
        if(!controller.signal.aborted){setData(result);latestStatus.current=result.batch.status;setBatches(prev=>prev.map(b=>b.batchId===batchId?result.batch:b));}
      }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'We could not refresh the results. Please try again.');}
      finally{inFlight=false;if(!controller.signal.aborted)setLoading(false);}
    }
    const delay=setTimeout(()=>void refresh(),200);
    const timer=setInterval(()=>{if((latestStatus.current==='processing'||creationOpen)&&document.visibilityState==='visible')void refresh();},3000+Math.random()*500);
    return()=>{controller.abort();clearTimeout(delay);clearInterval(timer);};
  },[batchId,page,status,scoreBand,search,reload,creationOpen,allBatches,scopedJob]);
  useEffect(()=>{
    if(view!=='candidates'||!jobId)return;
    const controller=new AbortController();setLoading(true);
    void intakeGet<{items:CandidateRow[];hasMore:boolean}>(`/candidates?jobId=${encodeURIComponent(jobId)}&skip=${candidatePage*25}&limit=25`,controller.signal).then(result=>{setCandidates(result.items);setMoreCandidates(result.hasMore);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[view,jobId,candidatePage,reload]);

  function continueToAts(item:IntakeItem){
    if(!item.batchId||!caps.canUpload||item.canEdit===false)return;
    setView('batches');setAllBatches(false);setBatchId(item.batchId);setData(null);
    setPage(0);setStatus('');setScoreBand('');setSearch('');setError('');setMessage('');
  }
  const batchOptions=data?.batch&&data.batch.batchId===batchId&&!batches.some(batch=>batch.batchId===batchId)?[data.batch,...batches]:batches;
  async function action(work:()=>Promise<unknown>,success='') {
    setBusy(true);setError('');setMessage('');
    try{await work();setMessage(success);changed();}catch(e){setError(e instanceof Error?e.message:'Something went wrong. Please try again.');}finally{setBusy(false);}
  }
  const atsJobId=scopedJob?.jobId||(view==='batches'?data?.batch.jobId:jobId);
  async function resumeAts(){
    if(!atsJobId)return;
    setBusy(true);setError('');setMessage('');
    try{
      const batchScoped=view==='batches'&&(!scopedJob||!allBatches);
      const result=await intakeMutate<{queued:number;alreadyScored:number;notReady:number}>(`/jobs/${encodeURIComponent(atsJobId)}/resume-ats`,batchScoped?{batchId}:{});
      setMessage(`Scoring restarted for ${result.queued} resume${result.queued===1?'':'s'}. ${result.alreadyScored} already had an up-to-date score.${result.notReady?' Some resumes are still being imported.':''}`);
      latestStatus.current='processing';changed();
    }catch(e){setError(e instanceof Error?e.message:'We could not restart resume scoring. Please try again.');}
    finally{setBusy(false);}
  }
  async function open(itemId:string) {
    await action(async()=>{
      const detail=await intakeGet<IntakeItem>(`/items/${itemId}`);
      const revealed=caps.canUpload&&detail.canEdit!==false?await intakeMutate<IntakeItem>(`/items/${itemId}/reveal`,{}):detail;
      setReview({...detail,...revealed,ats:detail.ats,atsStale:detail.atsStale,matches:detail.matches,notes:detail.notes});
    });
  }
  async function submit(e:React.FormEvent) {
    e.preventDefault();if(!eligible||!consent||!files.length)return;
    setError('');setUploading(true);setUploadProgress(0);key.current ||= crypto.randomUUID();
    const controller=new AbortController();uploadAbort.current=controller;
    try {
      const batch=await uploadResumeSelection({jobId,mode,source,files,companion:archive[0]||null,key:key.current,signal:controller.signal,
        chunkSize:Math.min(10,Math.floor(64/caps.limits.resumeMaxMb)),
        onAccepted:(received,count)=>{setUploadProgress(count);setBatches(prev=>[received,...prev.filter(p=>p.batchId!==received.batchId)]);setMessage(`${count} of ${files.length} files uploaded. Files already uploaded are saved even if the upload is interrupted.`);}});
      setFiles([]);setArchive([]);resetUpload();setBatchPage(0);setBatches(prev=>[batch,...prev.filter(p=>p.batchId!==batch.batchId)]);setBatchId(batch.batchId);setPage(0);setStatus('');setScoreBand('');setSearch('');setView('batches');latestStatus.current='processing';
      if(scopedJob)setAllBatches(true);
      setMessage(`${files.length} file${files.length===1?'':'s'} uploaded. We are reading the resumes now. ${scopedJob?'You can see every upload for this job under All job resumes.':'You can follow progress under Upload Status.'}`);changed();
    } catch(e) {if(!controller.signal.aborted)setError(e instanceof Error?e.message:'The upload did not finish. Your files are still selected, so you can try again.');}
    finally{setUploading(false);}
  }
  const completed = data ? data.batch.counts.total - (data.batch.counts.queued||0) - (data.batch.counts.processing||0) - (data.batch.counts.uploaded||0) : 0;

  return <div className="space-y-6" aria-label="Resume intake workspace">
    <SectionHeader eyebrow="Hiring" title="Resume Upload" subtitle="Upload resumes, check the candidate details we found, and see how well each person matches the job."
      action={caps.canAdmin?<PAButton variant="secondary" type="button" onClick={()=>setSettingsOpen(true)}><Settings2 size={15}/>Settings</PAButton>:undefined}/>
    <div role="tablist" aria-label="Resume workspace" className="flex flex-wrap gap-2">
      {(caps.canUpload?[['upload','Upload resumes'],['batches','Upload status'],['candidates','All candidates']]:[['batches','Upload results'],['candidates','All candidates']]).map(([id,title])=><Button variant="ghost" key={id} role="tab" aria-selected={view===id} onClick={()=>{setView(id as typeof view);setJobSearch('');setJobPage(0);}}
        className={`rounded-xl border px-4 py-3 text-xs font-bold ${view===id?'border-primary/40 bg-primary/15 text-foreground':'border-border bg-card text-muted-foreground'}`}>{title}</Button>)}
    </div>
    {caps.canUpload&&atsJobId&&view!=='candidates'&&<div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4"><PAButton type="button" disabled={busy||uploading||(view==='batches'&&(!scopedJob||!allBatches)&&data?.batch.batchId!==batchId)} onClick={()=>void resumeAts()}><RefreshCw size={15}/>Restart resume scoring</PAButton><p className="text-xs text-muted-foreground">Score any resumes that are still waiting. Resumes that already have a score are not changed.</p></div>}
    {error&&<p role="alert" className="break-words rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-xs text-destructive">{error}</p>}
    {message&&<p role="status" className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-xs">{message}</p>}
    {caps.canAdmin&&caps.workerReady===false&&<p role="status" className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-xs">{hiringTerm('Processing is waiting for a resume worker. Uploads remain safely queued until a worker connects.',user?.role)}</p>}
    {caps.canAdmin&&caps.workerReady&&caps.scannerReady===false&&<p role="status" className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-xs">The virus check is temporarily unavailable. Uploaded files are on hold until it is back. Please try again in a few minutes.</p>}
    {(view==='upload'||view==='candidates')&&<section className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)]">
      <div className="grid gap-3 sm:grid-cols-2"><label className="flex flex-col gap-2 text-xs font-bold">Find a job<Input aria-label="Find a job" value={jobSearch} disabled={uploading||!!scopedJob} onChange={e=>{setJobSearch(e.target.value);setJobPage(0);}} className="ehr-input p-3 font-normal" placeholder="Search by job title or company"/></label>
      <label className="flex flex-col gap-2 text-xs font-bold">Job<AppSelect aria-label="Job profile" value={jobId} disabled={uploading||!!scopedJob} onValueChange={e=>{setJobId(e);setCandidatePage(0);resetUpload();}} className="ehr-input min-w-0 p-3 font-normal"><option value="">{jobs.length?'Choose a job':'No jobs available for upload'}</option>{jobs.map(job=><option key={job.jobId} value={job.jobId}>{job.title} · {job.jobKey}</option>)}</AppSelect></label></div>
      {moreJobs&&<Button variant="ghost" className="mt-3 text-xs font-bold text-primary" type="button" onClick={()=>setJobPage(n=>n+1)}>Load more jobs</Button>}
    </section>}
    {view==='upload'&&caps.canUpload&&<form onSubmit={submit} aria-label="Resume upload form" aria-busy={uploading} className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
      <fieldset disabled={uploading}><legend className="mb-3 text-xs font-bold">How do you want to upload?</legend><RadioGroup name="uploadMode" value={mode} disabled={uploading} onValueChange={value=>{setMode(value as typeof mode);setFiles([]);setArchive([]);resetUpload();}} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{MODES.map(choice=><label key={choice.key} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-xs font-bold ${mode===choice.key?'border-primary/50 bg-primary/10':'border-border'}`}><RadioGroupItem value={choice.key}/><choice.icon size={16}/>{choice.label}</label>)}</RadioGroup></fieldset>
      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]"><div className="min-w-0 space-y-5">
        <ResumeFilePicker files={files} onChange={next=>{setFiles(next);resetUpload();}} uploading={uploading} disabled={!eligible} maxFiles={mode==='files'?1000:1}
          accept={mode==='zip'?'.zip':mode==='excel'?'.xlsx':'.pdf,.docx,.doc'} maxMb={mode==='zip'?caps.limits.zipMaxMb:mode==='excel'?caps.limits.excelMaxMb:caps.limits.resumeMaxMb}
          formatLabel={mode==='zip'?'ZIP':mode==='excel'?'XLSX':'PDF, DOCX or DOC'} noun={mode==='zip'?'ZIP file':mode==='excel'?'Excel sheet':'resumes'}/>
        {mode==='files'&&<p className="text-xs leading-relaxed text-muted-foreground">Choose up to 1,000 resumes at once. They upload in small groups, so if your connection drops you can retry without uploading the same file twice. Resumes are then read one after another, so large uploads can take a while.</p>}
        {mode==='zip'&&<p className="text-xs leading-relaxed text-muted-foreground">Up to {caps.limits.zipMaxFiles} resumes in one ZIP file. Any file that is unsafe, unsupported, or is a ZIP inside the ZIP is skipped. All other resumes are kept.</p>}
        {mode==='excel'&&<div className="space-y-4 rounded-xl border border-border p-4"><p className="text-xs leading-relaxed text-muted-foreground">Use our Excel template (up to {caps.limits.excelMaxRows.toLocaleString()} rows). Each row needs a candidate name and an email or phone number. You can also attach a ZIP of resumes and match them by file name.</p><PAButton type="button" variant="secondary" onClick={()=>void action(()=>intakeDownload('/template','primehire-candidate-template.xlsx'))}><Download size={14}/>Download Excel template</PAButton><details><summary className="cursor-pointer text-xs font-bold">Attach a ZIP of resumes (optional)</summary><div className="mt-3"><ResumeFilePicker files={archive} onChange={next=>{setArchive(next);resetUpload();}} maxFiles={1} maxMb={caps.limits.zipMaxMb} accept=".zip" formatLabel="ZIP" noun="resume ZIP" inputLabel="Resume archive files" uploading={uploading} disabled={!eligible}/></div></details></div>}
      </div><aside className="rounded-2xl border border-border bg-background/50 p-5"><h3 className="text-sm font-bold">Upload summary</h3><p className="mt-4 text-xs font-semibold">{selectedJob?.title||'Choose a job that is open for applications'}</p><p className="mt-2 text-xs text-muted-foreground">{files.length} selected · {label(mode)} · {label(source)}</p>
        <label className="mt-5 flex flex-col gap-2 text-xs font-semibold">Where are these resumes from?<AppSelect value={source} disabled={uploading} onValueChange={e=>{setSource(e);resetUpload();}} className="ehr-input p-3">{SOURCE.map(value=><option key={value} value={value}>{sourceLabel(value)}</option>)}</AppSelect></label>
        <div className="mt-5 flex gap-2 border-t border-border pt-4 text-[0.6875rem] leading-relaxed text-muted-foreground"><ShieldCheck size={16} className="shrink-0"/><span>Every file is checked for viruses. Scanned or image-only resumes are marked so you can retry them.</span></div>
      </aside></div>
      <div className="mt-5 space-y-3 border-t border-border pt-4">
        <label className="flex items-start gap-3 text-xs leading-relaxed"><Checkbox checked={consent} disabled={uploading} onCheckedChange={setConsent} aria-label="Candidate consent confirmed" className="mt-1 shrink-0"/><span>I confirm the candidates have agreed to us using their information for hiring.</span></label>
        <PAButton type="submit" disabled={uploading||!eligible||!consent||!files.length} className="w-full py-3 sm:w-auto">{uploading?<Loader2 className="animate-spin" size={16}/>:<Upload size={16}/>} {uploading?`Uploading ${uploadProgress} / ${files.length}…`:'Upload resumes'}</PAButton>
        <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">{uploading?'Please keep this page open until the upload finishes.':!eligible?'You can only upload resumes to jobs that are open for applications and that you have access to.':'Your files are saved securely. You can review the candidate details before profiles are created.'}</p>
      </div>
    </form>}
    {view==='batches'&&scopedJob&&<div className="flex gap-2">
      <PAButton variant={allBatches?'primary':'secondary'} onClick={()=>setAllBatches(true)}>All job resumes</PAButton>
      <PAButton variant={!allBatches?'primary':'secondary'} onClick={()=>setAllBatches(false)}>Individual uploads</PAButton>
    </div>}
    {view==='batches'&&scopedJob&&allBatches&&caps.canUpload&&<JobResumeAtsReview key={`ats-${scopedJob.jobId}`} jobId={scopedJob.jobId} reload={reload} onChanged={changed}/>}
    {view==='batches'&&scopedJob&&allBatches&&<JobResumeList key={scopedJob.jobId} jobId={scopedJob.jobId} reload={reload}
      preferenceKey={user?`elitehr:table-columns:resume-review:${user.orgId}:${user.userId}`:undefined}
      caps={caps} jobs={jobs} busy={busy} onContinueToAts={continueToAts} onOpen={id=>void open(id)}
      onRetry={item=>void action(()=>intakeMutate(`/items/${item.itemId}/retry`,{expectedRevision:item.revision}),'We will try this resume again shortly.')}
      onDelete={item=>{setError('');setDeleteItem(item);setReason('');}} onChanged={changed}
      onAssociated={id=>{setBatchId(id);setAllBatches(false);setPage(0);setStatus('');setScoreBand('');changed();}}/>}
    {view==='batches'&&(!scopedJob||!allBatches)&&<div className="space-y-5">
      <section className="rounded-2xl border border-border bg-card p-5"><div className="flex flex-wrap items-end gap-3"><label className="flex min-w-0 flex-1 flex-col gap-2 text-xs font-bold">Upload<AppSelect value={batchId} onValueChange={e=>{setBatchId(e);setData(null);setPage(0);setStatus('');setScoreBand('');}} aria-label="Upload" className="ehr-input min-w-0 p-3 font-normal"><option value="">Choose an upload</option>{batchOptions.map(batch=><option key={batch.batchId} value={batch.batchId}>{batch.jobTitle} · {label(batch.mode)} · {new Date(batch.createdAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST'}</option>)}</AppSelect></label><PAButton type="button" variant="secondary" onClick={changed}><RefreshCw size={15}/>Refresh</PAButton></div>
      <div className="mt-3 flex justify-end gap-2"><PAButton variant="secondary" disabled={!batchPage} onClick={()=>setBatchPage(n=>n-1)}>Newer uploads</PAButton><PAButton variant="secondary" disabled={!moreBatches} onClick={()=>setBatchPage(n=>n+1)}>Older uploads</PAButton></div></section>
      {!batchId&&<EmptyNote>No uploads yet. Start by uploading a resume, a ZIP file or an Excel sheet.</EmptyNote>}
      {data&&data.batch.batchId===batchId&&<section className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
        <div className="border-b border-border p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-bold">{data.batch.jobTitle}</h3><p className="mt-1 text-xs text-muted-foreground">{data.batch.jobKey} · {data.batch.counts.total} file{data.batch.counts.total===1?'':'s'} · {label(data.batch.mode)}</p></div><IntakeStatus status={data.batch.status}/></div>
        {data.batch.importComplete?<><div className="mt-4 flex justify-between text-xs text-muted-foreground"><span>Checking and reading resumes</span><span>{completed} / {data.batch.counts.total}</span></div><Progress aria-label="Upload progress" value={Math.max(0,completed)} max={Math.max(1,data.batch.counts.total)} className="mt-2 w-full [&_[data-slot=progress-track]]:h-2"/></>:<p role="status" className="mt-4 flex gap-2 text-xs text-muted-foreground"><Loader2 size={14} className="animate-spin"/>Checking your files… This keeps running even if you leave this page.</p>}
        {data.batch.bulkApprovalResult&&<p className="mt-3 text-xs text-muted-foreground">Profile creation: {data.batch.bulkApprovalResult.queued} in progress · {data.batch.bulkApprovalResult.skipped} skipped or need your review.</p>}
        {data.batch.error&&<p className="mt-3 text-xs text-destructive">{data.batch.error}</p>}
        <div className="mt-4 flex flex-wrap gap-2">{caps.canUpload&&<><PAButton variant="secondary" onClick={()=>void action(()=>intakeDownload(`/batches/${batchId}/report`,'resume-processing-report.csv'))}>Download full report</PAButton><PAButton variant="secondary" onClick={()=>void action(()=>intakeDownload(`/batches/${batchId}/report?errorsOnly=true`,'resume-errors.csv'))}>Download error report</PAButton><PAButton variant="secondary" onClick={()=>void action(()=>intakeDownload(`/batches/${batchId}/export?format=xlsx`,'candidate-export.xlsx'))}>Export Excel</PAButton><PAButton variant="secondary" onClick={()=>void action(()=>intakeDownload(`/batches/${batchId}/export?format=csv`,'candidate-export.csv'))}>Export CSV</PAButton><PAButton disabled={busy||!data.batch.importComplete||data.batch.bulkApprovalRunning||!data.batch.atsRange||!(data.batch.atsStats?.within)||!!data.batch.atsPending} onClick={()=>{setCreationOpen(true);void action(async()=>{await intakeMutate(`/batches/${batchId}/confirm`,{reviewed:true,atsRangeRevision:data.batch.atsRangeRevision??0});latestStatus.current='processing';},'Profiles are being created for candidates within your chosen score range. Anything that needs a correction will stay in the list for you to review.');}}>{data.batch.bulkApprovalRunning?'Creating profiles…':'Create profiles for matching candidates'}</PAButton></>}</div></div>
        {data.batch.importComplete && completed > 0 && <ResumeAtsRange batch={{...data.batch,canSetAtsRange:!!data.batch.canSetAtsRange&&caps.canUpload}} onSaved={()=>{latestStatus.current='processing';changed();}}/>}
        <div className="px-5 pt-2"><label className="flex flex-col gap-2 text-xs font-bold">Match score filter<AppSelect aria-label="Match score filter" value={scoreBand} disabled={!data.batch.atsRange} onValueChange={value=>{setScoreBand(value);setPage(0);}} className="ehr-input p-3 font-normal"><option value="">All resumes, including outside the range</option><option value="within">Within selected range</option><option value="below">Below selected minimum</option><option value="above">Above selected maximum</option><option value="pending">Score not ready yet</option></AppSelect></label></div>
        {caps.canUpload&&<p className="px-5 pb-2 text-xs leading-relaxed text-muted-foreground">Creating profiles covers this whole upload (all pages) for candidates inside your saved score range. Complete profiles are created without further checks. Candidates with missing contact details or a possible duplicate stay in the list for you to review.</p>}
        <div className="grid gap-3 p-5 sm:grid-cols-2"><label className="flex flex-col gap-2 text-xs font-bold">Search resumes or candidates<Input value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}} className="ehr-input p-3 font-normal"/></label><label className="flex flex-col gap-2 text-xs font-bold">Status<AppSelect value={status} onValueChange={e=>{setStatus(e);setPage(0);}} aria-label="Status" className="ehr-input p-3 font-normal"><option value="">All statuses</option>{STATUS.map(value=><option key={value} value={value}>{hiringTerm(label(value),user?.role)}</option>)}</AppSelect></label></div>
        {loading&&<p role="status" className="px-5 pb-3 text-xs text-muted-foreground">Refreshing results…</p>}
        <ResumeBulkSelection key={`${batchId}:${status}:${scoreBand}:${search}`} batchId={batchId} query={new URLSearchParams({...status?{status}:{},...scoreBand?{scoreBand}:{},q:search}).toString()} items={data.items} total={data.total} enabled={caps.canAdmin&&!busy} onChanged={changed}>{selection=><ResumeReviewTable preferenceKey={user?`elitehr:table-columns:resume-review:${user.orgId}:${user.userId}`:undefined} selection={selection} items={compact&&!showAllResumes?data.items.slice(0,4):data.items} caps={caps} jobs={jobs} busy={busy} onOpen={id=>void open(id)} onRetry={item=>void action(()=>intakeMutate(`/items/${item.itemId}/retry`,{expectedRevision:item.revision}),'We will try this resume again shortly.')} onDelete={item=>{setError('');setDeleteItem(item);setReason('');}} onChanged={changed} onAssociated={id=>{setBatchId(id);setPage(0);setStatus('');setScoreBand('');changed();}}/>}</ResumeBulkSelection>{compact&&data.items.length>4&&<button type="button" className="m-4 rounded border px-4 py-2 text-sm" onClick={()=>setShowAllResumes(value=>!value)}>{showAllResumes?"Show less":"Show more resumes ("+(data.items.length-4)+")"}</button>}

        {!data.items.length&&!loading&&<div className="p-5"><EmptyNote>Nothing matches these filters. Try changing or clearing them.</EmptyNote></div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-5 text-xs text-muted-foreground"><span>Page {page+1} · {data.total} matching resume{data.total===1?'':'s'}</span><div className="flex gap-2"><PAButton variant="secondary" disabled={!page} onClick={()=>setPage(n=>n-1)}>Previous</PAButton><PAButton variant="secondary" disabled={(page+1)*25>=data.total} onClick={()=>setPage(n=>n+1)}>Next</PAButton></div></div>
      </section>}
    </div>}
    {view==='candidates'&&<section className="space-y-4 rounded-2xl border border-border bg-card p-5"><h3 className="flex items-center gap-2 text-base font-bold"><Users size={18} className="text-primary"/>Candidates for this job</h3><p className="text-xs text-muted-foreground">A person can apply for more than one job. The score shown here is for this job only.</p>{loading&&<p role="status" className="text-xs">Loading candidates…</p>}{!candidates.length&&!loading&&<EmptyNote>No candidates have been added to this job yet.</EmptyNote>}
      <div className="grid gap-3 sm:grid-cols-2">{candidates.map(candidate=><article key={candidate.applicationId} className="min-w-0 rounded-xl border border-border p-4"><p className="text-sm font-bold">{candidate.name}</p><p className="mt-2 break-words text-xs text-muted-foreground">{candidate.email||'Email not available'} · {candidate.phone||'Phone not available'}</p><p className="mt-3 text-xs font-semibold">Match score {candidate.score==null?'not available':`${candidate.score}/100`} · {candidate.ats?.category||label(candidate.stage)}</p>{candidate.itemId&&<PAButton className="mt-3" variant="secondary" onClick={()=>void open(candidate.itemId)}>View candidate profile</PAButton>}</article>)}</div>
      <div className="flex justify-end gap-2"><PAButton variant="secondary" disabled={!candidatePage} onClick={()=>setCandidatePage(n=>n-1)}>Previous</PAButton><PAButton variant="secondary" disabled={!moreCandidates} onClick={()=>setCandidatePage(n=>n+1)}>Next</PAButton></div>
    </section>}
    {review&&<ResumeProfileDialog item={review} caps={{...caps,canUpload:caps.canUpload&&review.canEdit!==false,canAssign:caps.canAssign&&review.canEdit!==false}} jobs={jobs} onClose={()=>setReview(null)} onChanged={changed} onAssociated={id=>{setReview(null);setBatchId(id);setPage(0);setStatus('');setScoreBand('');setView('batches');changed();}}/>}
    {deleteItem&&<Modal label="Delete resume file" onClose={()=>setDeleteItem(null)} dismissible={!busy} className="max-w-md p-6"><h2 className="text-lg font-bold">Delete this resume file?</h2>{error&&<p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}<p className="my-4 text-xs text-muted-foreground">The uploaded file will no longer be available anywhere. The candidate and their applications will not be deleted.</p><label className="flex flex-col gap-2 text-xs font-bold">Reason<Textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} className="ehr-input p-3"/></label><div className="mt-5 flex justify-end gap-2"><PAButton variant="secondary" disabled={busy} onClick={()=>setDeleteItem(null)}>Cancel</PAButton><PAButton disabled={busy||reason.trim().length<3} onClick={()=>void action(async()=>{await intakeMutate(`/items/${deleteItem.itemId}`,{reason,expectedRevision:deleteItem.revision},'DELETE');setDeleteItem(null);},'The resume file was deleted.')}>Delete file</PAButton></div></Modal>}

    {creationOpen&&data&&<Modal label="Profile creation progress" onClose={()=>setCreationOpen(false)} className="max-w-md p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold">{(busy||data.batch.bulkApprovalRunning||!!data.batch.counts.confirming)&&<Loader2 size={18} className="animate-spin"/>}Creating candidate profiles</h2>
      <p role="status" aria-live="polite" className="mt-4 text-sm">{busy?'Submitting your request…':data.batch.bulkApprovalRunning?'Getting profiles ready for your chosen score range…':data.batch.counts.confirming?'Creating profiles. You can keep working while this finishes.':error?'This could not be completed. See the message below.':'All done. Profiles that need a closer look are still in the list.'}</p>
      <div className="my-4 space-y-2 text-sm tabular-nums"><p>Profiles created from this upload: <strong>{data.batch.counts.completed||0}</strong></p><p>Candidates who already existed: <strong>{data.batch.counts.duplicate||0}</strong></p><p>Still being created: <strong>{data.batch.counts.confirming||0}</strong></p><p>Within your score range: <strong>{data.batch.atsStats?.within||0}</strong></p></div>
      {data.batch.bulkApprovalResult&&<p className="text-xs text-muted-foreground">Last request: {data.batch.bulkApprovalResult.queued} started · {data.batch.bulkApprovalResult.skipped} skipped (outside your score range or needing corrections).</p>}
      {error&&<p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
      {data.batch.error&&<p role="alert" className="mt-3 text-xs text-destructive">{data.batch.error}</p>}
      <p className="mt-4 text-xs text-muted-foreground">These numbers update by themselves and cover the whole upload. You can close this window. Work continues in the background.</p>
      <PAButton className="mt-5" variant="secondary" onClick={()=>setCreationOpen(false)}>Close</PAButton>
    </Modal>}
    {settingsOpen&&<IntakeSettingsDialog caps={caps} onClose={()=>setSettingsOpen(false)} onSaved={limits=>{setCaps(prev=>({...prev,limits,settingsRevision:prev.settingsRevision+1}));setSettingsOpen(false);}}/>}
  </div>;
}

function IntakeSettingsDialog({caps,onClose,onSaved}:{caps:Capabilities;onClose:()=>void;onSaved:(limits:Limits)=>void}) {
  const [limits,setLimits]=useState(caps.limits);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  const names:Record<string,string>={resumeMaxMb:'Maximum resume size (MB)',zipMaxMb:'Maximum ZIP size (MB)',zipMaxFiles:'Resumes per ZIP',expandedMaxMb:'Total size after unzipping (MB)',excelMaxMb:'Maximum Excel size (MB)',excelMaxRows:'Rows per Excel sheet',excellentAt:'Score for "Excellent" starts at',goodAt:'Score for "Good" starts at',moderateAt:'Score for "Moderate" starts at'};
  return <Modal label="Resume upload settings" onClose={onClose} dismissible={!busy}><h2 className="text-lg font-bold">Resume upload settings</h2><p className="my-3 text-xs text-muted-foreground">These limits keep the system safe and apply to new uploads only. Uploads you have already made are not affected.</p><form onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await intakeMutate('/settings',{settings:limits,expectedRevision:caps.settingsRevision},'PUT');onSaved(limits);}catch(e){setError(e instanceof Error?e.message:'We could not save the settings. Please try again.');}finally{setBusy(false);}}}>
    <div className="grid gap-3 sm:grid-cols-2">{Object.entries(names).map(([key,name])=><label key={key} className="flex flex-col gap-2 text-xs font-semibold">{name}<Input type="number" value={Number(limits[key as keyof Limits])} onChange={e=>setLimits(prev=>({...prev,[key]:Number(e.target.value)}))} className="ehr-input p-3" min={1} required/></label>)}</div><label className="mt-4 flex items-start gap-2 text-xs"><Checkbox  checked={limits.viewerDownloads} onCheckedChange={e=>setLimits(prev=>({...prev,viewerDownloads:e}))} className="accent-amber-600"/>Let viewers download the original resume files for the jobs they are assigned to.</label>{error&&<p role="alert" className="mt-4 text-xs text-destructive">{error}</p>}<div className="mt-5 flex justify-end gap-2"><PAButton variant="secondary" type="button" disabled={busy} onClick={onClose}>Cancel</PAButton><PAButton type="submit" disabled={busy}>Save settings</PAButton></div></form></Modal>;
}

