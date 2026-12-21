import { authFetch } from './authFetch';
import { apiErrorMessage } from './requestFeedback';
import type { ReportContent, ReportMetadata } from './reportingApi';

export type CustomAssessment = { assessmentId: string; title: string; roundType?: string | null; endsAt?: string | null; candidateCount?: number };
export type CandidateAccess = { email: string; link: string | null; password: string | null };
export type CustomCandidate = {
  candidateKey: string; name: string; emailMasked: string; error?: string | null; hasPassword: boolean;
  state: 'generating' | 'generated' | 'failed' | 'unconfirmed'; startsAt?: string | null; endsAt?: string | null; expired: boolean;
  emailState: 'not_sent' | 'sending' | 'sent' | 'failed' | 'test_mode'; emailError?: string | null; emailedAt?: string | null;
  canSend: boolean; canRetry: boolean;
  attemptState: AttemptState; attemptStartedAt?: string | null; attemptSubmittedAt?: string | null;
  datesRevision?: number; datesChangedAt?: string | null; datesError?: string | null;
  canChangeDates?: boolean; canEmailDates?: boolean; datesEmailed?: boolean;
  reportStatus?: string | null; reportReady: boolean; syncedAt?: string | null; syncError?: string | null;
};
export type AttemptState = 'not_started' | 'in_progress' | 'submitted';
export type StatusFilter = '' | AttemptState | 'report_ready';
export type SyncResult = { queued: number; hasMore: boolean };
export type CustomReport = { metadata: ReportMetadata; content: ReportContent };
export type Generated = CustomCandidate & { alreadyExists?: boolean; credentials?: CandidateAccess };
export type SendResult = { queued: number; items: { candidateKey: string; result: 'queued' | 'skipped' | 'failed'; reason?: string }[] };
export type Page<T> = { items: T[]; total: number };

const base = `${((import.meta as any).env?.VITE_API_URL || '').replace(/\/+$/, '')}/api/custom-assessments`;
/** Names, emails, links and passwords travel only in request and response bodies. */
export async function customRequest<T>(path = '', body?: unknown, signal?: AbortSignal, method = 'POST'): Promise<T> {
  const response = await authFetch(base + path, { signal, ...(body === undefined ? {} : {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  if (!response.ok) throw new Error(await apiErrorMessage(response));
  return response.json();
}

export const SEND_BATCH = 100;
/** The server accepts 100 candidates at a time; a failed batch leaves earlier ones sent. */
export async function sendEmails(assessmentId: string, keys: string[]): Promise<SendResult> {
  const total: SendResult = { queued: 0, items: [] };
  for (let start = 0; start < keys.length; start += SEND_BATCH) {
    const batch = keys.slice(start, start + SEND_BATCH);
    try {
      const result = await customRequest<SendResult>(`/${encodeURIComponent(assessmentId)}/send-emails`, { candidateKeys: batch });
      total.queued += result.queued; total.items.push(...result.items);
    } catch (cause) {
      total.items.push(...batch.map(candidateKey => ({ candidateKey, result: 'failed' as const, reason: (cause as Error).message })));
    }
  }
  return total;
}

export const syncReports = (assessmentId: string, onlyStale = false) =>
  customRequest<SyncResult>(`/${encodeURIComponent(assessmentId)}/sync`, { onlyStale });
export type DatesResult = { result: 'changed' | 'confirm_restart'; candidate: CustomCandidate };
/** The candidate keeps the same link and password; only the window at PrimeHire moves. */
export const changeDates = (candidateKey: string, body: { expectedRevision: number; startDate: string; endDate: string; reason: string; confirmRestart: boolean }) =>
  customRequest<DatesResult>(`/candidates/${encodeURIComponent(candidateKey)}/dates`, body, undefined, 'PUT');
export const emailDates = (candidateKey: string) =>
  customRequest<CustomCandidate>(`/candidates/${encodeURIComponent(candidateKey)}/dates/email`, {});
export const loadReport = (candidateKey: string, signal?: AbortSignal) =>
  customRequest<CustomReport>(`/candidates/${encodeURIComponent(candidateKey)}/report`, undefined, signal);
/** Each video URL is fetched (and audited) only when someone opens that question. */
export const loadReportVideo = (candidateKey: string) => async (reference: string, signal: AbortSignal) =>
  (await customRequest<{ url: string }>(`/candidates/${encodeURIComponent(candidateKey)}/report/media-url/${encodeURIComponent(reference)}`, undefined, signal)).url;
