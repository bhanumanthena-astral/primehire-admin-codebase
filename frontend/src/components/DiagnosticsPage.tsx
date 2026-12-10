import {istDateTime} from '../lib/istTime';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import StatusMark from './reactbits/StatusMark';
import React, { useCallback, useEffect, useState } from 'react';
import { Diagnostics, fetchDiagnostics, retryFailedLlmJobs, retryJob, retryOutboxMessage } from '../lib/hiringApi';
import { EmptyNote, Pill, SectionHeader } from './ui/primitives';
import DryRunBanner from './DryRunBanner';

/** System health for admins: email delivery, background tasks and AI service status. */
export default function DiagnosticsPage() {
  const [data, setData] = useState<Diagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchDiagnostics());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not load the system health details. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function onRetryOutbox(id: string) {
    try {
      await retryOutboxMessage(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not resend this email. Please try again.');
    }
  }

  async function onRetryJob(id: string) {
    try {
      await retryJob(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not retry this task. Please try again.');
    }
  }

  async function onRetryFailedLlm() {
    try {
      const r = await retryFailedLlmJobs();
      setError(null);
      await load();
      if (r.retried === 0) {
        setError('There are no stopped AI tasks to retry.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not retry the AI tasks. Please try again.');
    }
  }

  const emailStatusLabel: Record<string, string> = {
    pending: 'waiting to send',
    sent: 'sent',
    failed: 'failed',
    dead: 'stopped',
    sending: 'sending',
    dry_run: 'test mode (not delivered)',
    suppressed: 'skipped',
  };
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const waitText = (seconds: number) => {
    if (seconds < 90) return `${Math.round(seconds)} seconds`;
    if (seconds < 5400) return `${Math.round(seconds / 60)} minutes`;
    if (seconds < 172800) return `${Math.round(seconds / 3600)} hours`;
    return `${Math.round(seconds / 86400)} days`;
  };
  const capacityStateLabel = (state: string) => (state === 'paused' ? 'Paused' : state === 'ok' || state === 'healthy' ? 'Healthy' : state.charAt(0).toUpperCase() + state.slice(1));

  return (
    <div className="space-y-4" aria-label="System health">
      <SectionHeader
        eyebrow="Administration"
        title="System Health"
        subtitle="See whether emails are going out and background tasks are running. Email contents are never shown here."
      />
      {data && <DryRunBanner dryRun={data.dryRun} />}
      {loading && <div aria-label="Loading system health" className="rounded-xl border p-4"><StatusMark status="running" label="Loading system health…" strike={false}/><Skeleton index={1} className="mt-4 h-16 rounded-lg" aria-hidden="true"/></div>}
      {!loading && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!loading && !error && data && (
        <>
          {data.capacity?.enabled && <section className="space-y-3 rounded-xl border p-4" aria-label="Server capacity">
            <h3 className="font-semibold">Server capacity · {capacityStateLabel(data.capacity.state)}</h3>
            <p className="text-sm">Processor in use: {data.capacity.cpuUsedPercent == null ? 'Still measuring' : `${data.capacity.cpuUsedPercent}%`}</p>
            <p className="text-sm">Memory free: {data.capacity.memoryAvailablePercent ?? 'Unknown'}% · Disk space free: {data.capacity.diskAvailablePercent ?? 'Unknown'}% · Kept in reserve: 30%</p>
            {Date.now() - Date.parse(data.capacity.checkedAt) > 60000 && <p role="alert" className="text-sm text-destructive">Capacity readings are out of date. Please check that resume processing is running.</p>}
            {data.capacity.reasons.map(reason => <p key={reason} role={data.capacity?.state === 'paused' ? 'alert' : 'status'} className="text-sm">{reason}</p>)}
            <p className="text-xs opacity-70">Resume reading and new uploads pause automatically when free capacity drops below 30%. This only checks the server itself, so also review your hosting plan and usage limits with your provider.</p>
            {!!data.capacityAlerts?.length && <details><summary className="cursor-pointer text-sm">Recent capacity warnings</summary>{data.capacityAlerts.map((alert, i) => <p key={i} className="mt-2 text-xs">{istDateTime(alert.checkedAt)} · {capacityStateLabel(alert.state)} · {alert.reasons.join(' ')}</p>)}</details>}
          </section>}
          <div className="flex flex-wrap gap-2 text-sm">
            <span>Emails: {Object.entries(data.outbox).map(([k, v]) => `${v} ${emailStatusLabel[k] ?? k}`).join(' · ') || 'none yet'}</span>
            <span className="opacity-60">Approved recipient list: {data.allowlistConfigured ? 'in use' : 'not set up'}</span>
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Emails that could not be sent ({data.failedOutbox.length})</h3>
            {data.failedOutbox.length === 0 && <EmptyNote>All emails were sent successfully.</EmptyNote>}
            {data.failedOutbox.map((m) => (
              <div key={m.messageId} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm">
                <Pill tone="danger">Not sent</Pill>
                <span className="text-xs opacity-70">{String(m.kind).replaceAll('_', ' ')} → {m.toMasked}</span>
                <span className="text-xs text-destructive">{m.lastError || ''}</span>
                <Button variant="ghost" onClick={() => void onRetryOutbox(m.messageId)} className="ml-auto text-xs text-sky-600 hover:underline">
                  Try again
                </Button>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">AI service status</h3>
              <Button variant="ghost" onClick={() => void onRetryFailedLlm()} className="ml-auto text-xs text-sky-600 hover:underline">
                Retry stopped AI tasks
              </Button>
            </div>
            {!data.llm && <EmptyNote>The AI service has not been used yet.</EmptyNote>}
            {data.llm && (
              <div className="rounded-xl border px-3 py-2 text-sm" aria-label="AI service status card">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={data.llm.breaker.state === 'closed' ? 'success' : 'warning'}>
                    {data.llm.breaker.state === 'closed' ? 'Working normally' : 'Temporarily paused after errors'}
                  </Pill>
                  <span className="text-xs opacity-70">Model: {data.llm.providerModel}</span>
                  <span className="text-xs opacity-70">
                    Request allowance: {data.llm.bucket.tokens} of {data.llm.bucket.capacity} left (refills at {data.llm.bucket.rpm} per minute)
                  </span>
                  <span className="text-xs opacity-70">{plural(data.llm.queuedJobs, 'task', 'tasks')} waiting</span>
                  {data.llm.oldestWaitingSeconds != null && (
                    <span className="text-xs opacity-70">
                      Longest wait: {waitText(data.llm.oldestWaitingSeconds)}
                    </span>
                  )}
                  <span className="text-xs opacity-70">Requests refused for being too frequent in the last hour: {data.llm.rateLimitedLastHour}</span>
                </div>
                {data.llm.lastError ? (
                  <p className="mt-1 text-xs text-destructive">
                    Last problem: {data.llm.lastError.error} · took {data.llm.lastError.latencyMs}ms
                  </p>
                ) : (
                  <p className="mt-1 text-xs opacity-60">No recent AI problems</p>
                )}
                {data.llm.fakeProvider !== 'off' && (
                  <p className="mt-1 text-xs text-warning">Test AI is switched on ({data.llm.fakeProvider}). Do not use this for real candidates.</p>
                )}
              </div>
            )}
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Stopped background tasks ({data.deadJobs.length})</h3>
            {data.deadJobs.length === 0 && <EmptyNote>No background tasks have stopped.</EmptyNote>}
            {data.deadJobs.map((j) => (
              <div key={j.jobId} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm">
                <Pill tone="danger">Stopped</Pill>
                <span className="text-xs opacity-70">{String(j.kind).replaceAll('_', ' ')}</span>
                <span className="text-xs text-destructive">{j.lastError || ''}</span>
                <Button variant="ghost" onClick={() => void onRetryJob(j.jobId)} className="ml-auto text-xs text-sky-600 hover:underline">
                  Try again
                </Button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
