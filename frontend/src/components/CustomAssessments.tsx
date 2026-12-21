import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarClock, Copy, FileText, Link2, Mail, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Modal } from './ui/Modal';
import { istDateTime } from '../lib/istTime';
import { CandidateAccess, CustomAssessment, CustomCandidate, CustomReport, Generated, Page, StatusFilter, changeDates, customRequest, emailDates, loadReport,
  loadReportVideo, sendEmails, syncReports } from '../lib/customAssessmentApi';
import { assessmentFormDate, assessmentInputDate } from '../lib/assessmentManagementApi';
import { InteractiveStoredReport } from './report/InteractiveStoredReport';

const SIZE = 20;
const panel = 'rounded-2xl border border-border bg-card p-5 sm:p-6';
const LINK_STATE = { generating: 'Creating…', generated: 'Ready', failed: 'Failed', unconfirmed: 'Unconfirmed' } as const;
const EMAIL_STATE = { not_sent: 'Not sent', sending: 'Sending…', sent: 'Sent', failed: 'Failed', test_mode: 'Test mode, not delivered' } as const;
const ATTEMPT_STATE = { not_started: 'Not started', in_progress: 'In progress', submitted: 'Submitted' } as const;
const FILTERS: [StatusFilter, string][] = [['', 'All candidates'], ['not_started', 'Not started'], ['in_progress', 'In progress'],
  ['submitted', 'Submitted'], ['report_ready', 'Report ready']];
/** After a sync is queued, the list refreshes quietly for this long while the jobs run. */
const SYNC_WATCH_MS = 60_000;

