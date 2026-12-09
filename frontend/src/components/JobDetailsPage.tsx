import {AdminHiringProgress} from './AdminHiringProgress';
import {friendlyStatus} from '../lib/friendlyLabels';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import {JobStatusControl} from './JobStatusControl';
import {JobAccessModal} from './JobAccessControls';
import {hasJobAccess,isJobAdmin,acceptsResumes} from '../lib/jobAccess';
import { jobLocalInput, jobUtcInput, jobDate, setJobTimezone } from '../lib/jobTimezone';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  archiveJob,
  setJobLifecycle,
  closeJob,
  deleteJob,
  fetchJobActivity,
  fetchJobDetail,
  fetchJobNotifications,
  fetchUserDirectory,
  assignJobDeveloper,
  AuditEntry,
  DirectoryUser,
  Job,
  JobApplicationSummary,
  JobDetail,
  JobNotification,
} from '../lib/hiringApi';
import { useAuth } from '../lib/authContext';
import { EmptyNote, PAButton } from './ui/primitives';
import { LifecycleBadge, jobActionsFor } from './JobLifecycle';
import { AssignModal, ConfirmAction, EditJobModal, ReopenModal } from './JobsPage';
import {JobHiringProgress} from './JobHiringProgress';
import { actorForUserId, resolveOwner } from './assignees';

const MANAGING_ROLES = new Set(['super_admin', 'admin', 'hr', 'recruiter']);

function fmtExp(job: Job): string {
  const { minExperienceYears: min, maxExperienceYears: max } = job;
  if (min == null && max == null) return '—';
  if (min != null && max != null) return min === max ? `${min} yrs` : `${min}–${max} yrs`;
  if (min != null) return `${min}+ yrs`;
  return `≤ ${max as number} yrs`;
}

function fmtDateTime(iso: string | null | undefined): string { return jobDate(iso); }

function fmtDate(iso: string | null | undefined): string { return jobDate(iso); }

function fmtValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) return fmtDateTime(value);
    return value.length > 90 ? `${value.slice(0, 87)}…` : value;
  }
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : '—';
  if (typeof value === 'object') {
    const s = JSON.stringify(value);
    return s.length > 90 ? `${s.slice(0, 87)}…` : s;
  }
  return String(value);
}

function sanitizeJd(html: string): string {
  return DOMPurify.sanitize(html || '', {
    ALLOWED_TAGS: ['p', 'h1', 'h2', 'ul', 'ol', 'li', 'blockquote', 'a', 'b', 'i', 'strong', 'em', 'br'],
    ALLOWED_ATTR: ['href'],
  });
}

function ActivityItem({ entry, directory }: { entry: AuditEntry; directory: DirectoryUser[] }) {
  const details = (entry.details || {}) as Record<string, unknown>;
  const changes = (details.changes || {}) as Record<string, { from?: unknown; to?: unknown }>;
  return (
    <div className="relative">
      <span aria-hidden className="ehr-timeline-dot done" />
      <div className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
        {fmtDateTime(entry.createdAt)}
      </div>
      <ActivityTitle entry={entry} directory={directory} />
      <ActivityDetails entry={entry} changes={changes} details={details} directory={directory} />
    </div>
  );
}

function ActorName({ entry, directory }: { entry: AuditEntry; directory: DirectoryUser[] }) {
  const actor = actorForUserId(entry.actorUserId, directory);
  return (
    <span>
      {actor.name}
      {actor.email && actor.name !== actor.email && (
        <span className="font-medium text-muted-foreground"> · {actor.email}</span>
      )}
    </span>
  );
}

