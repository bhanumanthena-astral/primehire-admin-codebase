import {useEffect,useState} from 'react';
import {Button} from '@/components/ui/button';
import {fetchJobsPage} from '../lib/hiringApi';
import {recruitmentRequest,type Application,type Page,type Tracker} from '../lib/recruitmentApi';
import {InfoDisclosure} from './ui/InfoDisclosure';

export function AdminHome({onNavigate,searchQuery}:{onNavigate:(tab:string)=>void;searchQuery:string}){
 const [tracker,setTracker]=useState<Tracker|null>(null);
 const [activeJobs,setActiveJobs]=useState<number|null>(null);
 const [error,setError]=useState('');
 const [revision,setRevision]=useState(0);
 const [searchResult,setSearchResult]=useState<{query:string;page?:Page<Application>;error?:string}|null>(null);
 const query=searchQuery.trim();
 useEffect(()=>{
  let active=true;setError('');
  Promise.all([fetchJobsPage({status:'OPEN',limit:1}),recruitmentRequest<Tracker>('/tracker')])
   .then(([jobs,value])=>{if(active){setActiveJobs(jobs.total);setTracker(value)}})
   .catch(e=>{if(active)setError(e.message)});
  return ()=>{active=false};
 },[revision]);
 useEffect(()=>{
  if(!query){setSearchResult(null);return;}
  const controller=new AbortController();
  const timer=setTimeout(()=>{
   void recruitmentRequest<Page<Application>>(`/applications?limit=25&sortBy=name&search=${encodeURIComponent(query)}`,undefined,'GET',controller.signal)
    .then(page=>{if(!controller.signal.aborted)setSearchResult({query,page});})
    .catch(error=>{if(!controller.signal.aborted)setSearchResult({query,error:error.message});});
  },250);
  return ()=>{clearTimeout(timer);controller.abort();};
 },[query]);
 const result=searchResult?.query===query?searchResult:null;
 return <section className="space-y-6">
  <header><h1 className="text-2xl font-semibold">Your hiring workspace</h1><p className="mt-2 text-muted-foreground">Open a job to review resumes, invite candidates and plan interviews.</p><Button className="mt-4" onClick={()=>onNavigate('jobs')}>Manage jobs</Button></header>
  {error&&<p role="alert">{error} <Button variant="outline" onClick={()=>setRevision(n=>n+1)}>Retry</Button></p>}
  {query&&<section aria-label="Candidate search results" className="space-y-2 rounded-2xl border bg-card p-5">
   <h2 className="font-semibold">Candidate search results</h2>
   {!result?<p role="status">Searching candidates…</p>:result.error?<p role="alert">{result.error}</p>:result.page?.items.length?<>
    <p className="text-sm text-muted-foreground">Showing {result.page.items.length} of {result.page.total} matching applications.</p>
    <ul className="space-y-1">{result.page.items.map(application=><li key={application.applicationId}>{application.candidate.name} · {application.jobTitle||'Job'}</li>)}</ul>
    <Button variant="outline" onClick={()=>onNavigate('recruitment')}>View in recruitment</Button>
   </>:<p role="status">No candidates match your search.</p>}
  </section>}
  <div className="grid gap-4 sm:grid-cols-3">
   {[
    {label:'Active jobs',count:activeJobs,target:'jobs',help:'Jobs currently open for hiring.'},
    {label:'Candidates',count:tracker?.total,target:'recruitment'},
    {label:'Interviews in overview',count:tracker?.interviews.length,target:'recruitment',help:'Interview records shown in the Recruitment overview.'},
   ].map(({label,count,target,help})=><div key={label} className="relative rounded-2xl border bg-card hover:border-primary">
    <button className="w-full rounded-2xl p-5 pr-10 text-left" onClick={()=>onNavigate(target)}><span className="text-sm text-muted-foreground">{label}</span><strong className="mt-3 block text-3xl">{count??'—'}</strong></button>
    {help&&<InfoDisclosure label={`About ${label}`}>{help}</InfoDisclosure>}
   </div>)}
  </div>
  <section className="space-y-3 rounded-2xl border bg-card p-5"><h2 className="font-semibold">Manage Recruitment</h2>
   {[['Review Applications','Open a job to upload resumes and review ATS scores.','jobs'],['View Assessment Results','Read reports before deciding who to interview.','reports'],['Schedule Interviews','Schedule rounds and review interviewer feedback.','recruitment']].map(([title,note,target])=><button key={title} onClick={()=>onNavigate(target)} className="flex w-full items-center justify-between rounded-xl border p-4 text-left hover:bg-muted"><span><strong className="block text-sm">{title}</strong><span className="text-sm text-muted-foreground">{note}</span></span><span aria-hidden="true">→</span></button>)}
  </section>
 </section>;
}
