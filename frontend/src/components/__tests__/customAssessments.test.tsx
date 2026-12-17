import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CustomAssessments } from '../CustomAssessments';
import { sendEmails } from '../../lib/customAssessmentApi';
import { authFetch } from '../../lib/authFetch';

vi.mock('../../lib/authFetch', () => ({ authFetch: vi.fn() }));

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
async function open() {
  render(<CustomAssessments />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open Backend test (JOB-1)' }));
  await screen.findByText('Person a');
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