function Failure({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{message}
    {onRetry && <Button variant="outline" size="sm" className="ml-3" onClick={onRetry}>Try again</Button>}</div>;
}

function Pager({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  if (total <= SIZE) return null;
  return <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
    <span>{page * SIZE + 1}–{Math.min(total, (page + 1) * SIZE)} of {total}</span>
    <div className="flex gap-2"><Button variant="outline" size="sm" disabled={!page} onClick={() => onChange(page - 1)}>Previous</Button>
      <Button variant="outline" size="sm" disabled={(page + 1) * SIZE >= total} onClick={() => onChange(page + 1)}>Next</Button></div></div>;
}

/** Loads one page, ignoring replies that arrive after a newer request. Quiet reloads keep the current rows. */
function usePage<T>(path: string) {
  const [data, setData] = useState<Page<T> | null>(null), [error, setError] = useState('');
  const current = useRef<AbortController | null>(null);
  const load = useCallback(async (quiet = false) => {
    current.current?.abort();
    const controller = current.current = new AbortController();
    if (!quiet) setData(null);
    setError('');
    try {
      const value = await customRequest<Page<T>>(path, undefined, controller.signal);
      if (!controller.signal.aborted) setData(value);
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    }
  }, [path]);
  useEffect(() => { void load(); return () => current.current?.abort(); }, [load]);
  return { data, error, load };
}

function Picker({ onClose, onLinked }: { onClose: () => void; onLinked: (assessment: CustomAssessment) => void }) {
  const [search, setSearch] = useState(''), [query, setQuery] = useState(''), [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState('');
  useEffect(() => {
    if (query === search) return;
    const timer = setTimeout(() => { setQuery(search); setPage(0); }, 250);
    return () => clearTimeout(timer);
  }, [search, query]);
  const { data, error, load } = usePage<CustomAssessment>(`/available?search=${encodeURIComponent(query)}&skip=${page * SIZE}&limit=${SIZE}`);
  async function choose(row: CustomAssessment) {
    if (busy) return;
    setBusy(true); setFailure('');
    try { onLinked(await customRequest<CustomAssessment>('', { assessmentId: row.assessmentId })); }
    catch (cause) { setFailure((cause as Error).message); setBusy(false); }
  }
  return <Modal label="Link assessment" onClose={onClose} dismissible={!busy} className="max-w-xl p-5 sm:p-7">
    <h2 className="text-xl font-bold">Link assessment</h2>
    <p className="mt-1 text-sm text-muted-foreground">Choose a published assessment that has not ended.</p>
    <label className="mt-4 block text-sm font-medium">Find an assessment
      <Input className="mt-1.5" value={search} maxLength={100} placeholder="Search by title or reference" onChange={event => setSearch(event.target.value)} /></label>
    <div className="mt-4 space-y-3">
      {failure && <Failure message={failure} />}
      {error ? <Failure message={error} onRetry={() => void load()} /> : !data ? <Skeleton aria-label="Loading assessments" className="h-40" />
        : !data.items.length ? <p className="py-6 text-center text-sm text-muted-foreground">No open assessments match.</p>
        : <ul className="divide-y divide-border rounded-xl border border-border">{data.items.map(row => <li key={row.assessmentId} className="flex items-center justify-between gap-3 p-3">
          <div className="min-w-0"><p className="break-words text-sm font-semibold">{row.title}</p>
            <p className="text-xs text-muted-foreground">{row.assessmentId} · {row.roundType || 'Round not set'} · {row.endsAt ? `Ends ${istDateTime(row.endsAt)}` : 'No end date'}</p></div>
          <Button size="sm" variant="outline" disabled={busy} aria-label={`Link ${row.title} (${row.assessmentId})`} onClick={() => void choose(row)}>Link</Button></li>)}</ul>}
      {data && <Pager page={page} total={data.total} onChange={setPage} />}
    </div>
  </Modal>;
}

function AccessDetails({ access }: { access: CandidateAccess }) {
  const [copied, setCopied] = useState('');
  async function copy(label: string, value: string) {
    try { await navigator.clipboard.writeText(value); setCopied(`${label} copied.`); }
    catch { setCopied('Copying is blocked here. Select the text and copy it yourself.'); }
  }
  return <dl className="space-y-3 text-sm">
    {([['Email', access.email], ['Assessment link', access.link], ['Password', access.password]] as const).map(([label, value]) => <div key={label}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 flex items-center gap-2"><span className="min-w-0 break-all font-medium">{value || 'Not available'}</span>
        {value && <Button size="sm" variant="ghost" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy(label, value)}><Copy className="h-3.5 w-3.5" /></Button>}</dd></div>)}
    <div role="status" className="text-xs text-muted-foreground">{copied}</div>
  </dl>;
}

function ReportDialog({ candidate, onClose }: { candidate: CustomCandidate; onClose: () => void }) {
  const [report, setReport] = useState<CustomReport | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  const loadVideo = useMemo(() => loadReportVideo(candidate.candidateKey), [candidate.candidateKey]);
  useEffect(() => {
    const controller = new AbortController();
    setReport(null); setError('');
    loadReport(candidate.candidateKey, controller.signal)
      .then(value => { if (!controller.signal.aborted) setReport(value); })
      .catch(cause => { if (!controller.signal.aborted) setError((cause as Error).message); });
    return () => controller.abort();
  }, [candidate.candidateKey, attempt]);
  return <Modal label={`Assessment report for ${candidate.name}`} onClose={onClose} className="h-dvh max-h-dvh w-screen max-w-none rounded-none p-5 sm:p-6">
    {error ? <section className="space-y-4 p-4"><h2 className="text-lg font-bold">Assessment report</h2><Failure message={error} onRetry={() => setAttempt(value => value + 1)} /></section>
      : !report ? <Skeleton aria-label="Loading report" className="h-96" />
      : <section className="space-y-3">
        <h2 className="break-words text-xl font-bold">{candidate.name} · {report.metadata.roundType} report</h2>
        <p className="text-xs text-muted-foreground">{report.metadata.status} · Version {report.metadata.version}
          {report.metadata.roundCompletedAt ? ` · Submitted ${istDateTime(report.metadata.roundCompletedAt)}` : ''}</p>
        <InteractiveStoredReport content={report.content} metadata={report.metadata} canExport onClose={onClose} loadVideo={loadVideo} />
      </section>}
  </Modal>;
}

function DatesDialog({ candidate, closesAt, onClose, onChanged }: { candidate: CustomCandidate; closesAt?: string | null; onClose: () => void; onChanged: () => void }) {
  const [start, setStart] = useState(assessmentInputDate(candidate.startsAt ?? undefined)), [end, setEnd] = useState(assessmentInputDate(candidate.endsAt ?? undefined));
  const [reason, setReason] = useState(''), [restart, setRestart] = useState(candidate.attemptState === 'in_progress'), [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const closed = !!closesAt && Date.parse(closesAt) <= Date.now();
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!start || !end || end <= start || Date.parse(assessmentFormDate(end)) <= Date.now()) { setError('Choose an end in the future that is later than the start.'); return; }
    setBusy(true); setError('');
    try {
      const { result } = await changeDates(candidate.candidateKey, { expectedRevision: candidate.datesRevision ?? 0,
        startDate: assessmentFormDate(start), endDate: assessmentFormDate(end), reason: reason.trim(), confirmRestart: restart && accepted });
      if (result === 'changed') { onChanged(); return; }
      setRestart(true); setAccepted(false);
    } catch (cause) { setError((cause as Error).message); }
    setBusy(false);
  }
  return <Modal label={`Change dates for ${candidate.name}`} onClose={onClose} dismissible={!busy} className="max-w-lg p-6">
    <h2 className="break-words text-xl font-bold">Change dates for {candidate.name}</h2>
    <p className="mt-1 text-sm text-muted-foreground">The link and password stay the same. All times are IST.{closesAt ? ` The assessment itself ${closed ? 'ended' : 'ends'} ${istDateTime(closesAt)}.` : ''}</p>
    {closed && <p className="mt-3 rounded-xl border border-border bg-muted/40 p-3 text-sm">Extend the assessment first with Edit dates on the Assessments page, then change this candidate.</p>}
    <form onSubmit={save} className="mt-5 space-y-4">
      <label className="block text-sm font-medium">Start (IST)<Input className="mt-1.5" type="datetime-local" required disabled={busy} value={start} onChange={event => setStart(event.target.value)} /></label>
      <label className="block text-sm font-medium">End (IST)<Input className="mt-1.5" type="datetime-local" required disabled={busy} value={end} onChange={event => setEnd(event.target.value)} /></label>
      <label className="block text-sm font-medium">Reason<Input className="mt-1.5" required minLength={3} maxLength={300} disabled={busy} value={reason} placeholder="For example: candidate asked for more time" onChange={event => setReason(event.target.value)} /></label>
      {restart && <div className="flex items-start gap-2 rounded-xl border border-destructive/30 p-3 text-sm">
        <Checkbox className="mt-0.5" aria-label="I understand their attempt restarts" checked={accepted} disabled={busy} onCheckedChange={checked => setAccepted(checked === true)} />
        <span>{candidate.name} has started but not submitted. Changing the dates erases that attempt, and they start again. I understand their attempt restarts.</span></div>}
      <p className="text-xs text-muted-foreground">PrimeHire may show “creating the interview” for a few minutes after a change.</p>
      {error && <Failure message={error} />}
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy || reason.trim().length < 3 || (restart && !accepted)}>{busy ? 'Saving…' : 'Save dates'}</Button></div>
    </form>
  </Modal>;
}

