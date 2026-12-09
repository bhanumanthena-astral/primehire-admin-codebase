import {workflowRequest,templatePreview,type HiringTemplate} from '../../lib/hiringWorkflow';
import {EmailPreviewFrame} from '../EmailPreviewFrame';
import React, { useEffect, useRef, useState } from "react";
import { CalendarPlus, Loader2 } from "lucide-react";
import {toast} from '@/components/ui/toast';
import {googleRequest,CalendarAvailability} from '../../lib/googleApi';
import { Modal } from "../ui/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AppSelect } from "../ui/AppSelect";
import {
  Application,
  Interview,
  Round,
  Staff,
  Page,
  recruitmentRequest,
  formatTime,
} from "../../lib/recruitmentApi";

const ROLE = {
  technical: "technical_interviewer",
  managerial: "managerial_interviewer",
  hr: "hr",
};
const localTime = (value: string) => {
  const d = new Date(new Date(value).getTime() + 330 * 60000);
  return d.toISOString().slice(0, 16);
};
export function ScheduleDialog({
  application,
  existing,
  onClose,
  onSaved, deferInvitation=false,
}: {
  application: Application;
  existing?: Interview;
  onClose: () => void;
  onSaved: () => void; deferInvitation?:boolean;
}) {
  const [round, setRound] = useState<Round>(
    existing?.round ||
      (application.currentStage.startsWith("ROUND2")
        ? "managerial"
        : application.currentStage === "HR_ROUND"
          ? "hr"
          : "technical"),
  );
  const [staff, setStaff] = useState<Staff[]>([]);
  const [selectedStaff, setSelectedStaff] = useState<Staff|null>(null);
  const [total, setTotal] = useState(0);
  const [skip, setSkip] = useState(0);
  const [search, setSearch] = useState("");
  const [interviewer, setInterviewer] = useState(existing?.interviewerId || (round==='technical'?application.developerShortlist?.userId:'') || "");
  const [start, setStart] = useState(
    existing ? localTime(existing.startsAt) : "",
  );
  const [end, setEnd] = useState(existing ? localTime(existing.endsAt) : "");
  const [meeting, setMeeting] = useState(existing?.meetingLink || "");
  const [location, setLocation] = useState(existing?.location || "");
  const [sendReminder,setSendReminder]=useState((existing as any)?.sendReminder??true);
  const [reminderTemplates,setReminderTemplates]=useState<HiringTemplate[]>([]);
  const [candidateReminderTemplateId,setCandidateReminderTemplateId]=useState((existing as any)?.candidateReminderTemplateId||'');
  const [companyReminderTemplateId,setCompanyReminderTemplateId]=useState((existing as any)?.companyReminderTemplateId||'');
  useEffect(()=>{void workflowRequest('/settings').then(value=>setReminderTemplates(value.templates)).catch(e=>setError(e.message));},[]);
  const [reminder, setReminder] = useState(String(existing?.reminderMinutes ?? ""));
  const [booking,setBooking]=useState<Interview|null>(null);
  // '' (not chosen yet), 'standard' / 'brief' (built-in) or 'tpl:<id>' (company template).
  const [emailTemplate, setEmailTemplate] = useState((existing as any)?.candidateInviteTemplateId ? 'tpl:'+(existing as any).candidateInviteTemplateId : "");
  const [companyInviteTemplateId,setCompanyInviteTemplateId]=useState<string>((existing as any)?.companyInviteTemplateId||'');
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [calendar,setCalendar]=useState<CalendarAvailability|null>(null),[checking,setChecking]=useState(false);
  const calendarRequest = useRef<AbortController|null>(null);
  const assignedStaff = staff.find(person=>person.userId===interviewer) || (selectedStaff?.userId===interviewer?selectedStaff:null);
  const candidateTemplates=reminderTemplates.filter(t=>t.category==='interview_candidate');
  const companyTemplates=reminderTemplates.filter(t=>t.category==='interview_company');
  const chosenCandidate=emailTemplate.startsWith('tpl:')?candidateTemplates.find(t=>t.id===emailTemplate.slice(4)):undefined;
  const chosenCompany=companyTemplates.find(t=>t.id===companyInviteTemplateId);
  const startDate=start?new Date(`${start}:00+05:30`):null,endDate=end?new Date(`${end}:00+05:30`):null;
  const istTime=(d:Date|null)=>d&&!Number.isNaN(d.getTime())?d.toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',hour12:true}).toUpperCase()+' IST':'';
  const previewValues:Record<string,string>={
    candidate_name:application.candidate?.name||'',job_title:application.jobTitle||existing?.jobTitle||'',
    round_type:round.charAt(0).toUpperCase()+round.slice(1),meeting_link:meeting,location,
    interview_date:startDate&&!Number.isNaN(startDate.getTime())?startDate.toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata',weekday:'long',day:'2-digit',month:'long',year:'numeric'}):'',
    start_time:istTime(startDate),end_time:istTime(endDate),interviewer_name:assignedStaff?.name||'',
    email_heading:existing?'Interview rescheduled':'Interview invitation',
  };
  const invitationTemplate=()=>emailTemplate.startsWith('tpl:')
    ?{emailTemplate:'standard' as const,candidateInviteTemplateId:emailTemplate.slice(4)}
    :{emailTemplate:(emailTemplate||'standard') as 'standard'|'brief',candidateInviteTemplateId:null};
  const candidateEmailSelect=<label className="space-y-2 text-sm font-medium">
            Candidate email
            <select required aria-label="Candidate email template" className="block w-full rounded border bg-background p-2" value={emailTemplate}
              onChange={e => setEmailTemplate(e.target.value)}>
              <option value="">Choose a template</option>
              <optgroup label="Built-in">
                <option value="standard">Standard invitation</option>
                <option value="brief">Brief confirmation</option>
              </optgroup>
              {candidateTemplates.length>0&&<optgroup label="Your company templates">
                {candidateTemplates.map(t=><option key={t.id} value={'tpl:'+t.id}>{t.name}{t.format==='html'?' · designed':''}</option>)}
              </optgroup>}
            </select>
          </label>;
  const calendarConnected = !!assignedStaff?.googleCalendarConnected && calendar?.status!=='not_connected';
  const staffOptions = selectedStaff?.userId===interviewer&&!staff.some(person=>person.userId===interviewer)?[selectedStaff,...staff]:staff;
  useEffect(()=>{calendarRequest.current?.abort();setCalendar(null);setChecking(false);
    return()=>calendarRequest.current?.abort();
  },[interviewer,start,end]);
  async function checkCalendar(){
    if(!calendarConnected||!start||!end)return;
    calendarRequest.current?.abort();const controller=new AbortController();calendarRequest.current=controller;
    setChecking(true);setError('');try{
    const result=await googleRequest<CalendarAvailability>('/availability',{
      applicationId:application.applicationId,interviewerId:interviewer,
      startsAt:new Date(`${start}+05:30`).toISOString(),endsAt:new Date(`${end}+05:30`).toISOString(),
      ...(existing?{interviewId:existing.interviewId}:{}),
    },'POST',controller.signal);
    if(!controller.signal.aborted)setCalendar(result);
  }catch(cause){if(!controller.signal.aborted)setCalendar({status:'unavailable',available:null,message:cause instanceof Error?cause.message:'We could not check the calendar'});}finally{if(!controller.signal.aborted)setChecking(false);}}
  const readyStages = {technical:['ASSESSMENT_COMPLETED','ROUND1_PENDING_ASSIGNMENT'],managerial:['ROUND2_PENDING_ASSIGNMENT'],hr:['HR_ROUND']};
  const needsException = !existing && !readyStages[round].includes(application.currentStage);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void recruitmentRequest<Page<Staff>&{selected?:Staff|null}>(
        `/staff?role=${ROLE[round]}&search=${encodeURIComponent(search)}&skip=${skip}&selectedUserId=${encodeURIComponent(interviewer)}`,
        undefined,
        "GET",
        controller.signal,
      )
        .then((p) => {
          if(controller.signal.aborted)return;
          setStaff(p.items);
          setSelectedStaff(p.selected||p.items.find(person=>person.userId===interviewer)||null);
          setTotal(p.total);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [round, search, skip, interviewer]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (needsException && override.trim().length < 10) {
      setError('To schedule from this stage, please write a reason of at least 10 characters.');
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = {
        applicationId: application.applicationId,
        round,
        interviewerId: interviewer,
        startsAt: new Date(`${start}+05:30`).toISOString(),
        endsAt: new Date(`${end}+05:30`).toISOString(),
        meetingLink: meeting,
        location,
        sendReminder,candidateReminderTemplateId:candidateReminderTemplateId||null,companyReminderTemplateId:companyReminderTemplateId||null,
        reminderMinutes: reminder ? Number(reminder) : null,
        ...invitationTemplate(),
        companyInviteTemplateId:companyInviteTemplateId||null,
        deferCandidateInvitation:deferInvitation,
        reason,
        overrideReason: override,
        ...(existing ? { expectedRevision: existing.revision } : {}),
      };
      const result=await recruitmentRequest<Interview>(
        existing ? `/interviews/${existing.interviewId}` : "/interviews",
        body,
        existing ? "PUT" : "POST",
      );
      if(result.googleCalendarStatus==='synced')toast.success('Interview scheduled. It has been added to Google Calendar with a reminder.');
      else if(result.googleCalendarStatus&&!['not_configured','not_connected'].includes(result.googleCalendarStatus))toast.message('Interview saved, but Google Calendar needs your attention.',{description:result.googleCalendarError||'The calendar is still updating. Open the interview to check.'});
      if(deferInvitation)setBooking(result); else onSaved();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const preview=emailTemplate && start && (chosenCandidate
    ? <div className="space-y-1"><EmailPreviewFrame template={chosenCandidate} values={previewValues} label="Candidate email preview" height={440}/>
        <p className="text-xs text-muted-foreground">{booking?'Confirm to send this candidate’s invitation.':'Saving sends one email to the candidate and one to the interviewer.'}</p></div>
    : <section aria-label="Interview invitation preview" className="space-y-1 rounded-xl border p-3 text-sm">
          <strong>{existing?'Interview rescheduled':'Interview invitation'} · {round.toUpperCase()}</strong>
          <p>Dear {application.candidate.name}, {existing?'your interview has been rescheduled.':'congratulations on progressing to the next interview stage.'}</p>
          <p>{start.replace('T',' ')} – {end.replace('T',' ')} IST</p>
          {meeting&&<p className="break-all">{meeting}</p>}{location&&<p>{location}</p>}
          {emailTemplate==='standard'&&<p>Please be available at the scheduled time. Contact your recruiter if you need to reschedule.</p>}
          <p className="text-xs">{booking?'Confirm to send this candidate’s invitation.':'Saving sends one email to the candidate and one to the interviewer.'}</p>
        </section>);
  if(booking) return <Modal label="Send interview invitation" onClose={onSaved} dismissible={!busy} className="max-w-xl space-y-4 p-5">
    <h2 className="text-lg font-semibold">Interview saved · {application.candidate.name}</h2>
    {candidateEmailSelect}
    {preview}
    {error&&<p role="alert">{error}</p>}
    <Button variant="outline" disabled={busy} onClick={onSaved}>Send later</Button>
    <Button disabled={busy||!emailTemplate} onClick={async()=>{
      setBusy(true);setError('');
      try {
        await recruitmentRequest('/interviews/'+encodeURIComponent(booking.interviewId)+'/send-invitation',
          {expectedRevision:booking.revision,reason:'I have checked the invitation',...invitationTemplate()},'POST');
        toast.success('Invitation on its way to '+application.candidate.name);onSaved();
      } catch(e){setError(e instanceof Error?e.message:'We could not send the invitation')}
      finally{setBusy(false)}
    }}>Confirm and send invitation</Button>
  </Modal>;
  return (
    <Modal
      label={existing ? "Reschedule interview" : "Schedule interview"}
      onClose={onClose}
      dismissible={!busy}
      className="max-w-2xl p-6"
    >
      <form onSubmit={save} className="space-y-5">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-primary/15 p-3">
            <CalendarPlus className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-xl font-bold">
              {existing ? "Reschedule interview" : "Schedule an interview"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {application.candidate?.name} ·{" "}
              {application.jobTitle || existing?.jobTitle}
            </p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm font-medium">
            Interview round
            <AppSelect
              aria-label="Interview round"
              disabled={!!existing}
              value={round}
              onValueChange={(v) => {
                setRound(v as Round);
                setInterviewer("");
                setSkip(0);
              }}
            >
              <option value="technical">Technical</option>
              <option value="managerial">Managerial</option>
              <option value="hr">HR</option>
            </AppSelect>
          </label>
          <fieldset className="space-y-3 rounded-xl border p-3"><label className="flex gap-2"><input type="checkbox" checked={sendReminder} onChange={e=>setSendReminder(e.target.checked)}/>Send Reminder</label>
          {sendReminder&&<><label className="block">Reminder time<select className="block w-full rounded border bg-background p-2" aria-label="Interview reminder" value={reminder} onChange={e=>setReminder(e.target.value)}>
          <option value="">Use the company setting</option>{[[15,'15 minutes before'],[30,'30 minutes before'],[60,'1 hour before'],[1440,'24 hours before']].map(([minutes,label])=><option key={minutes} value={minutes}>{label}</option>)}</select></label>
          {[['candidate_reminder','Candidate Reminder Template',candidateReminderTemplateId,setCandidateReminderTemplateId],['company_reminder','Company-Side Reminder Template',companyReminderTemplateId,setCompanyReminderTemplateId]].map(([category,label,value,setter])=><label key={String(category)} className="block">{String(label)}<select aria-label={String(label)} className="block w-full rounded border bg-background p-2" value={String(value)} onChange={e=>(setter as (value:string)=>void)(e.target.value)}><option value="">Use the standard reminder</option>{reminderTemplates.filter(t=>t.category===category).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>{reminderTemplates.find(t=>t.id===value)?.format==='html'?<details><summary>Preview reminder</summary><EmailPreviewFrame template={reminderTemplates.find(t=>t.id===value)!} values={{...previewValues,email_heading:'Interview reminder'}} label="Reminder preview" height={380}/></details>
          :reminderTemplates.find(t=>t.id===value)&&<details><summary>Preview reminder</summary><p>{templatePreview(reminderTemplates.find(t=>t.id===value)?.subject||'',{candidate_name:application.candidate.name,start_time:start,job_title:application.jobTitle||'Selected opening'})}</p><p className="whitespace-pre-wrap">{templatePreview(reminderTemplates.find(t=>t.id===value)?.body||'',{candidate_name:application.candidate.name,start_time:start,job_title:application.jobTitle||'Selected opening'})}</p></details>}</label>)}</>}
          </fieldset>
          <div className="space-y-4">
          {!deferInvitation&&candidateEmailSelect}
          <label className="block space-y-2 text-sm font-medium">
            Interviewer email
            <select aria-label="Interviewer email template" className="block w-full rounded border bg-background p-2" value={companyInviteTemplateId}
              onChange={e=>setCompanyInviteTemplateId(e.target.value)}>
              <option value="">Standard interviewer email</option>
              {companyTemplates.map(t=><option key={t.id} value={t.id}>{t.name}{t.format==='html'?' · designed':''}</option>)}
            </select>
          </label>
          </div>
        </div>
        {chosenCompany&&start&&<details className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-medium">Preview the interviewer email</summary>
          <div className="mt-3"><EmailPreviewFrame template={chosenCompany} values={previewValues} label="Interviewer email preview" height={420}/></div></details>}
        <div className="rounded-xl border border-border p-4">
          <label className="text-sm font-medium">
            Find an interviewer
            <Input
              className="mt-2"
              placeholder="Search by name"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSkip(0);
              }}
            />
          </label>
          <label className="mt-3 block text-sm font-medium">
            Assigned interviewer
            <AppSelect
              aria-label="Assigned interviewer"
              value={interviewer}
              onValueChange={setInterviewer}
            >
              <option value="">Choose an interviewer</option>
              {staffOptions.map((s) => (
                <option key={s.userId} value={s.userId}>
                  {s.name}{s.googleCalendarConnected?' · Google Calendar connected':''}
                </option>
              ))}
            </AppSelect>
          </label>
          {application.developerShortlist&&round==='technical'&&!existing&&<p className="mt-3 rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm">This candidate was shortlisted by a reviewer. Schedule this round with the same person, who is already selected.</p>}
          {interviewer&&assignedStaff&&<p role="status" className="mt-3 text-xs text-muted-foreground">
            {assignedStaff.name}{calendarConnected?' has connected Google Calendar.':' has not connected Google Calendar. You can schedule manually; they can connect it later.'}
          </p>}
          <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {total} matching accounts · invite new people through Team &
              Access
            </span>
            <span className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!skip}
                onClick={() => setSkip((n) => n - 50)}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={skip + 50 >= total}
                onClick={() => setSkip((n) => n + 50)}
              >
                Next
              </Button>
            </span>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm font-medium">
            Starts at · IST
            <Input
              aria-label="Interview starts"
              type="datetime-local"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              required
            />
          </label>
          <label className="space-y-2 text-sm font-medium">
            Ends at · IST
            <Input
              aria-label="Interview ends"
              type="datetime-local"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              required
            />
          </label>
        </div>
        {calendarConnected&&<section aria-label="Google Calendar availability" className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 text-sm">
          <h3 className="font-medium">{assignedStaff?.name}’s Google Calendar</h3>
          <p className="text-xs text-muted-foreground">Only clashing meetings block a time. We check again when you save, and add the interview to the calendar with your chosen reminder.</p>
          <Button type="button" variant="outline" disabled={busy||checking||!interviewer||!start||!end} onClick={()=>void checkCalendar()}>{checking&&<Loader2 className="size-4 animate-spin"/>}{checking?'Checking availability…':'Check availability'}</Button>
          {calendar&&<p role="status" className={calendar.available===false||calendar.status==='unavailable'?'text-destructive':'text-muted-foreground'}>{calendar.message}</p>}
        </section>}
        <label className="block space-y-2 text-sm font-medium">
          Meeting link
          <Input
            type="url"
            placeholder="https://meet.google.com/..."
            value={meeting}
            onChange={(e) => setMeeting(e.target.value)}
            maxLength={500}
          />
        </label>
        <label className="block space-y-2 text-sm font-medium">
          Location / joining instructions
          <Input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            maxLength={200}
          />
        </label>
        <label className="block space-y-2 text-sm font-medium">
          {existing ? 'Reason for rescheduling' : 'Reason for scheduling'}
          <Textarea
            aria-label={existing ? 'Rescheduling reason' : 'Scheduling reason'}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={3}
            maxLength={500}
            required
          />
          {existing&&<span className="block text-xs font-normal text-muted-foreground">Say why the time or interviewer is changing. The reason is saved in the interview history.</span>}
        </label>
        {needsException && (
          <details open className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Manual exception for a candidate not yet ready for this round
            </summary>
            <p className="my-2 text-xs text-muted-foreground">
              Current stage: {application.currentStage.replaceAll('_',' ')}. This
              candidate is outside the normal sequence for the selected round.
              Record why you are proceeding; the reason appears in the timeline.
            </p>
            <Textarea
              aria-label="Reason for skipping the usual order"
              placeholder="Say why you are scheduling out of the usual order"
              value={override}
              onChange={(e) => setOverride(e.target.value)}
              maxLength={500}
              minLength={10}
              required
            />
          </details>
        )}
        {preview}
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !interviewer}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {existing ? "Save new schedule" : "Schedule interview"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
