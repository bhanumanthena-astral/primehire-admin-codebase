import {toast} from '@/components/ui/toast';

type Transport = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function requestFailure(status: number) {
  if (status === 401) return 'Please sign in again and retry.';
  if (status === 403) return 'Your account does not have permission for this action.';
  if (status === 404) return 'This item is no longer available. Refresh the page and try again.';
  if (status === 409) return 'The record has changed. Refresh and try again.';
  if (status === 422) return 'Check the form and try again.';
  if (status === 429) return 'Too many requests. Please try again shortly.';
  return 'The request could not be completed. Please try again.';
}

export async function apiErrorMessage(response: Response) {
  const fallback = requestFailure(response.status);

  try {
    const body = await response.json();
    const detail = body?.detail ?? body;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (typeof detail?.message === 'string') return detail.message;
    if (Array.isArray(detail)) return detail.map(item => item?.msg).filter(Boolean).join(', ') || fallback;
  } catch { /* An empty response still has a useful status. */ }
  return fallback;
}

export function withRequestFeedback(send: Transport): Transport {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const path = url.split('?')[0];
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const assignment = path.endsWith('/developer-assignment');
    let response: Response;
    try {
      response = await send(input, init);
    } catch (error) {
      if (!init?.signal?.aborted && !(error instanceof Error && error.name === 'AbortError'))
        toast.error('Connection interrupted', {description: 'Check your connection and try again.', id:'connection-error'});
      throw error;
    }
    if (!response.ok) {
      toast.error(assignment ? 'Could not save developer assignment' : 'Request unsuccessful', {
        description: response.status >= 500 ? requestFailure(response.status) : await apiErrorMessage(response.clone()), id: assignment ? 'developer-assignment' : 'request-error',
      });
    } else if (assignment) {
      toast.success('Developer assignment saved', {id:'developer-assignment'});
    } else if (path.endsWith('/shortlist-bulk')) {
      const result = await response.clone().json().catch(() => null);
      if (result?.failed?.length) toast.warning('Shortlist needs attention', {description: result.shortlistedIds.length+' shortlisted. '+result.failed.length+' could not be shortlisted.'});
      else if (result?.shortlistedIds?.length) toast.success('Candidates shortlisted for interview scheduling');
    } else if (method !== 'GET' && method !== 'HEAD') {
      toast.success(response.status === 202 ? 'Request accepted' : 'Request completed', {id:'request-completed'});
    }
    return response;
  };
}

export const publicFetch = withRequestFeedback((input, init) => fetch(input, init));