function Attempt({ row }: { row: CustomCandidate }) {
  const state = row.attemptState || 'not_started';
  return <>
    <Badge variant={state === 'submitted' ? 'secondary' : 'outline'}>{ATTEMPT_STATE[state]}</Badge>
    {row.attemptSubmittedAt ? <p className="mt-1 text-xs text-muted-foreground">Submitted {istDateTime(row.attemptSubmittedAt)}</p>
      : row.attemptStartedAt && <p className="mt-1 text-xs text-muted-foreground">Started {istDateTime(row.attemptStartedAt)}</p>}
    {state === 'submitted' && !row.reportReady && <p className="mt-1 text-xs text-muted-foreground">Report {(row.reportStatus || 'Processing').toLowerCase()}</p>}
    {row.syncError && <p className="mt-1 max-w-56 text-xs text-destructive">{row.syncError}</p>}
  </>;
}

function Candidates({ assessment, onBack }: { assessment: CustomAssessment; onBack: () => void }) {
  const path = `/${encodeURIComponent(assessment.assessmentId)}`;
  const [page, setPage] = useState(0), [filter, setFilter] = useState<StatusFilter>('');
  const { data, error, load } = usePage<CustomCandidate>(`${path}/candidates?skip=${page * SIZE}&limit=${SIZE}${filter ? `&status=${filter}` : ''}`);
  const [watchUntil, setWatchUntil] = useState(0), [viewing, setViewing] = useState<CustomCandidate | null>(null);
  const [dating, setDating] = useState<CustomCandidate | null>(null);
  const [name, setName] = useState(''), [email, setEmail] = useState('');
  const [busy, setBusy] = useState(''), [failure, setFailure] = useState(''), [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set()), [reasons, setReasons] = useState<Record<string, string>>({});
  const [access, setAccess] = useState<{ name: string; details: CandidateAccess } | null>(null);
  const working = useRef(false);

  const waiting = data?.items.some(row => row.emailState === 'sending' || row.state === 'generating');
  const watching = watchUntil > 0;
  useEffect(() => {
    if (!waiting && !watching) return;
    const timer = setInterval(() => {
      void load(true);
      if (watching && Date.now() > watchUntil) setWatchUntil(0);
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, watching, watchUntil, load]);

  // Opening an assessment checks PrimeHire again for anyone not synced in the last 10 minutes.
  useEffect(() => {
    let live = true;
    syncReports(assessment.assessmentId, true)
      .then(result => { if (live && result.queued) setWatchUntil(Date.now() + SYNC_WATCH_MS); })
      .catch(() => undefined);  // The list still works; the Sync button shows any error.
    return () => { live = false; };
  }, [assessment.assessmentId]);

  /** One action at a time, so a double click cannot start a second request. */
  async function run(label: string, action: () => Promise<void>) {
    if (working.current) return;
    working.current = true; setBusy(label); setFailure(''); setNotice('');
    try { await action(); } catch (cause) { setFailure((cause as Error).message); }
    finally { working.current = false; setBusy(''); }
  }
  async function showGenerated(request: Promise<Generated>) {
    try {
      const result = await request;
      if (result.credentials) { setAccess({ name: result.name, details: result.credentials }); setNotice('Assessment link and password created.'); }
      else setNotice(`${result.name} already has this assessment. Use Show in the list to see the link and password.`);
    } finally { await load(true); }
  }
  const generate = (event: React.FormEvent) => {
    event.preventDefault();
    void run('generate', async () => {
      await showGenerated(customRequest<Generated>(`${path}/candidates`, { name: name.trim(), email: email.trim() }));
      setName(''); setEmail(''); setPage(0);
    });
  };
  const retry = (row: CustomCandidate) => run(row.candidateKey, () => showGenerated(customRequest<Generated>(`/candidates/${row.candidateKey}/retry`, {})));
  const show = (row: CustomCandidate) => run(row.candidateKey, async () => setAccess({ name: row.name, details: await customRequest<CandidateAccess>(`/candidates/${row.candidateKey}/reveal`, {}) }));
  const notify = (row: CustomCandidate) => run(row.candidateKey, async () => {
    await emailDates(row.candidateKey);
    setNotice(`The new deadline is being emailed to ${row.name}.`);
    await load(true);
  });
  const selectAll = () => run('select', async () => {
    const { candidateKeys } = await customRequest<{ candidateKeys: string[] }>(`${path}/sendable`);
    setSelected(new Set(candidateKeys));
    if (!candidateKeys.length) setNotice('There are no candidates waiting for an email.');
  });
  const send = () => run('send', async () => {
    const result = await sendEmails(assessment.assessmentId, [...selected]);
    const missed = result.items.filter(item => item.result !== 'queued');
    setReasons(Object.fromEntries(missed.map(item => [item.candidateKey, item.reason || 'Not sent'])));
    setSelected(new Set(missed.filter(item => item.result === 'failed').map(item => item.candidateKey)));
    setNotice(`${result.queued} email${result.queued === 1 ? '' : 's'} queued.${missed.length ? ` ${missed.length} not sent.` : ''}`);
    await load(true);
  });
  const sync = () => run('sync', async () => {
    const result = await syncReports(assessment.assessmentId);
    setNotice(result.queued ? `Checking ${result.queued} candidate${result.queued === 1 ? '' : 's'} with PrimeHire. The list updates as results arrive.${result.hasMore ? ' Select Sync again for the rest.' : ''}`
      : 'There are no candidates with an assessment link to check yet.');
    if (result.queued) setWatchUntil(Date.now() + SYNC_WATCH_MS);
  });
  const lastSynced = data?.items.reduce<string | null>((latest, row) => row.syncedAt && (!latest || row.syncedAt > latest) ? row.syncedAt : latest, null);
  const toggle = (key: string, checked: boolean) => setSelected(previous => {
    const next = new Set(previous);
    if (checked) next.add(key); else next.delete(key);
    return next;
  });

  return <section className="space-y-5">
    <Button variant="outline" disabled={!!busy} onClick={onBack}><ArrowLeft className="mr-2 h-4 w-4" />Back to linked assessments</Button>
    <header><h1 className="break-words text-2xl font-bold">{assessment.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{assessment.assessmentId} · {assessment.roundType || 'Round not set'} · {assessment.endsAt ? `Ends ${istDateTime(assessment.endsAt)}` : 'Each link stays open for 7 days'}</p></header>
    <form onSubmit={generate} className={panel + ' grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]'}>
      <label className="text-sm font-medium">Candidate name<Input className="mt-1.5" required maxLength={200} autoComplete="off" value={name} onChange={event => setName(event.target.value)} /></label>
      <label className="text-sm font-medium">Candidate email<Input className="mt-1.5" type="email" required maxLength={254} autoComplete="off" value={email} onChange={event => setEmail(event.target.value)} /></label>
      <Button type="submit" disabled={!!busy || !name.trim() || !email.trim()}>{busy === 'generate' ? 'Generating…' : 'Generate assessment'}</Button>
    </form>
    {failure && <Failure message={failure} />}
    {notice && <p role="status" className="rounded-xl border border-border bg-primary/10 p-4 text-sm">{notice}</p>}
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" disabled={!!busy || !data?.total} onClick={() => void selectAll()}>{busy === 'select' ? 'Selecting…' : 'Select all'}</Button>
      {selected.size > 0 && <Button variant="ghost" disabled={!!busy} onClick={() => setSelected(new Set())}>Clear selection</Button>}
      <Button disabled={!!busy || !selected.size} onClick={() => void send()}><Mail className="mr-2 h-4 w-4" />{busy === 'send' ? 'Sending…' : `Send email (${selected.size})`}</Button>
      <Button variant="outline" disabled={!!busy || !data?.total} onClick={() => void sync()}>
        <RefreshCw className={'mr-2 h-4 w-4' + (watching ? ' animate-spin' : '')} />{busy === 'sync' ? 'Queuing…' : 'Sync status and reports'}</Button>
      <label className="ml-auto flex items-center gap-2 text-sm">Status
        <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={filter}
          onChange={event => { setFilter(event.target.value as StatusFilter); setPage(0); setSelected(new Set()); }}>
          {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <Button variant="ghost" disabled={!!busy} onClick={() => void load(true)}>Refresh</Button>
    </div>
    <p className="text-xs text-muted-foreground" role="status">{watching ? 'Checking with PrimeHire…' : lastSynced ? `Status last checked ${istDateTime(lastSynced)}` : 'Status has not been checked with PrimeHire yet.'}</p>
    {error && <Failure message={error} onRetry={() => void load()} />}
    {!data ? !error && <Skeleton aria-label="Loading candidates" className="h-56" />
      : !data.items.length ? <p className={panel + ' text-center text-sm text-muted-foreground'}>{filter ? 'No candidates have this status.' : 'No candidates yet. Enter a name and email above to create the first link.'}</p>
      : <div className="overflow-x-auto rounded-2xl border border-border bg-card"><table className="w-full min-w-[820px] text-left text-sm">
        <caption className="sr-only">Candidates for {assessment.title}. Email, link and password stay hidden until you choose Show.</caption>
        <thead className="bg-muted/40 text-xs text-muted-foreground"><tr><th className="w-10 p-3"><span className="sr-only">Select</span></th>
          {['Candidate', 'Link', 'Available until', 'Email', 'Assessment', 'Actions'].map(title => <th key={title} scope="col" className="p-3 font-medium">{title}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{data.items.map(row => <tr key={row.candidateKey}>
          <td className="p-3"><Checkbox aria-label={`Select ${row.name}`} disabled={!!busy || !row.canSend} checked={selected.has(row.candidateKey)} onCheckedChange={checked => toggle(row.candidateKey, checked)} /></td>
          <td className="p-3"><p className="break-words font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">{row.emailMasked}</p></td>
          <td className="p-3"><Badge variant={row.state === 'generated' ? 'secondary' : row.state === 'generating' ? 'outline' : 'destructive'}>{LINK_STATE[row.state]}</Badge>
            {row.error && <p className="mt-1 max-w-56 text-xs text-muted-foreground">{row.error}</p>}</td>
          <td className="p-3 text-xs">{istDateTime(row.endsAt)}{row.expired && <p className="text-destructive">Ended</p>}
            {row.datesError && <p className="mt-1 max-w-56 text-destructive">{row.datesError}</p>}
            {row.canEmailDates && <p className="mt-1 max-w-56 text-muted-foreground">Invitation email shows the old deadline.</p>}
            {row.datesEmailed && <p className="mt-1 max-w-56 text-muted-foreground">New deadline email requested.</p>}</td>
          <td className="p-3"><Badge variant={row.emailState === 'sent' ? 'secondary' : row.emailState === 'failed' ? 'destructive' : 'outline'}>{EMAIL_STATE[row.emailState]}</Badge>
            {row.emailedAt && <p className="mt-1 text-xs text-muted-foreground">{istDateTime(row.emailedAt)}</p>}
            {(reasons[row.candidateKey] || row.emailError) && <p className="mt-1 max-w-56 text-xs text-destructive">{reasons[row.candidateKey] || row.emailError}</p>}</td>
          <td className="p-3"><Attempt row={row} /></td>
          <td className="p-3"><div className="flex flex-wrap gap-2">{row.canRetry ? <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Try again for ${row.name}`} onClick={() => void retry(row)}>{busy === row.candidateKey ? 'Trying…' : 'Try again'}</Button>
            : row.state === 'generated' && <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Show link and password for ${row.name}`} onClick={() => void show(row)}>Show</Button>}
            {row.canChangeDates && <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Change dates for ${row.name}`} onClick={() => setDating(row)}>
              <CalendarClock className="mr-1.5 h-3.5 w-3.5" />Change dates</Button>}
            {row.canEmailDates && <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Email the new deadline to ${row.name}`} onClick={() => void notify(row)}>
              <Mail className="mr-1.5 h-3.5 w-3.5" />Email new deadline</Button>}
            {row.reportReady && <Button size="sm" disabled={!!busy} aria-label={`View report for ${row.name}`} onClick={() => setViewing(row)}>
              <FileText className="mr-1.5 h-3.5 w-3.5" />View report</Button>}</div></td>
        </tr>)}</tbody></table></div>}
    {data && <Pager page={page} total={data.total} onChange={setPage} />}
    {access && <Modal label="Assessment link and password" onClose={() => setAccess(null)} className="max-w-xl p-6">
      <h2 className="mb-4 text-xl font-bold">{access.name}</h2><AccessDetails access={access.details} /></Modal>}
    {dating && <DatesDialog candidate={dating} closesAt={assessment.endsAt} onClose={() => { setDating(null); void load(true); }}
      onChanged={() => { setNotice(`Dates changed for ${dating.name}. Their link and password stay the same.`); setFailure(''); setDating(null); void load(true); }} />}
    {viewing && <ReportDialog candidate={viewing} onClose={() => setViewing(null)} />}
  </section>;
}

export function CustomAssessments() {
  const [page, setPage] = useState(0), [picking, setPicking] = useState(false), [open, setOpen] = useState<CustomAssessment | null>(null);
  const { data, error, load } = usePage<CustomAssessment>(`?skip=${page * SIZE}&limit=${SIZE}`);
  if (open) return <Candidates key={open.assessmentId} assessment={open} onBack={() => { setOpen(null); void load(); }} />;
  return <section className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">Custom Assessment Creator</h1>
      <p className="mt-2 text-sm text-muted-foreground">Link an assessment, create a link and password for each candidate, then email them together.</p></div>
      <Button onClick={() => setPicking(true)}><Link2 className="mr-2 h-4 w-4" />Link assessment</Button></header>
    {error ? <Failure message={error} onRetry={() => void load()} /> : !data ? <Skeleton aria-label="Loading linked assessments" className="h-56" />
      : !data.items.length ? <p className={panel + ' text-center text-sm text-muted-foreground'}>No assessments linked yet. Choose Link assessment to start.</p>
      : <ul className="grid gap-3 sm:grid-cols-2">{data.items.map(row => <li key={row.assessmentId} className={panel + ' flex flex-col gap-3'}>
        <div><h2 className="break-words font-semibold">{row.title}</h2><p className="mt-1 text-xs text-muted-foreground">{row.assessmentId} · {row.roundType || 'Round not set'}</p></div>
        <p className="text-sm">{row.candidateCount ?? 0} candidate{row.candidateCount === 1 ? '' : 's'}{row.endsAt ? ` · Ends ${istDateTime(row.endsAt)}` : ''}</p>
        <Button variant="outline" className="mt-auto self-start" aria-label={`Open ${row.title} (${row.assessmentId})`} onClick={() => setOpen(row)}>Open</Button></li>)}</ul>}
    {data && <Pager page={page} total={data.total} onChange={setPage} />}
    {picking && <Picker onClose={() => setPicking(false)} onLinked={assessment => { setPicking(false); setOpen(assessment); }} />}
  </section>;
}
