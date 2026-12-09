import {useEffect,useState} from 'react';
import {Loader2} from 'lucide-react';
import {renderTemplatePreview,type HiringTemplate,type RenderedEmail} from '../lib/hiringWorkflow';

type Source=Pick<HiringTemplate,'category'|'subject'|'body'|'format'>;

/** Debounced server-side render of a template; the server sanitizes and fills variables. */
export function useRenderedEmail(template:Source|null,values:Record<string,string>={},delay=350){
 const [rendered,setRendered]=useState<RenderedEmail|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const key=template?JSON.stringify([template.category,template.format||'text',template.subject,template.body,values]):'';
 useEffect(()=>{
  if(!template||!template.subject.trim()||!template.body.trim()){setRendered(null);setError('');setLoading(false);return;}
  const controller=new AbortController();setLoading(true);
  const timer=setTimeout(()=>{
   renderTemplatePreview(template,values,controller.signal)
    .then(result=>{if(!controller.signal.aborted){setRendered(result);setError('');}})
    .catch(cause=>{if(!controller.signal.aborted){setRendered(null);setError(cause instanceof Error?cause.message:'We could not render the preview.');}})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  },delay);
  return()=>{clearTimeout(timer);controller.abort();};
 },[key,delay]);
 return {rendered,error,loading};
}

/**
 * Shows rendered email HTML in a fully sandboxed iframe: no scripts, no same-origin
 * access, no forms or navigation of this app.
 */
export function EmailPreviewFrame({template,values,label='Email preview',height=520}:{template:Source|null;values?:Record<string,string>;label?:string;height?:number}){
 const {rendered,error,loading}=useRenderedEmail(template,values);
 return <section aria-label={label} className="overflow-hidden rounded-xl border bg-muted/30">
  <div className="flex items-center gap-2 border-b bg-background px-3 py-2 text-xs">
   <span className="font-semibold text-muted-foreground">Subject</span>
   <span className="min-w-0 flex-1 truncate font-medium" data-testid="email-preview-subject">{rendered?.subject||'—'}</span>
   {loading&&<Loader2 aria-label="Updating preview" className="h-3.5 w-3.5 animate-spin text-muted-foreground"/>}
  </div>
  {error?<p role="alert" className="p-4 text-sm text-destructive">{error}</p>
   :rendered?<iframe title={label} sandbox="" referrerPolicy="no-referrer" srcDoc={rendered.html} className="block w-full border-0 bg-white" style={{height}}/>
   :<p className="p-4 text-sm text-muted-foreground">{loading?'Rendering preview…':'Add a subject and a message to see the preview.'}</p>}
 </section>;
}
