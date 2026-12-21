import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CustomAssessments } from '../CustomAssessments';
import { sendEmails } from '../../lib/customAssessmentApi';
import { authFetch } from '../../lib/authFetch';

vi.mock('../../lib/authFetch', () => ({ authFetch: vi.fn() }));
// The full report viewer has its own tests; this stand-in shows what it receives and loads one video.
vi.mock('../report/InteractiveStoredReport', () => ({
  InteractiveStoredReport: ({ metadata, loadVideo }: any) => {
    const [url, setUrl] = React.useState('');
    return <div><p>Viewer for {metadata.candidateName} v{metadata.version}</p>
      <button onClick={() => void loadVideo('q1', new AbortController().signal).then(setUrl)}>Play question 1</button>{url && <p>Playing {url}</p>}</div>;
  },
}));

const assessment = { assessmentId: 'JOB-1', title: 'Backend test', roundType: 'TECHNICAL', endsAt: '2027-01-01T04:30:00Z', candidateCount: 2 };
const row = (key: string, changes = {}) => ({ candidateKey: key, name: 'Person ' + key, emailMasked: key + '***@x.test', hasPassword: true,
  state: 'generated', endsAt: '2027-01-01T04:30:00Z', expired: false, emailState: 'not_sent', canSend: true, canRetry: false, ...changes });
const access = { email: 'asha@x.test', link: 'https://assess.test/secret-link', password: 'secret-pass' };
let rows: any[], replies: Record<string, any>, calls: [string, any][];

