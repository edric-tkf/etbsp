import { useCallback, useEffect, useMemo, useState } from 'react';
import type { EtOAuthUser } from '../types/models';
import {
  ET_OAUTH_REDIRECT_STORAGE_KEY,
  getOAuthDb,
  isAllowedSongbookEmail,
} from '../firebase/firebaseClients';
import {
  buildEtOAuthAuthorizeUrl,
  clearStoredEtOAuthSession,
  ET_OAUTH_DEFAULT_ERROR,
  ET_OAUTH_EXPIRED_ERROR,
  exchangeEtOAuthCode,
  isValidOpaqueOAuthCode,
  readStoredEtOAuthUser,
  saveStoredEtOAuthUser,
} from '../utils/etOAuth';

export interface UseEtOAuthResult {
  user: EtOAuthUser | null;
  isAuthorized: boolean;
  isAuthenticating: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithEtOAuth: () => void;
  logoutEtOAuth: () => void;
}

function restoreSavedRouteSafely(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const savedHref = localStorage.getItem(ET_OAUTH_REDIRECT_STORAGE_KEY);
    localStorage.removeItem(ET_OAUTH_REDIRECT_STORAGE_KEY);
    if (!savedHref) return;

    const parsed = new URL(savedHref);
    if (parsed.origin !== window.location.origin) return;

    // Strip any legacy auth parameters if present before restoring hash/path
    const targetPath = `${parsed.pathname}${parsed.hash || ''}`;
    const currentPath = `${window.location.pathname}${window.location.hash || ''}`;
    if (targetPath && targetPath !== currentPath) {
      window.history.replaceState({}, '', targetPath);
    }
  } catch {
    // Ignore malformed saved redirect URLs
  }
}

export function useEtOAuth(): UseEtOAuthResult {
  const [user, setUser] = useState<EtOAuthUser | null>(() => readStoredEtOAuthUser());
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const isAuthorized = useMemo(
    () => Boolean(user && isAllowedSongbookEmail(user.email)),
    [user]
  );

  // Process ET OAuth single-use authorization code callback on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    // Security rule: read ONLY the opaque `code` (or explicit `error`) param,
    // never reading/trusting status, token, email, name, or picture from URL params.
    const rawCode = params.get('code');
    const oauthErrorParam = params.get('error');

    if (rawCode === null && oauthErrorParam === null) {
      return;
    }

    // Immediately strip all query parameters from address bar before async work
    window.history.replaceState({}, '', window.location.pathname);

    if (oauthErrorParam !== null && rawCode === null) {
      setAuthError(ET_OAUTH_DEFAULT_ERROR);
      return;
    }

    if (!isValidOpaqueOAuthCode(rawCode)) {
      setAuthError(ET_OAUTH_EXPIRED_ERROR);
      return;
    }

    let cancelled = false;
    setIsAuthenticating(true);
    setAuthError(null);

    const oauthDb = getOAuthDb();
    const currentOrigin = window.location.origin;

    exchangeEtOAuthCode(oauthDb, rawCode!, currentOrigin).then((result) => {
      if (cancelled) return;

      if (!result.ok) {
        setUser(null);
        setAuthError(result.error);
        setIsAuthenticating(false);
        return;
      }

      saveStoredEtOAuthUser(result.user);
      restoreSavedRouteSafely();
      setUser(result.user);
      setAuthError(null);
      setIsAuthenticating(false);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const signInWithEtOAuth = useCallback(() => {
    setAuthError(null);
    if (typeof window === 'undefined') return;

    try {
      localStorage.setItem(ET_OAUTH_REDIRECT_STORAGE_KEY, window.location.href);
    } catch {
      // Ignore storage errors
    }

    window.location.href = buildEtOAuthAuthorizeUrl(
      window.location.origin,
      window.location.pathname,
      'BILY'
    );
  }, []);

  const logoutEtOAuth = useCallback(() => {
    clearStoredEtOAuthSession();
    setUser(null);
    setAuthError(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return {
    user,
    isAuthorized,
    isAuthenticating,
    authError,
    clearAuthError,
    signInWithEtOAuth,
    logoutEtOAuth,
  };
}