function ActivityTitle({ entry, directory }: { entry: AuditEntry; directory: DirectoryUser[] }) {
  const by = <ActorName entry={entry} directory={directory} />;
  switch (entry.action) {
    case 'job.create':
      return <div className="mt-0.5 text-[0.8125rem] font-bold">Job created by {by}</div>;
    case 'job.update': {
      const fields = Object.keys((entry.details as Record<string, unknown> || {}).changes || {});
      return (
        <div className="mt-0.5 text-[0.8125rem] font-bold">
          {fields.length > 0 ? `Updated ${fields.join(', ')}` : 'Job updated'} · by {by}
        </div>
      );
    }
    case 'job.assign':
      return <div className="mt-0.5 text-[0.8125rem] font-bold">Assignee changed · by {by}</div>;
    case 'job.developer_assign':
      return <div className="mt-0.5 text-[0.8125rem] font-bold">Developer assignment changed · by {by}</div>;
    case 'job.close':
      return <div className="mt-0.5 text-[0.8125rem] font-bold">Job closed · by {by}</div>;
    case 'job.reopen':
      return <div className="mt-0.5 text-[0.8125rem] font-bold">Job reopened · by {by}</div>;
    case 'job.archive':
      return <div className="mt-0.5 text-[0.8125rem] font-bold">Job archived · by {by}</div>;
    case 'job.delete':
      return <div className="mt-0.5 text-[0.8125rem] font-bold">Job deleted · by {by}</div>;
    default:
      return <div className="mt-0.5 text-[0.8125rem] font-bold">{entry.action} · by {by}</div>;
  }
}

function ActivityDetails({
  entry, changes, details, directory,
}: {
  entry: AuditEntry;
  changes: Record<string, { from?: unknown; to?: unknown }>;
  details: Record<string, unknown>;
  directory: DirectoryUser[];
}) {
  const rows: { field: string; from: unknown; to: unknown }[] = [];
  for (const [field, pair] of Object.entries(changes)) {
    if (pair && typeof pair === 'object' && ('from' in pair || 'to' in pair)) {
      rows.push({ field, from: pair.from, to: pair.to });
    }
  }
  if (entry.action === 'job.assign' && rows.length === 0 && 'from' in details) {
    rows.push({ field: 'assigneeUserId', from: details.from, to: details.to });
  }
  if (entry.action === 'job.developer_assign' && rows.length === 0 && 'from' in details) {
    rows.push({ field: 'assignedDeveloperUserId', from: details.from, to: details.to });
  }
  if (rows.length === 0) {
    if (entry.action === 'job.close' && details.reason) {
      return <div className="text-xs text-muted-foreground">Reason: {fmtValue(details.reason)}</div>;
    }
    return null;
  }
  const idLike = (field: string) =>
    ['assigneeUserId', 'assignedDeveloperUserId'].includes(field) || field.toLowerCase().includes('actor');
  return (
    <ul className="mt-1 space-y-0.5">
      {rows.map((r) => (
        <li key={r.field} className="text-xs text-muted-foreground">
          <span className="font-bold text-foreground/80">{r.field}</span>{' '}
          {idLike(r.field) ? <UserRef userId={String(r.from ?? '')} directory={directory} /> : fmtValue(r.from)}{' '}
          <span aria-hidden>→</span>{' '}
          {idLike(r.field) ? <UserRef userId={String(r.to ?? '')} directory={directory} /> : fmtValue(r.to)}
        </li>
      ))}
    </ul>
  );
}

function UserRef({ userId, directory }: { userId: string; directory: DirectoryUser[] }) {
  const info = actorForUserId(userId || null, directory);
  return (
    <span>
      {info.name}
      {info.email && info.name !== info.email && (
        <span> · {info.email}</span>
      )}
    </span>
  );
}

function ApplicationRow({
  app, onOpen,
}: {
  app: JobApplicationSummary;
  onOpen: (applicantId: string) => void;
}) {
  const applicantId = String(app.applicantId || '');
  return (
    <li className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
      <div className="min-w-0">
        <div className="truncate text-[0.75rem] font-bold">
          {String(app.candidateName || app.name || '') || 'Candidate'}
        </div>
        <div className="text-[0.6875rem] text-muted-foreground">
          {friendlyStatus(String(app.currentStage || ''), 'No stage')} · {friendlyStatus(String(app.status || 'active'))}
        </div>
      </div>
      {applicantId && (
        <Button variant="ghost"
          type="button"
          onClick={() => onOpen(applicantId)}
          className="shrink-0 cursor-pointer rounded-md border border-border px-2 py-1 text-[0.6875rem] font-bold text-muted-foreground transition-colors hover:border-[var(--ring)] hover:text-foreground"
        >
          View candidate
        </Button>
      )}
    </li>
  );
}