beforeEach(() => {
  localStorage.clear(); calls = []; replies = {};
  rows = [row('a'), row('b'), row('c', { emailState: 'sent', canSend: false })];
  vi.mocked(authFetch).mockImplementation(async (input, init) => {
    const path = String(input).replace('/api/custom-assessments', ''), call = `${init?.method || 'GET'} ${path}`;
    calls.push([call, init?.body ? JSON.parse(String(init.body)) : undefined]);
    const key = Object.keys(replies).find(entry => call.startsWith(entry));
    const value = key ? (typeof replies[key] === 'function' ? await replies[key]() : replies[key])
      : path.includes('/candidates?') ? { items: rows, total: rows.length }
      : path.startsWith('/available') || path.startsWith('?') ? { items: [assessment], total: 1 } : assessment;
    return value instanceof Response ? value.clone() : new Response(JSON.stringify(value));
  });
});
const problem = (detail: string, status: number) => new Response(JSON.stringify({ detail }), { status });
const posted = (path: string) => calls.filter(([call]) => call === 'POST ' + path);
async function open(first = 'Person a') {
  render(<CustomAssessments />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open Backend test (JOB-1)' }));
  await screen.findByText(first);
}

it('links an assessment, generates access from a name and email once, and stores nothing in the browser', async () => {
  rows = [];
  let finish: (value: unknown) => void = () => undefined;
  replies['POST /JOB-1/candidates'] = () => new Promise(resolve => { finish = resolve; });
  render(<CustomAssessments />);
  fireEvent.click(await screen.findByRole('button', { name: 'Link assessment' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Link Backend test (JOB-1)' }));
  expect(await screen.findByText(/No candidates yet/)).toBeVisible();
  expect(posted('')[0][1]).toEqual({ assessmentId: 'JOB-1' });
  fireEvent.change(screen.getByLabelText('Candidate name'), { target: { value: ' Asha ' } });
  fireEvent.change(screen.getByLabelText('Candidate email'), { target: { value: 'asha@x.test' } });
  const form = screen.getByRole('button', { name: 'Generate assessment' }).closest('form')!;
  fireEvent.submit(form); fireEvent.submit(form);
  finish({ ...row('a', { name: 'Asha' }), alreadyExists: false, credentials: access });
  expect(await screen.findByText(access.link)).toBeVisible();
  expect(screen.getByText(access.password)).toBeVisible();
  expect(posted('/JOB-1/candidates')).toEqual([['POST /JOB-1/candidates', { name: 'Asha', email: 'asha@x.test' }]]);
  expect(JSON.stringify({ ...localStorage })).not.toContain('secret');
  expect(calls.every(([call]) => !/secret|asha/.test(call))).toBe(true);
});

it('selects every waiting candidate across pages, sends once and shows why one failed', async () => {
  replies['GET /JOB-1/sendable'] = { candidateKeys: ['a', 'b', 'other-page'] };
  replies['POST /JOB-1/send-emails'] = { queued: 2, items: [{ candidateKey: 'a', result: 'queued' },
    { candidateKey: 'b', result: 'failed', reason: 'Queue unavailable' }, { candidateKey: 'other-page', result: 'queued' }] };
  await open();
  expect(screen.getByRole('checkbox', { name: 'Select Person c' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: 'Send email (0)' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
  const send = await screen.findByRole('button', { name: 'Send email (3)' });
  await waitFor(() => expect(send).toBeEnabled());
  fireEvent.click(send); fireEvent.click(send);
  expect(await screen.findByText('2 emails queued. 1 not sent.')).toBeVisible();
  expect(screen.getByText('Queue unavailable')).toBeVisible();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send email (1)' })).toBeEnabled());
  expect(posted('/JOB-1/send-emails')).toHaveLength(1);
});

it('sends only ticked candidates', async () => {
  replies['POST /JOB-1/send-emails'] = { queued: 1, items: [{ candidateKey: 'b', result: 'queued' }] };
  await open();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Person a' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Person b' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Person a' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send email (1)' }));
  await screen.findByText('1 email queued.');
  expect(posted('/JOB-1/send-emails')[0][1]).toEqual({ candidateKeys: ['b'] });
});

it('hides access until Show and retries an unconfirmed link', async () => {
  rows = [row('a'), row('b', { state: 'unconfirmed', error: 'PrimeHire did not confirm', canSend: false, canRetry: true })];
  replies['POST /candidates/a/reveal'] = access;
  replies['POST /candidates/b/retry'] = problem('Still not confirmed', 504);
  await open();
  expect(screen.queryByText(access.password)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show link and password for Person a' }));
  expect(await screen.findByText(access.password)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  await waitFor(() => expect(screen.queryByText(access.password)).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Try again for Person b' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Still not confirmed');
});

it('shows a load error with a retry, and an empty state', async () => {
  replies['GET ?'] = problem('Database unavailable', 503);
  render(<CustomAssessments />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Database unavailable');
  replies['GET ?'] = { items: [], total: 0 };
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/No assessments linked yet/)).toBeVisible();
});

it('sends in batches of 100 and keeps going when one batch fails', async () => {
  let call = 0;
  replies['POST /JOB-1/send-emails'] = () => ++call === 1 ? problem('Busy', 503) : { queued: 1, items: [{ candidateKey: '100', result: 'queued' }] };
  const result = await sendEmails('JOB-1', Array.from({ length: 101 }, (_, index) => String(index)));
  expect(result.queued).toBe(1);
  expect(result.items.filter(item => item.reason === 'Busy')).toHaveLength(100);
});

const ready = { attemptState: 'submitted', attemptSubmittedAt: '2026-12-18T13:05:18Z', reportReady: true, reportStatus: 'Completed', syncedAt: '2026-12-18T13:10:00Z' };

it('checks stale candidates on open, shows each status, and opens the report with its video', async () => {
  rows = [row('a', { attemptState: 'not_started', reportReady: false }),
    row('b', { attemptState: 'in_progress', attemptStartedAt: '2026-12-18T12:56:53Z', reportReady: false, syncError: 'PrimeHire could not be reached.' }),
    row('c', { ...ready, emailState: 'sent', canSend: false })];
  replies['GET /candidates/c/report/media-url/q1'] = { url: 'https://media.test/c.webm' };
  replies['GET /candidates/c/report'] = { metadata: { candidateName: 'Person c', version: 2, roundType: 'TECHNICAL', status: 'Completed',
    roundCompletedAt: '2026-12-18T13:05:18Z' }, content: {} };
  await open();
  await waitFor(() => expect(posted('/JOB-1/sync')).toEqual([['POST /JOB-1/sync', { onlyStale: true }]]));
  const table = within(screen.getByRole('table'));
  expect(table.getByText('Not started')).toBeVisible();
  expect(table.getByText('In progress')).toBeVisible();
  expect(screen.getByText('Started 18 Dec 2026, 6:26 pm IST')).toBeVisible();
  expect(screen.getByText('PrimeHire could not be reached.')).toBeVisible();
  expect(screen.getByText('Submitted 18 Dec 2026, 6:35 pm IST')).toBeVisible();
  expect(screen.getByText('Status last checked 18 Dec 2026, 6:40 pm IST')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'View report for Person a' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'View report for Person b' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'View report for Person c' }));
  expect(await screen.findByText('Viewer for Person c v2')).toBeVisible();
  expect(screen.getByText(/Version 2 · Submitted 18 Dec 2026, 6:35 pm IST/)).toBeVisible();
  expect(calls.some(([call]) => call === 'GET /candidates/c/report/media-url/q1')).toBe(false);  // Only on request.
  fireEvent.click(screen.getByRole('button', { name: 'Play question 1' }));
  expect(await screen.findByText('Playing https://media.test/c.webm')).toBeVisible();
});

it('syncs everyone on request, filters by status and explains an unavailable report', async () => {
  replies['POST /JOB-1/sync'] = { queued: 3, hasMore: false };
  replies['GET /candidates/c/report'] = problem('This report is not ready yet. Sync status and reports, then try again.', 409);
  rows = [row('c', ready)];
  await open('Person c');
  fireEvent.click(screen.getByRole('button', { name: 'Sync status and reports' }));
  expect(await screen.findByText(/Checking 3 candidates with PrimeHire/)).toBeVisible();
  expect(posted('/JOB-1/sync').map(([, body]) => body)).toEqual([{ onlyStale: true }, { onlyStale: false }]);
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'report_ready' } });
  await waitFor(() => expect(calls.some(([call]) => call.includes('/JOB-1/candidates?skip=0&limit=20&status=report_ready'))).toBe(true));
  fireEvent.click(await screen.findByRole('button', { name: 'View report for Person c' }));
  expect(await screen.findByText(/This report is not ready yet/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
});

it('changes one candidate\'s dates in IST, asks before restarting an attempt, then offers the email', async () => {
  rows = [row('a', { startsAt: '2026-12-18T09:30:00Z', endsAt: '2027-12-01T04:30:00Z', datesRevision: 2, canChangeDates: true, emailState: 'sent' }),
    row('b', { canChangeDates: false })];
  replies['PUT /candidates/a/dates'] = { result: 'confirm_restart', candidate: rows[0] };
  await open();
  expect(screen.queryByRole('button', { name: 'Change dates for Person b' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Change dates for Person a' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Change dates for Person a' }));
  expect(dialog.getByLabelText('Start (IST)')).toHaveValue('2026-12-18T15:00');
  fireEvent.change(dialog.getByLabelText('End (IST)'), { target: { value: '2028-01-05T23:59' } });
  expect(dialog.getByRole('button', { name: 'Save dates' })).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'More time' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save dates' }));
  const accept = await dialog.findByRole('checkbox', { name: 'I understand their attempt restarts' });
  expect(dialog.getByRole('button', { name: 'Save dates' })).toBeDisabled();
  const changed = { ...rows[0], canEmailDates: true };
  replies['PUT /candidates/a/dates'] = () => { rows = [changed]; return { result: 'changed', candidate: changed }; };
  fireEvent.click(accept);
  fireEvent.click(dialog.getByRole('button', { name: 'Save dates' }));
  expect(await screen.findByText(/Dates changed for Person a/)).toBeVisible();
  const sent = calls.filter(([call]) => call === 'PUT /candidates/a/dates').map(([, value]) => value);
  expect(sent).toEqual([false, true].map(confirmRestart => ({ expectedRevision: 2, startDate: '2026-12-18T09:30:00.000Z',
    endDate: '2028-01-05T18:29:00.000Z', reason: 'More time', confirmRestart })));
  replies['POST /candidates/a/dates/email'] = changed;
  fireEvent.click(await screen.findByRole('button', { name: 'Email the new deadline to Person a' }));
  expect(await screen.findByText('The new deadline is being emailed to Person a.')).toBeVisible();
});

it('keeps the dates dialog open with the reason when PrimeHire does not confirm', async () => {
  rows = [row('a', { startsAt: '2026-12-18T09:30:00Z', endsAt: '2027-12-01T04:30:00Z', canChangeDates: true })];
  replies['PUT /candidates/a/dates'] = problem('PrimeHire did not confirm the new dates.', 504);
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Change dates for Person a' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Change dates for Person a' }));
  fireEvent.change(dialog.getByLabelText('End (IST)'), { target: { value: '2028-01-05T23:59' } });
  fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'More time' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save dates' }));
  expect(await dialog.findByRole('alert')).toBeVisible();
  expect(dialog.getByLabelText('Reason')).toHaveValue('More time');
});
