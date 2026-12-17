import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Copy, Link2, Mail, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Modal } from './ui/Modal';
import { istDateTime } from '../lib/istTime';
import { CandidateAccess, CustomAssessment, CustomCandidate, Generated, Page, customRequest, sendEmails } from '../lib/customAssessmentApi';

const SIZE = 20;
const panel = 'rounded-2xl border border-border bg-card p-5 sm:p-6';
const LINK_STATE = { generating: 'Creating…', generated: 'Ready', failed: 'Failed', unconfirmed: 'Unconfirmed' } as const;
const EMAIL_STATE = { not_sent: 'Not sent', sending: 'Sending…', sent: 'Sent', failed: 'Failed', test_mode: 'Test mode, not delivered' } as const;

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

function Candidates({ assessment, onBack }: { assessment: CustomAssessment; onBack: () => void }) {
  const path = `/${encodeURIComponent(assessment.assessmentId)}`;
  const [page, setPage] = useState(0);
  const { data, error, load } = usePage<CustomCandidate>(`${path}/candidates?skip=${page * SIZE}&limit=${SIZE}`);
  const [name, setName] = useState(''), [email, setEmail] = useState('');
  const [busy, setBusy] = useState(''), [failure, setFailure] = useState(''), [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set()), [reasons, setReasons] = useState<Record<string, string>>({});
  const [access, setAccess] = useState<{ name: string; details: CandidateAccess } | null>(null);
  const working = useRef(false);

  const waiting = data?.items.some(row => row.emailState === 'sending' || row.state === 'generating');
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load(true), 5000);
    return () => clearInterval(timer);
  }, [waiting, load]);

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
      <Button variant="ghost" className="ml-auto" disabled={!!busy} onClick={() => void load(true)}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
    </div>
    {error && <Failure message={error} onRetry={() => void load()} />}
    {!data ? !error && <Skeleton aria-label="Loading candidates" className="h-56" />
      : !data.items.length ? <p className={panel + ' text-center text-sm text-muted-foreground'}>No candidates yet. Enter a name and email above to create the first link.</p>
      : <div className="overflow-x-auto rounded-2xl border border-border bg-card"><table className="w-full min-w-[680px] text-left text-sm">
        <caption className="sr-only">Candidates for {assessment.title}. Email, link and password stay hidden until you choose Show.</caption>
        <thead className="bg-muted/40 text-xs text-muted-foreground"><tr><th className="w-10 p-3"><span className="sr-only">Select</span></th>
          {['Candidate', 'Link', 'Available until', 'Email', 'Actions'].map(title => <th key={title} scope="col" className="p-3 font-medium">{title}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{data.items.map(row => <tr key={row.candidateKey}>
          <td className="p-3"><Checkbox aria-label={`Select ${row.name}`} disabled={!!busy || !row.canSend} checked={selected.has(row.candidateKey)} onCheckedChange={checked => toggle(row.candidateKey, checked)} /></td>
          <td className="p-3"><p className="break-words font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">{row.emailMasked}</p></td>
          <td className="p-3"><Badge variant={row.state === 'generated' ? 'secondary' : row.state === 'generating' ? 'outline' : 'destructive'}>{LINK_STATE[row.state]}</Badge>
            {row.error && <p className="mt-1 max-w-56 text-xs text-muted-foreground">{row.error}</p>}</td>
          <td className="p-3 text-xs">{istDateTime(row.endsAt)}{row.expired && <p className="text-destructive">Ended</p>}</td>
          <td className="p-3"><Badge variant={row.emailState === 'sent' ? 'secondary' : row.emailState === 'failed' ? 'destructive' : 'outline'}>{EMAIL_STATE[row.emailState]}</Badge>
            {row.emailedAt && <p className="mt-1 text-xs text-muted-foreground">{istDateTime(row.emailedAt)}</p>}
            {(reasons[row.candidateKey] || row.emailError) && <p className="mt-1 max-w-56 text-xs text-destructive">{reasons[row.candidateKey] || row.emailError}</p>}</td>
          <td className="p-3">{row.canRetry ? <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Try again for ${row.name}`} onClick={() => void retry(row)}>{busy === row.candidateKey ? 'Trying…' : 'Try again'}</Button>
            : row.state === 'generated' && <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Show link and password for ${row.name}`} onClick={() => void show(row)}>Show</Button>}</td>
        </tr>)}</tbody></table></div>}
    {data && <Pager page={page} total={data.total} onChange={setPage} />}
    {access && <Modal label="Assessment link and password" onClose={() => setAccess(null)} className="max-w-xl p-6">
      <h2 className="mb-4 text-xl font-bold">{access.name}</h2><AccessDetails access={access.details} /></Modal>}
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
