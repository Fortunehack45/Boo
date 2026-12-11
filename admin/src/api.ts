const LEGACY_TOKEN_KEY = 'boo_admin_token_v1';

try {
  localStorage.removeItem(LEGACY_TOKEN_KEY);
} catch {
  // ignore
}

let inMemoryAdminToken: string | null = null;

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'https://boo-app-production-19b8f0cc.up.railway.app'
).replace(/\/+$/, '');

export function getAdminToken(): string | null {
  return inMemoryAdminToken;
}

export function setAdminToken(token: string | null) {
  inMemoryAdminToken = token || null;
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function tryRefreshAdminToken(): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    if (data?.token && (data.user?.role === 'admin' || data.user?.is_admin)) {
      setAdminToken(String(data.token));
      return String(data.token);
    }
  } catch {
    // ignore refresh failures
  }
  return null;
}

export async function restoreAdminSession(): Promise<string | null> {
  if (inMemoryAdminToken) return inMemoryAdminToken;
  return tryRefreshAdminToken();
}

export async function adminLogout(): Promise<void> {
  const token = getAdminToken();
  setAdminToken(null);
  try {
    await fetch(`${API_BASE_URL}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({}),
    });
  } catch {
    // ignore network errors on logout
  }
}

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  isRetry = false
): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && !isRetry && !path.startsWith('/api/auth/')) {
    const refreshed = await tryRefreshAdminToken();
    if (refreshed) {
      return apiRequest<T>(path, options, true);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function formatNgn(amount: number): string {
  return `₦${Math.round(amount || 0).toLocaleString('en-NG')}`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}
