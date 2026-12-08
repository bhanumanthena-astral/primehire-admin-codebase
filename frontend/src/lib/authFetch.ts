import {withRequestFeedback} from './requestFeedback';
/**
 * Authenticated Fetch wrapper.
 * Injects memory-held Bearer access token and automatically handles 401 token rotation.
 */

type AuthSession = {
  token: string | null;
  viewAs: boolean;
  refresh?: Promise<string | null>;
};

let _session: AuthSession = { token: null, viewAs: false };
let _onAuthFailure: (() => void) | null = null;

export function setAccessToken(token: string | null, { viewAs = false } = {}) {
  _session = { token, viewAs };
}

export function getAccessToken(): string | null {
  return _session.token;
}

export function setAuthFailureHandler(handler: () => void) {
  _onAuthFailure = handler;
}

class RefreshUnavailableError extends Error {
  constructor(public response: Response) { super('Authorization service temporarily unavailable'); }
}

async function refreshAccessToken(session: AuthSession): Promise<string | null> {
  if (session.refresh) return session.refresh;

  session.refresh = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (session !== _session) return null;
      if (!res.ok) {
        if (res.status !== 401 && res.status !== 403) throw new RefreshUnavailableError(res);
        session.token = null;
        if (_onAuthFailure) _onAuthFailure();
        return null;
      }
      const data = await res.json();
      if (session !== _session) return null;
      session.token = data.accessToken;
      return session.token;
    } catch (error) {
      if (error instanceof RefreshUnavailableError) throw error;
      throw new RefreshUnavailableError(new Response(JSON.stringify({detail:'Authorization service temporarily unavailable. Please retry shortly.'}), {status:503,headers:{'Content-Type':'application/json','Retry-After':'1'}}));
    } finally {
      session.refresh = undefined;
    }
  })();

  return session.refresh;
}

async function authenticatedRequest(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const session = _session;
  const headers = new Headers(init.headers || {});
  
  if (session.token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${session.token}`);
  }

  // Ensure cookies are included for refresh / auth endpoints
  const opts: RequestInit = {
    ...init,
    headers,
    credentials: init.credentials || 'include',
  };

  let response = await fetch(input, opts);

  // Only the normal sign-in can use the refresh cookie.
  if (response.status === 401 && session === _session && session.token && !session.viewAs) {
    let newToken: string | null;
    try { newToken = await refreshAccessToken(session); }
    catch (error) {
      if (error instanceof RefreshUnavailableError) return error.response.clone();
      throw error;
    }
    if (newToken && session === _session) {
      const retryHeaders = new Headers(init.headers || {});
      retryHeaders.set('Authorization', `Bearer ${newToken}`);
      response = await fetch(input, {
        ...init,
        headers: retryHeaders,
        credentials: init.credentials || 'include',
      });
    }
  }

  return response;
}

export const authFetch = withRequestFeedback(authenticatedRequest);
