import {publicFetch} from '@/src/lib/requestFeedback';
import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { AuthContextType, User } from './authTypes';
import { authFetch, getAccessToken, setAccessToken, setAuthFailureHandler } from './authFetch';
import {rememberSignInMethod,withGoogleTimeout} from './googleConnection';

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const localPreviewUser: User = {
  userId: 'preview-admin',
  orgId: 'northstar-preview',
  email: 'preview@elitehr.local',
  name: 'Maya Singh',
  role: 'admin',
  isActive: true,
  mfaEnabled: false,
  jobAccess: ['view', 'edit', 'create', 'upload'],
};

const localPreviewEnabled =
  import.meta.env.DEV &&
  import.meta.env.MODE !== 'test' &&
  typeof window !== 'undefined' &&
  ['127.0.0.1', 'localhost'].includes(window.location.hostname);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(localPreviewEnabled ? localPreviewUser : null);
  const [token, setTokenState] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!localPreviewEnabled);
  const [impersonatingUser, setImpersonatingUser] = useState<User | null>(null);
  const [originalToken, setOriginalToken] = useState<string | null>(null);
  const [originalUser, setOriginalUser] = useState<User | null>(null);
  const authEpoch = useRef(0);

  const fetchProfile = useCallback(async (viewingAs = false) => {
    const epoch = authEpoch.current;
    try {
      const res = await authFetch('/api/auth/me');
      if (epoch !== authEpoch.current) return;
      if (res.ok) {
        const data = await res.json();
        if (epoch !== authEpoch.current) return;
        setUser(data);
        return data;
      } else if (!viewingAs && (res.status === 401 || res.status === 403)) {
        setUser(null);
        setAccessToken(null);
        setTokenState(null);
        return null;
      }
    } catch {
      // Transport/service failures do not establish that this login was revoked.
      return null;
    }
  }, []);

  const refreshUser = useCallback(async () => {
    await fetchProfile(!!impersonatingUser);
  }, [fetchProfile, impersonatingUser]);

  // Initial bootstrap: try refreshing token using httpOnly cookie
  useEffect(() => {
    if (localPreviewEnabled) {
      setAuthFailureHandler(() => undefined);
      return () => setAuthFailureHandler(() => undefined);
    }
    let mounted = true;
    const bootstrapEpoch = authEpoch.current;

    setAuthFailureHandler(() => {
      if (mounted) {
        setUser(null);
        setTokenState(null);
        setImpersonatingUser(null);
      }
    });

    const initAuth = async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });
        if (bootstrapEpoch !== authEpoch.current) return;
        if (res.ok && mounted) {
          const data = await res.json();
          if (!mounted || bootstrapEpoch !== authEpoch.current) return;
          setAccessToken(data.accessToken);
          setTokenState(data.accessToken);
          setUser(data.user);
        } else if (mounted) {
          setUser(null);
          setAccessToken(null);
          setTokenState(null);
        }
      } catch {
        if (mounted && bootstrapEpoch === authEpoch.current) {
          setUser(null);
          setAccessToken(null);
          setTokenState(null);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    initAuth();
    return () => {
      mounted = false;
    };
  }, []);

  const login = async (email: string, password: string, orgId?: string) => {
    authEpoch.current++;
    const res = await publicFetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, orgId }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'Login failed' }));
      throw new Error(err.detail || 'Login failed');
    }

    const data = await res.json();
    if (data.mfaRequired) {
      return { mfaRequired: true, mfaToken: data.mfaToken };
    }

    setAccessToken(data.accessToken);
    setTokenState(data.accessToken);
    setUser(data.user);
    setLoading(false);
    rememberSignInMethod('password');
    return {};
  };

  const verifyMfa = async (mfaToken: string, code: string) => {
    authEpoch.current++;
    const res = await publicFetch('/api/auth/mfa/verify', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mfaToken, code }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'That verification code did not work. Please try again.' }));
      throw new Error(err.detail || 'That verification code did not work. Please try again.');
    }

    const data = await res.json();
    setAccessToken(data.accessToken);
    setTokenState(data.accessToken);
    setUser(data.user);
  };

  const completeGoogleSignIn = useCallback(async (signal?:AbortSignal) => {
    const epoch=++authEpoch.current;
    const result=await withGoogleTimeout(async requestSignal=>{
      const response=await publicFetch('/api/auth/google/complete',{method:'POST',signal:requestSignal,credentials:'include',headers:{'Content-Type':'application/json'}});
      const data=await response.json().catch(()=>({detail:'Google sign-in failed'}));
      if(!response.ok)throw new Error(data.detail||'Google sign-in failed');return data;
    },signal);
    if(signal?.aborted||epoch!==authEpoch.current)throw new Error('Google sign-in was cancelled. Please try again.');
    if(result.accessToken){setAccessToken(result.accessToken);setTokenState(result.accessToken);setUser(result.user);rememberSignInMethod('google');}
    setLoading(false);
    return result as {mfaRequired?:boolean;mfaToken?:string;returnTo:string;calendarConnected?:boolean};
  },[]);

  const logout = async () => {
    const epoch = ++authEpoch.current;
    if (originalToken) setAccessToken(originalToken);
    setTokenState(null);
    setUser(null);
    setImpersonatingUser(null);
    setOriginalToken(null);
    setOriginalUser(null);
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    } finally {
      if (epoch === authEpoch.current) setAccessToken(null);
    }
  };

  const viewAs = async (targetUserId: string, reason: string) => {
    if (originalToken) throw new Error('Please stop viewing as the current person before switching to someone else.');
    const epoch = authEpoch.current;
    const currentUser = user;
    const res = await authFetch('/api/auth/view-as', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId, reason }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'We could not switch the view. Please try again.' }));
      throw new Error(err.detail || 'We could not switch the view. Please try again.');
    }

    const data = await res.json();
    const currentTok = getAccessToken();
    if (epoch !== authEpoch.current || !currentTok) throw new Error('Your session has changed. Please try again.');
    authEpoch.current++;
    setOriginalToken(currentTok);
    setOriginalUser(currentUser);
    setAccessToken(data.accessToken, { viewAs: true });
    setTokenState(data.accessToken);
    setImpersonatingUser(data.impersonating);
    setUser(data.impersonating);
  };

  const exitViewAs = () => {
    if (originalToken) {
      authEpoch.current++;
      setAccessToken(originalToken);
      setTokenState(originalToken);
      setUser(originalUser);
      setOriginalToken(null);
      setOriginalUser(null);
      setImpersonatingUser(null);
      fetchProfile();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken: token,
        loading,
        impersonatingUser,
        login,
        completeGoogleSignIn,
        verifyMfa,
        logout,
        viewAs,
        exitViewAs,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
