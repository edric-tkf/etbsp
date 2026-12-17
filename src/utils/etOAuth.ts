import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import type { EtOAuthUser } from '../types/models';
import {
  ALLOWED_SONGBOOK_EMAILS,
  ET_OAUTH_CENTRAL_URL,
  ET_OAUTH_REDIRECT_STORAGE_KEY,
  ET_OAUTH_USER_STORAGE_KEY,
  isAllowedSongbookEmail,
} from '../firebase/firebaseClients';

const SENSITIVE_PROFILE_FIELDS = new Set(['pin', 'pinLoginCode', 'adminSecret2FA']);

export const ET_OAUTH_DEFAULT_ERROR = 'Authentication failed. Please try again.';
export const ET_OAUTH_EXPIRED_ERROR = 'Authentication failed or expired. Please try again.';

export function sanitizeAvatarUrl(rawUrl?: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Ignore invalid avatar URLs
  }
  return '';
}

export function isValidOpaqueOAuthCode(rawCode: string | null | undefined): boolean {
  if (typeof rawCode !== 'string') return false;
  const trimmed = rawCode.trim();
  if (!trimmed || trimmed.length > 256) return false;
  return /^[A-Za-z0-9_-]+$/.test(trimmed);
}

export function stripSensitiveOAuthProfileFields(
  profile: Record<string, unknown>
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(profile)) {
    if (!SENSITIVE_PROFILE_FIELDS.has(key)) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export function buildEtOAuthAuthorizeUrl(
  origin: string,
  pathname: string,
  clientName = 'BILY'
): string {
  const redirectUrl = new URL(ET_OAUTH_CENTRAL_URL);
  redirectUrl.searchParams.set('redirect_uri', `${origin}${pathname}`);
  redirectUrl.searchParams.set('client_name', clientName);
  return redirectUrl.toString();
}

export function readStoredEtOAuthUser(): EtOAuthUser | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ET_OAUTH_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EtOAuthUser> | null;
    if (!parsed || typeof parsed.email !== 'string' || !parsed.email.trim()) {
      return null;
    }
    if (parsed.status === 'disabled') {
      localStorage.removeItem(ET_OAUTH_USER_STORAGE_KEY);
      return null;
    }
    const normalizedEmail = parsed.email.trim().toLowerCase();
    if (!isAllowedSongbookEmail(normalizedEmail)) {
      localStorage.removeItem(ET_OAUTH_USER_STORAGE_KEY);
      return null;
    }
    const cleaned = stripSensitiveOAuthProfileFields(parsed as Record<string, unknown>);
    return {
      ...cleaned,
      uid: String(parsed.uid || normalizedEmail),
      email: normalizedEmail,
      displayName: String(parsed.displayName || normalizedEmail),
      photoURL: sanitizeAvatarUrl(parsed.photoURL),
    };
  } catch {
    return null;
  }
}

