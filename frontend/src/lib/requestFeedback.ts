import {toast} from '@/components/ui/toast';

type Transport = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function requestFailure(status: number) {
  if (status === 401) return 'Please sign in again and try once more.';
  if (status === 403) return 'You do not have permission to do this.';
  if (status === 404) return 'This item is no longer available. Please refresh the page and try again.';
  if (status === 409) return 'Someone else changed this just now. Please refresh the page and try again.';
  if (status === 422) return 'Please check what you entered and try again.';
  if (status === 429) return 'You are doing that too quickly. Please wait a moment and try again.';
  return 'Something went wrong. Please try again.';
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
      toast.error(assignment ? 'We could not save the assignment' : 'Request unsuccessful', {
        description: response.status >= 500 ? requestFailure(response.status) : await apiErrorMessage(response.clone()), id: assignment ? 'developer-assignment' : 'request-error',
      });
    } else if (assignment) {
      toast.success('Assignment saved', {id:'developer-assignment'});
    } else if (path.endsWith('/shortlist-bulk')) {
      const result = await response.clone().json().catch(() => null);
      if (result?.failed?.length) toast.warning('Some candidates could not be shortlisted', {description: result.shortlistedIds.length+' shortlisted. '+result.failed.length+' could not be shortlisted.'});
      else if (result?.shortlistedIds?.length) toast.success('Candidates shortlisted');
    } else if (method !== 'GET' && method !== 'HEAD') {
      toast.success(response.status === 202 ? 'Received. We are working on it.' : 'Done', {id:'request-completed'});
    }
    return response;
  };
}

export const publicFetch = withRequestFeedback((input, init) => fetch(input, init));
