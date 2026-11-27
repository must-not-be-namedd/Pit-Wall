/**
 * Local preview session storage helper (strictly active only when running on localhost
 * and backed by Pit Wall's server-verified HMAC-SHA256 tokens).
 */

export interface LocalAuthSession {
  token: string;
  user: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: true;
  };
}

const STORAGE_KEY = 'pitwall_local_auth_session';

export function isLocalhostOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function getLocalAuthSession(): LocalAuthSession | null {
  if (typeof window === 'undefined' || !isLocalhostOrigin()) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalAuthSession;
    if (parsed?.token && parsed?.user?.uid) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function setLocalAuthSession(session: LocalAuthSession): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota issues
  }
}

export function clearLocalAuthSession(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function isUsingLocalSession(): boolean {
  return Boolean(getLocalAuthSession());
}