export function saveStoredEtOAuthUser(userData: EtOAuthUser): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ET_OAUTH_USER_STORAGE_KEY, JSON.stringify(userData));
    localStorage.removeItem(ET_OAUTH_REDIRECT_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStoredEtOAuthSession(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(ET_OAUTH_USER_STORAGE_KEY);
    localStorage.removeItem(ET_OAUTH_REDIRECT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export type OAuthCodeValidationResult =
  | {
      ok: true;
      email: string;
      uid: string;
      displayName: string;
      photoURL: string;
    }
  | {
      ok: false;
      error: string;
    };

export function validateOAuthCodeRecord(
  data: Record<string, unknown> | undefined | null,
  currentOrigin: string,
  nowMs: number = Date.now()
): OAuthCodeValidationResult {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: ET_OAUTH_EXPIRED_ERROR };
  }

  if (data.used !== false) {
    return { ok: false, error: ET_OAUTH_EXPIRED_ERROR };
  }

  if (
    typeof data.expiresAtMs !== 'number' ||
    !Number.isFinite(data.expiresAtMs) ||
    nowMs > data.expiresAtMs
  ) {
    return { ok: false, error: ET_OAUTH_EXPIRED_ERROR };
  }

  if (
    typeof data.redirectOrigin === 'string' &&
    data.redirectOrigin.trim().length > 0 &&
    data.redirectOrigin !== currentOrigin
  ) {
    return { ok: false, error: ET_OAUTH_EXPIRED_ERROR };
  }

  const verifiedEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  if (!verifiedEmail) {
    return { ok: false, error: ET_OAUTH_EXPIRED_ERROR };
  }

  const uid = typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : verifiedEmail;
  const displayName =
    typeof data.displayName === 'string' && data.displayName.trim()
      ? data.displayName.trim()
      : verifiedEmail;
  const photoURL = sanitizeAvatarUrl(data.photoURL);

  return {
    ok: true,
    email: verifiedEmail,
    uid,
    displayName,
    photoURL,
  };
}

export type ProfileReconciliationResult =
  | { ok: true; user: EtOAuthUser }
  | { ok: false; error: string };

export function reconcileEtOAuthProfile(params: {
  docId?: string;
  profileData?: Record<string, unknown> | null;
  verifiedEmail: string;
  fallbackUid?: string;
  fallbackDisplayName?: string;
  fallbackPhotoUrl?: string;
}): ProfileReconciliationResult {
  const email = params.verifiedEmail.trim().toLowerCase();
  const profile = params.profileData;

  if (profile && typeof profile === 'object') {
    if (profile.status === 'disabled') {
      return { ok: false, error: ET_OAUTH_DEFAULT_ERROR };
    }

    const sanitizedProfile = stripSensitiveOAuthProfileFields(profile);
    const resolvedDisplayName = String(
      sanitizedProfile.displayName ||
        sanitizedProfile.name ||
        params.fallbackDisplayName ||
        email
    ).trim();

    return {
      ok: true,
      user: {
        ...sanitizedProfile,
        uid: params.docId || params.fallbackUid || email,
        email,
        displayName: resolvedDisplayName || email,
        photoURL: sanitizeAvatarUrl(
          sanitizedProfile.photoURL || sanitizedProfile.picture || params.fallbackPhotoUrl
        ),
      },
    };
  }

  return {
    ok: true,
    user: {
      uid: params.fallbackUid || email,
      email,
      displayName: params.fallbackDisplayName || email,
      photoURL: sanitizeAvatarUrl(params.fallbackPhotoUrl),
    },
  };
}

export type CodeExchangeResult =
  | { ok: true; user: EtOAuthUser }
  | { ok: false; error: string };

const inFlightCodeExchanges = new Map<string, Promise<CodeExchangeResult>>();

async function consumeOAuthCodeDocument(
  codeRef: ReturnType<typeof doc>
): Promise<boolean> {
  try {
    await deleteDoc(codeRef);
    return true;
  } catch {
    try {
      await updateDoc(codeRef, {
        used: true,
        usedAt: new Date().toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  }
}

export function exchangeEtOAuthCode(
  oauthDb: Firestore,
  rawCode: string,
  currentOrigin: string
): Promise<CodeExchangeResult> {
  const code = rawCode.trim();
  if (!isValidOpaqueOAuthCode(code)) {
    return Promise.resolve({ ok: false, error: ET_OAUTH_EXPIRED_ERROR });
  }

  const existing = inFlightCodeExchanges.get(code);
  if (existing) return existing;

  const task = (async (): Promise<CodeExchangeResult> => {
    try {
      const codeRef = doc(oauthDb, 'oauth_codes', code);
      const codeSnap = await getDoc(codeRef);

      if (!codeSnap.exists()) {
        return { ok: false, error: ET_OAUTH_EXPIRED_ERROR };
      }

      const rawData = codeSnap.data() as Record<string, unknown>;
      const validation = validateOAuthCodeRecord(rawData, currentOrigin);
      if (!validation.ok) {
        return { ok: false, error: validation.error };
      }

      // Immediately burn single-use code so it cannot be replayed
      const consumed = await consumeOAuthCodeDocument(codeRef);
      if (!consumed) {
        return { ok: false, error: ET_OAUTH_EXPIRED_ERROR };
      }

      if (!isAllowedSongbookEmail(validation.email)) {
        clearStoredEtOAuthSession();
        return {
          ok: false,
          error: `Access denied for ${validation.email}. Only ${ALLOWED_SONGBOOK_EMAILS.join(' or ')} may sign in to BILY.`,
        };
      }

      let matchedDocId: string | undefined;
      let matchedProfileData: Record<string, unknown> | null = null;

      try {
        const rawCodeUid =
          typeof rawData.uid === 'string' ? rawData.uid.trim() : '';

        if (rawCodeUid && !rawCodeUid.includes('/')) {
          const directSnap = await getDoc(doc(oauthDb, 'users', rawCodeUid));
          if (directSnap.exists()) {
            matchedDocId = directSnap.id;
            matchedProfileData = directSnap.data() as Record<string, unknown>;
          }
        }

        if (!matchedProfileData) {
          const usersRef = collection(oauthDb, 'users');
          const querySnap = await getDocs(
            query(usersRef, where('email', '==', validation.email), limit(1))
          );
          if (!querySnap.empty) {
            const firstMatch = querySnap.docs[0];
            matchedDocId = firstMatch.id;
            matchedProfileData = firstMatch.data() as Record<string, unknown>;
          }
        }
      } catch {
        // Fallback cleanly to verified code metadata if profile read fails
      }

      const reconciled = reconcileEtOAuthProfile({
        docId: matchedDocId,
        profileData: matchedProfileData,
        verifiedEmail: validation.email,
        fallbackUid: validation.uid,
        fallbackDisplayName: validation.displayName,
        fallbackPhotoUrl: validation.photoURL,
      });

      if (!reconciled.ok) {
        clearStoredEtOAuthSession();
        return { ok: false, error: reconciled.error };
      }

      return { ok: true, user: reconciled.user };
    } catch {
      return { ok: false, error: ET_OAUTH_DEFAULT_ERROR };
    }
  })().finally(() => {
    window.setTimeout(() => {
      inFlightCodeExchanges.delete(code);
    }, 30_000);
  });

  inFlightCodeExchanges.set(code, task);
  return task;
}
