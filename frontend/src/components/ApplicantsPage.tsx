import {useAuth} from '../lib/authContext';
import { savedMailTemplates } from '../mockData';
import { AssessmentMailPicker } from './AssessmentMailPicker';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Table, TableHeader, TableRow, TableHead, TableBody, TableCell} from '@/components/ui/table';
import {Checkbox} from '@/components/ui/checkbox';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Applicant,
  BulkSendItem,
  fetchApplicants,
  fetchEmailMode,
  revealPii,
  sendAssessments,
} from '../lib/hiringApi';
import { EmptyNote, Pill, SectionHeader } from './ui/primitives';
import DryRunBanner from './DryRunBanner';
import ScoreBadge from './ScoreBadge';
import {LoadingState} from './ui/LoadingState';

function assessmentTone(state: string): 'success' | 'warning' | 'danger' | 'neutral' | 'info' {
  if (state === 'email_sent') return 'success';
  if (state === 'failed') return 'danger';
  if (state === 'none') return 'neutral';
  return 'info';
}

function assessmentLabel(state: string): string {
  const labels: Record<string, string> = {
    none: 'not sent',
    send_requested: 'sending…',
    upstream_pending: 'sending…',
    link_created: 'sending…',
    email_queued: 'sending…',
    email_sent: 'sent',
    failed: 'failed',
  };
  return labels[state] || state;
}

/**
 * Applicants list (Slice B): masked contact columns, score badge with
 * threshold marker, review flags. Full values only via audited Reveal.
 * Nothing PII is written to localStorage or URLs (memory state only).
 */