function NotificationRow({ item }: { item: JobNotification }) {
  const status = String(item.status || 'pending').toLowerCase();
  const label =
    status === 'sent' ? 'Sent' :
    status === 'failed' ? 'Failed' :
    status === 'sending' ? 'Sending' : 'Waiting to send';
  const tone =
    status === 'sent'
      ? 'bg-[var(--success-soft)] text-success border-success/30'
      : status === 'failed'
        ? 'bg-[var(--destructive-soft)] text-destructive border-destructive/30'
        : 'bg-[var(--primary-soft)] text-foreground/80 border-border';
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
      <div className="min-w-0">
        <div className="truncate text-[0.78125rem] font-bold" title={item.subject || ''}>
          {item.toName ? `To ${item.toName}` : 'Notification to the person managing this job'}
          {item.toMasked ? <span className="font-medium text-muted-foreground"> · {item.toMasked}</span> : null}
        </div>
        <div className="mt-0.5 text-[0.6875rem] text-muted-foreground">
          {item.sentVia === 'dry_run' ? 'Saved (test mode, not sent)' : label}
          {typeof item.attempts === 'number' && item.attempts > 0 ? ` · ${item.attempts} attempt${item.attempts === 1 ? '' : 's'}` : ''}
          {status === 'failed' && item.lastError ? ` · ${item.lastError}` : ''}
        </div>
      </div>
      <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[0.6875rem] font-bold ${tone}`}>
        {item.sentVia === 'dry_run' ? 'Dry-run' : label}
      </span>
    </li>
  );
}

export default function JobDetailsPage({
  jobId, onBack, onChanged, onDeleted, onUpload, onShowApplications, onLoaded, initialDetail,
}: {
  onUpload?: (job:Job)=>void;
  onShowApplications?: () => void;
  jobId: string;
  onBack: () => void;
  onChanged: (job: Job) => void;
  onLoaded?: (job: Job) => void;
  initialDetail?: Promise<JobDetail>;
  onDeleted: (jobId: string) => void;
}) {
  const { user } = useAuth();
  const canManage = isJobAdmin(user) || hasJobAccess(user,'edit');
  const [accessOpen,setAccessOpen]=useState(false);
  const [developerAssigning,setDeveloperAssigning]=useState(false);
  const [developerId,setDeveloperId]=useState('');

  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [activity, setActivity] = useState<AuditEntry[]>([]);
  const [notifications, setNotifications] = useState<JobNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [activityLoading, setActivityLoading] = useState(true);
  const [notifLoading, setNotifLoading] = useState(true);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [applicationOffset, setApplicationOffset] = useState(0);

  const firstDetail = useRef(initialDetail);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const pending = firstDetail.current;
      const result = await (pending ?? fetchJobDetail(jobId, applicationOffset));
      setDetail(result);
      onLoaded?.(result.job);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'We could not load this job. Please try again.';
      setError(/404/.test(message) ? 'We could not find this job.' : message);
    } finally {
      firstDetail.current = undefined;
      setLoading(false);
    }
  }, [jobId, applicationOffset, onLoaded]);

  const loadActivity = useCallback(async () => {
    setActivityLoading(true);
    try {
      const res = await fetchJobActivity(jobId);
      setActivity(res.items);
    } catch {
      setActivity([]);
    } finally {
      setActivityLoading(false);
    }
  }, [jobId]);

  const loadNotifications = useCallback(async () => {
    setNotifLoading(true);
    setNotifError(null);
    try {
      const res = await fetchJobNotifications(jobId);
      setNotifications(res.items);
    } catch (e) {
      setNotifications([]);
      setNotifError(e instanceof Error ? e.message : 'We could not load the notifications. Please try again.');
    } finally {
      setNotifLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    void load();
  }, [load]);

  const detailReady = detail?.job.jobId === jobId;
  useEffect(() => {
    if (!detailReady) return;
    void loadActivity();
    void loadNotifications();
  }, [detailReady, loadActivity, loadNotifications]);

  // Directory for owner names + the assign modal (managers only).
  useEffect(() => {
    if (!canManage || !detailReady) return;
    let cancelled = false;
    (async () => {
      try {
        const users = await fetchUserDirectory();
        if (!cancelled) setDirectory(users);
      } catch {
        if (!cancelled) setDirectory([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canManage, detailReady]);

  async function refreshJob(): Promise<Job | null> {
    try {
      const fresh = await fetchJobDetail(jobId);
      setDetail(fresh);
      onChanged(fresh.job);
      return fresh.job;
    } catch {
      return null;
    }
  }

  async function runAction(fn: () => Promise<unknown>, opts?: { remove?: boolean; removeId?: string }) {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await fn();
      if (opts?.remove && opts.removeId) {
        onDeleted(opts.removeId);
        return;
      }
      const job = updated as Job;
      setDetail((d) => (d ? { ...d, job } : d));
      onChanged(job);
      void loadActivity();
      void loadNotifications();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  function openApplicant(applicantId: string) {
    window.dispatchEvent(new CustomEvent('elite:open-applicant', { detail: { applicantId } }));
  }



  if (loading && detail?.job.jobId !== jobId) {
    return (
      <div className="space-y-4" aria-label="Loading job details">
        <Skeleton index={0} className="h-8 w-64 rounded-lg" />
        <Skeleton index={1} className="h-40 rounded-[1.25rem]" />
        <Skeleton index={2} className="h-40 rounded-[1.25rem]" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <PAButton variant="secondary" onClick={onBack}>← Back to Jobs</PAButton>
        <div role="alert" className="rounded-[1.25rem] border border-border bg-card p-8 text-center shadow-[var(--shadow-card)]">
          <p className="text-[0.9375rem] font-bold">{error || 'We could not find this job.'}</p>
          <PAButton variant="secondary" className="mt-4" onClick={() => void load()}>Retry</PAButton>
        </div>
      </div>
    );
  }

  const { job, applications, counts } = detail;
  const lifecycle = (job.lifecycleStatus || 'DRAFT').toUpperCase();
  const actions = {...jobActionsFor(lifecycle, isJobAdmin(user), counts.total ?? 0),canEdit:hasJobAccess(user,'edit',job)&&lifecycle!=='ARCHIVED'};
  const canRestoreArchived = lifecycle==='ARCHIVED' && user?.role==='super_admin';
  const owner = resolveOwner(job, directory);
  const developers = directory.filter(person => person.role === 'technical_interviewer' && person.isActive);

  return (
    <div className="space-y-5" aria-label="Job details">
      <PAButton variant="secondary" onClick={onBack}>← Back to Jobs</PAButton>

      {/* ── Header ── */}
      <div className="ehr-rise rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">Job details</div>
            <h1 className="mt-1 text-[1.5rem] font-semibold tracking-tight">{job.title}</h1>
            <p className="mt-0.5 text-[0.84375rem] font-semibold text-muted-foreground">
              {job.jobRole || '—'} · {job.companyName || '—'}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <LifecycleBadge status={lifecycle} />
              <span className="font-mono text-[0.75rem] text-muted-foreground" title={job.jobId}>
                Job reference: {job.jobKey}
              </span>
            </div>
          </div>
          {acceptsResumes(job)&&hasJobAccess(user,'upload',job)&&<PAButton onClick={()=>{if(user?.role==="admin"){window.dispatchEvent(new Event("admin-upload-resumes"));document.querySelector('[aria-label="Step-by-step hiring guide"]')?.scrollIntoView({behavior:"smooth"})}else onUpload?.(job)}}>Upload resumes</PAButton>}
          {canManage && (
            <div className="flex flex-wrap items-center gap-1.5">
              {isJobAdmin(user)&&<JobStatusControl compact job={job} busy={busy} canRestoreArchived={canRestoreArchived} onChange={status=>{
                if(status==='OPEN'&&['CLOSED','ARCHIVED'].includes(lifecycle)){setReopening(true);return;}
                void runAction(()=>status==='CLOSED'?closeJob(job.jobId):status==='ARCHIVED'?archiveJob(job.jobId):setJobLifecycle(job.jobId,status as "OPEN"|"ON_HOLD"));
              }}/>}
              {isJobAdmin(user)&&lifecycle!=='ARCHIVED'&&<PAButton variant="secondary" onClick={()=>setAccessOpen(true)}>Who can access</PAButton>}
              {isJobAdmin(user)&&lifecycle!=='ARCHIVED'&&<PAButton variant="secondary" onClick={()=>{setDeveloperId(job.assignedDeveloperUserId||'');setDeveloperAssigning(value=>!value)}}>{job.assignedDeveloperName ? `Developer: ${job.assignedDeveloperName}` : 'Assign developer'}</PAButton>}
              {accessOpen&&<JobAccessModal job={job} onClose={()=>setAccessOpen(false)} onSaved={updated=>{onChanged(updated);void load();}}/>}
              {isJobAdmin(user) && ['DRAFT', 'OPEN', 'ON_HOLD'].includes(lifecycle) && (
                <PAButton disabled={busy} onClick={() => void runAction(() => setJobLifecycle(job.jobId, lifecycle === 'OPEN' ? 'ON_HOLD' : 'OPEN'))}>
                  {lifecycle === 'DRAFT' ? 'Publish' : lifecycle === 'OPEN' ? 'Put on hold' : 'Resume'}
                </PAButton>
              )}
              {actions.canEdit && <EditButton onClick={() => setEditing(true)} />}
              {actions.canAssign && (
              <Button variant="ghost" type="button" onClick={() => setAssigning(true)}
                className="cursor-pointer rounded-md border border-border bg-card px-2.5 py-1.5 text-[0.75rem] font-bold transition-colors hover:border-[var(--ring)]">
                Assign
              </Button>
              )}
              {actions.canClose && (
                <ConfirmAction label="Close" confirmLabel="Close this job?"
                  title="Are you sure you want to close this job? New applications will no longer be accepted."
                  busy={busy} onConfirm={() => void runAction(() => closeJob(job.jobId))} />
              )}
              {(actions.canReopen || canRestoreArchived) && (
                <Button variant="ghost" type="button" onClick={() => setReopening(true)}
                  className="cursor-pointer rounded-md border border-border bg-card px-2.5 py-1.5 text-[0.75rem] font-bold transition-colors hover:border-[var(--ring)]">
                  {canRestoreArchived?'Restore job':'Reopen'}
                </Button>
              )}
              {actions.canArchive && (
                <ConfirmAction label="Archive" confirmLabel="Archive this job?" busy={busy}
                  onConfirm={() => void runAction(() => archiveJob(job.jobId))} />
              )}
              {actions.canDelete && (
                <ConfirmAction label="Delete" confirmLabel="Delete this job permanently?" tone="danger" busy={busy}
                  onConfirm={() => void runAction(() => deleteJob(job.jobId), { remove: true, removeId: job.jobId })} />
              )}
            </div>
          )}
          {developerAssigning&&isJobAdmin(user)&&<form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={async event => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setActionError(null);
            try {
              const updated = await assignJobDeveloper(job.jobId, developerId || null);
              onChanged(updated);
              setDeveloperAssigning(false);
              await load();
            } catch (error) {
              setActionError(error instanceof Error ? error.message : 'We could not assign the developer. Please try again.');
            } finally {
              setBusy(false);
            }
          }}>
            <label className="text-sm font-semibold" htmlFor="job-developer">Assigned developer</label>
            <select id="job-developer" value={developerId} onChange={event=>setDeveloperId(event.target.value)} className="ehr-input rounded-md px-3 py-2">
              <option value="">Unassigned</option>{developers.map(person=><option key={person.userId} value={person.userId}>{person.name} · {person.email}</option>)}
            </select>
            <PAButton type="submit" disabled={busy}>{busy ? "Saving…" : "Save developer"}</PAButton>
          </form>}
        </div>
        {actionError && (
          <div role="alert" className="mt-3 rounded-xl border border-destructive/30 bg-[var(--destructive-soft)] px-4 py-2 text-[0.78125rem] font-medium text-destructive">
            {actionError}
          </div>
        )}
        <dl className="mt-4 grid gap-x-8 sm:grid-cols-3">
          <InfoRow label="Positions" value={`${job.positionsTotal ?? 1} total · ${job.positionsFilled ?? 0} filled · ${job.positionsRemaining ?? '?'} left`} />
          <InfoRow
            label="Assignee"
            wrap
            value={(
              <>
                <span className="block">{owner.name || owner.email || 'Unassigned'}</span>
                {owner.name && owner.email && owner.name !== owner.email && <span className="block">{owner.email}</span>}
                {!owner.active && (owner.userId || owner.email) && (
                  <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[0.6875rem] font-bold text-[var(--warning)]">
                    Inactive — preserved
                  </span>
                )}
              </>
            )}
          />
          <InfoRow label="Experience" value={fmtExp(job)} />
        </dl>
      </div>

      {user?.role==="admin"?<AdminHiringProgress key={job.jobId} job={job} onChanged={()=>void load()} onJobChanged={onChanged}/>:(<JobHiringProgress key={job.jobId} job={user && user.role!=="viewer"?job:undefined} onJobChanged={onChanged} jobId={job.jobId} pipeline={job.pipeline} onRefresh={()=>void load()}/>)}

      {/* ── Overview ── */}
      <details aria-label="Job overview" className="ehr-rise ehr-rise-1 rounded-[1.25rem] border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:p-4">
        <summary className="cursor-pointer text-[0.875rem] font-semibold tracking-tight">Job overview</summary>
        <dl className="mt-2 grid gap-x-10 md:grid-cols-2">
          <InfoRow label="Company Name" value={job.companyName || '—'} />
          <InfoRow label="Job reference" value={job.jobKey} mono />
          <InfoRow label="Job Role" value={job.jobRole || '—'} />
          <InfoRow label="Job Title" value={job.title} />
          <InfoRow label="Department" value={job.department || '—'} />
          <InfoRow label="Work Mode" value={job.workMode || '—'} />
          <InfoRow label="Location" value={job.location || '—'} />
          <InfoRow label="Opened At" value={fmtDate(job.openedAt)} />
          <InfoRow label="Closes At" value={fmtDate(job.closesAt)} />
          <InfoRow label="Assignee Email" value={job.assigneeEmail || '—'} wrap />
          <InfoRow label="Assigned Developer" value={job.assignedDeveloperName || 'Unassigned'} />
        </dl>
        {(job.keywords?.length ?? 0) > 0 && (
          <div className="mt-3">
            <div className="text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Keywords</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {job.keywords!.map((k) => (
                <span key={k} className="rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[0.71875rem] font-bold">{k}</span>
              ))}
            </div>
          </div>
        )}
      </details>

      {/* ── JD ── */}
      <details aria-label="Job description" className="ehr-rise ehr-rise-2 rounded-[1.25rem] border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:p-4">
        <summary className="cursor-pointer text-[0.875rem] font-semibold tracking-tight">Job Description</summary>
        {job.jdHtml ? (
          <div
            className="ehr-richtext !min-h-0 mt-2 !p-0"
            dangerouslySetInnerHTML={{ __html: sanitizeJd(job.jdHtml) }}
          />
        ) : (
          <p className="mt-2 whitespace-pre-wrap text-[0.84375rem] leading-relaxed">
            {job.jdText || job.description || 'No description.'}
          </p>
        )}
      </details>

      {/* ── Applications ── */}
      <details aria-label="Applications" className="ehr-rise ehr-rise-3 rounded-[1.25rem] border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:p-4">
        <summary className="cursor-pointer text-[0.875rem] font-semibold tracking-tight">
          Applications <span className="text-muted-foreground">({counts.total ?? applications.length})</span>
        </summary>
        {onShowApplications&&user?.role!=='viewer'&&<PAButton variant="secondary" className="mt-3" onClick={onShowApplications}>Show applications</PAButton>}
        {applications.length === 0 ? (
          <p className="mt-2 text-[0.8125rem] text-muted-foreground">
            {user?.role === 'viewer' && counts.total > 0 ? 'You need hiring access to see candidate details.' : 'No applications yet.'}{' '}
            {job.acceptingApplications ? 'This job is open and accepting applications.' : lifecycle === 'CLOSED' ? 'This job should stop accepting applications.' : 'This job is not accepting new applications.'}
          </p>
        ) : (
          <ul className="mt-3 grid gap-2 md:grid-cols-2">
            {applications.map((a) => (
              <ApplicationRow key={String(a.applicationId)} app={a} onOpen={openApplicant} />
            ))}
          </ul>
        )}
        {user?.role !== 'viewer' && counts.total > 20 && <div className="mt-3 flex items-center gap-3">
          <PAButton variant="secondary" disabled={applicationOffset === 0} onClick={() => setApplicationOffset(v => Math.max(0,v-20))}>Previous applications</PAButton>
          <span>{applicationOffset + 1}–{Math.min(applicationOffset+20,counts.total)} of {counts.total}</span>
          <PAButton variant="secondary" disabled={applicationOffset+20 >= counts.total} onClick={() => setApplicationOffset(v => v+20)}>Next applications</PAButton>
        </div>}
      </details>

      {/* ── Activity ── */}
      <section aria-label="Activity" className="ehr-rise ehr-rise-4 rounded-[1.25rem] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
        <h2 className="text-[0.875rem] font-semibold tracking-tight">Activity</h2>
        {activityLoading ? (
          <Skeleton index={1} className="mt-3 h-16 rounded-lg" aria-label="Loading activity" />
        ) : activity.length === 0 ? (
          <EmptyNote>No activity recorded yet.</EmptyNote>
        ) : (
          <div className="ehr-timeline mt-4 space-y-5">
            {activity.map((entry) => (
              <ActivityItem key={entry.auditId} entry={entry} directory={directory} />
            ))}
          </div>
        )}
      </section>

      {/* ── Notifications (read-only visibility over the existing outbox) ── */}
      <section aria-label="Notifications" className="ehr-rise rounded-[1.25rem] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
        <h2 className="text-[0.875rem] font-semibold tracking-tight">Emails sent about this job</h2>
        <p className="mt-1 text-[0.75rem] text-muted-foreground">
          Emails sent to the person managing this job. The Activity list above shows who changed the assignment and when.
        </p>
        {notifLoading ? (
          <Skeleton index={2} className="mt-3 h-16 rounded-lg" aria-label="Loading notifications" />
        ) : notifError ? (
          <div role="alert" className="mt-3 rounded-xl border border-border bg-muted/40 px-4 py-3 text-[0.78125rem] text-muted-foreground">
            Could not load notification status.{' '}
            <Button variant="ghost" type="button" onClick={() => void loadNotifications()} className="font-bold underline underline-offset-2">Retry</Button>
          </div>
        ) : notifications.length === 0 ? (
          <EmptyNote>No notifications yet.</EmptyNote>
        ) : (
          <ul className="mt-3 space-y-2">
            {notifications.map((n) => (
              <NotificationRow key={n.messageId} item={n} />
            ))}
          </ul>
        )}
      </section>

      {editing && (
        <EditJobModal
          job={job}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            setDetail((d) => (d ? { ...d, job: updated } : d));
            onChanged(updated);
            setEditing(false);
          }}
          onError={setActionError}
        />
      )}
      {assigning && (
        <AssignModal
          job={job}
          directory={directory}
          openCounts={{}}
          onClose={() => setAssigning(false)}
          onSaved={(updated) => {
            setDetail((d) => (d ? { ...d, job: updated } : d));
            onChanged(updated);
            setAssigning(false);
            void loadActivity();
            void loadNotifications();
          }}
          onError={setActionError}
          onRefresh={refreshJob}
        />
      )}
      {reopening && (
        <ReopenModal
          job={job}
          onClose={() => setReopening(false)}
          onSaved={(updated) => {
            setDetail((d) => (d ? { ...d, job: updated } : d));
            onChanged(updated);
            setReopening(false);
          }}
          onError={setActionError}
        />
      )}
    </div>
  );
}

function InfoRow({ label, value, mono, wrap = false }: { label: string; value: React.ReactNode; mono?: boolean; wrap?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-2 last:border-0">
      <dt className="shrink-0 text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">{label}</dt>
      <dd className={`min-w-0 text-right text-[0.8125rem] font-semibold ${wrap ? '[overflow-wrap:anywhere]' : 'truncate'} ${mono ? 'font-mono text-[0.75rem]' : ''}`} title={typeof value === 'string' ? value : undefined}>{value}</dd>
    </div>
  );
}

function EditButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" type="button" onClick={onClick}
      className="cursor-pointer rounded-md border border-border bg-card px-2.5 py-1.5 text-[0.75rem] font-bold transition-colors hover:border-[var(--ring)]">
      Edit
    </Button>
  );
}