export default function ApplicantsPage({ onOpen }: { onOpen: (id: string) => void }) {
  const templates = savedMailTemplates(useAuth().user?.orgId);
  const [templateId, setTemplateId] = useState('');
  const template = templates.find(item => item.id === templateId);
  const [items, setItems] = useState<Applicant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [revealed, setRevealed] = useState<Record<string, Record<string, string>>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<BulkSendItem[] | null>(null);
  const [dryRun, setDryRun] = useState<boolean | null>(null);

  const load = useCallback(async (q?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [list, mode] = await Promise.all([fetchApplicants(q || undefined), fetchEmailMode()]);
      setItems(list);
      setDryRun(mode.dryRun);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not load the applicants. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function onReveal(id: string) {
    try {
      const values = await revealPii(id, ['email', 'phone']);
      setRevealed((prev) => ({ ...prev, [id]: values }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reveal failed.');
    }
  }

  function toggleSelect(applicationId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(applicationId)) next.delete(applicationId);
      else next.add(applicationId);
      return next;
    });
  }

  async function onConfirmSend() {
    setSending(true);
    setError(null);
    try {
      const out = await sendAssessments(Array.from(selected), false, template);
      setResults(out.items);
      setSelected(new Set());
      setConfirming(false);
      await load(query);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not send to all the selected applicants. Please try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4" aria-label="Applicants">
      <SectionHeader
        eyebrow="Hiring"
        title="Applicants"
        subtitle="Candidates found in uploaded resumes, with their match scores. Contact details are hidden until you choose to show them, and each time is recorded."
      />
      <DryRunBanner dryRun={dryRun} />
      {selected.size > 0 && (
        <div className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
          <span>{selected.size} shortlisted candidate(s) selected</span>
          <Button variant="ghost"
            onClick={() => {setTemplateId('');setConfirming(true)}}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
          >
            Send assessments…
          </Button>
          <Button variant="ghost" onClick={() => setSelected(new Set())} className="text-xs opacity-70 hover:underline">
            Clear
          </Button>
        </div>
      )}
      {confirming && (
        <div role="dialog" aria-label="Confirm sending to selected applicants" className="rounded-xl border border-sky-500/50 p-4 text-sm space-y-2">
          <p>
            Send assessment invites to <strong>{selected.size}</strong> shortlisted candidate(s)?
            Each invite is rendered, queued in the encrypted outbox, and tracked per row.
            {dryRun ? ' Dry-run is ON: nothing will be delivered.' : ''}
          </p>
          <div className="flex gap-2">
            <AssessmentMailPicker templates={templates} value={templateId} onChange={setTemplateId}/><Button variant="ghost"
              onClick={() => template && void onConfirmSend()}
              disabled={sending || !template}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              {sending ? 'Queueing…' : 'Confirm send'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)} className="rounded-md border px-3 py-1.5 text-xs">
              Cancel
            </Button>
          </div>
        </div>
      )}
      {results && (
        <div className="rounded-xl border p-3 text-sm space-y-1" aria-label="Sending results">
          <strong>Results:</strong>{' '}
          {results.filter((r) => r.result === 'accepted').length} of {results.length} sent
          {results.filter((r) => r.result !== 'accepted').map((r) => (
            <p key={r.applicationId} className="text-xs">
              <span>Candidate</span>{' '}
              <Pill tone={r.result === 'skipped' ? 'neutral' : 'danger'}>{r.result}</Pill>{' '}
              <span className="opacity-70">{r.reason || ''}</span>
            </p>
          ))}
          <Button variant="ghost" onClick={() => setResults(null)} className="text-xs opacity-70 hover:underline">Dismiss</Button>
        </div>
      )}
      <form
        onSubmit={(e) => { e.preventDefault(); void load(query); }}
        className="flex gap-2"
        aria-label="Search applicants"
      >
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, email or skill…"
          className="w-full max-w-sm rounded-md border px-2 py-1.5 bg-transparent text-sm"
          aria-label="Search applicants"
        />
        <Button variant="ghost" type="submit" className="rounded-md border px-3 py-1.5 text-sm">Search</Button>
      </form>
      {loading && items.length === 0 && <LoadingState label="Loading applicants…" compact/>}
      {!loading && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!loading && !error && items.length === 0 && (
        <EmptyNote>No applicants yet. Upload resumes to create candidate profiles.</EmptyNote>
      )}
      {!error && items.length > 0 && (
        <div className={`overflow-x-auto rounded-xl border transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          <Table className="w-full text-sm">
            <TableHeader>
              <TableRow className="text-left opacity-70">
                <TableHead className="px-3 py-2">Select</TableHead>
                <TableHead className="px-3 py-2">Name</TableHead>
                <TableHead className="px-3 py-2">Email</TableHead>
                <TableHead className="px-3 py-2">Phone</TableHead>
                <TableHead className="px-3 py-2">Skills</TableHead>
                <TableHead className="px-3 py-2">Score</TableHead>
                <TableHead className="px-3 py-2">Assessment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((a) => {
                const parsed = a.resume?.parsedJson || {};
                const rev = revealed[a.applicantId] || {};
                const shortlisted = a.latestApplication?.currentStage === 'SHORTLISTED';
                const appId = a.latestApplication?.applicationId;
                const assess = a.latestApplication?.assessment;
                return (
                  <TableRow key={a.applicantId} className="border-t">
                    <TableCell className="px-3 py-2">
                      {shortlisted && appId && (
                        <Checkbox

                          checked={selected.has(appId)}
                          onCheckedChange={() => toggleSelect(appId)}
                          aria-label={`Select ${a.name} for an assessment`}
                        />
                      )}
                    </TableCell>
                    <TableCell className="px-3 py-2">
                      <Button variant="ghost" onClick={() => onOpen(a.applicantId)} className="font-medium text-accent hover:underline">
                        {a.name}
                      </Button>
                      {a.possibleDuplicate && <span className="ml-2"><Pill tone="warning">Possible duplicate</Pill></span>}
                    </TableCell>
                    <TableCell className="px-3 py-2 font-mono text-xs">
                      {rev.email || a.email}{' '}
                      {!rev.email && (
                        <Button variant="ghost" onClick={() => void onReveal(a.applicantId)} className="text-accent hover:underline" aria-label={`Show contact details for ${a.name}`}>
                          Reveal
                        </Button>
                      )}
                    </TableCell>
                    <TableCell className="px-3 py-2 font-mono text-xs">{rev.phone || a.phone || '—'}</TableCell>
                    <TableCell className="px-3 py-2 text-xs">{(parsed.skills || []).slice(0, 5).join(', ') || '—'}</TableCell>
                    <TableCell className="px-3 py-2">
                      {a.latestApplication ? (
                        <ScoreBadge
                          score={a.latestApplication.matchScore}
                          threshold={a.latestApplication.threshold ?? 60}
                          needsReview={a.latestApplication.needsReview}
                          lowConfidence={a.latestApplication.lowConfidence}
                        />
                      ) : (
                        <span className="text-xs opacity-60">No application yet</span>
                      )}
                    </TableCell>
                    <TableCell className="px-3 py-2">
                      {assess ? (
                        <span title={assess.error || undefined}>
                          <Pill tone={assessmentTone(assess.state)}>{assessmentLabel(assess.state)}</Pill>
                        </span>
                      ) : (
                        <span className="text-xs opacity-60">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
