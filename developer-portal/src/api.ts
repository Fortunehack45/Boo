const TOKEN_KEY = 'boo_dev_token';
const REFRESH_KEY = 'boo_dev_refresh_token';
const API_BASE = String(import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/+$/, '');

export function getApiBase() {
  return API_BASE;
}

export function getDevToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setDevToken(token: string, refreshToken?: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (refreshToken !== undefined) {
      if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
      else localStorage.removeItem(REFRESH_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function tryRefreshDevToken(): Promise<string> {
  let rt = '';
  try {
    rt = localStorage.getItem(REFRESH_KEY) || '';
  } catch {
    return '';
  }
  if (!rt) return '';
  try {
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt }),
    });
    if (!res.ok) return '';
    const data = await res.json().catch(() => ({}));
    if (data.token) {
      setDevToken(data.token, data.refreshToken || rt);
      return String(data.token);
    }
  } catch {
    // ignore
  }
  return '';
}

export async function devApiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
  isRetry = false
): Promise<T> {
  const token = getDevToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  if (res.status === 401 && !isRetry && !path.startsWith('/api/auth/')) {
    const nextToken = await tryRefreshDevToken();
    if (nextToken) {
      return devApiRequest<T>(path, options, true);
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface DevUser {
  id: string;
  username: string;
  display_alias: string;
  avatar_url?: string;
}

export interface DeveloperApp {
  id: string;
  name: string;
  description: string;
  website_url: string;
  client_id: string;
  redirect_uris: string[];
  scopes: string;
  webhook_url: string;
  webhook_secret: string;
  is_active: boolean;
  created_at: string;
}

export interface AiAgent {
  id: string;
  app_id: string | null;
  bot_user_id: string;
  bot_username: string;
  bot_alias: string;
  bot_avatar?: string;
  mode: 'llm' | 'webhook';
  provider: 'openai' | 'gemini' | 'anthropic' | 'deepseek' | 'xai' | 'groq' | 'custom';
  model: string;
  api_base_url: string;
  has_api_key: boolean;
  system_prompt: string;
  webhook_url: string;
  is_active: boolean;
  reply_in_posts: boolean;
  reply_in_comments: boolean;
  reply_in_collabs: boolean;
  reply_in_quotes: boolean;
  allow_boo_context: boolean;
  allow_web_search: boolean;
  only_verified_users: boolean;
  allow_user_location: boolean;
  created_at: string;
}

export interface AiInvocationLog {
  id: string;
  agent_id: string;
  trigger_post_id: string | null;
  trigger_comment_id: string | null;
  reply_comment_id: string | null;
  status: string;
  error_message: string;
  latency_ms: number;
  created_at: string;
  requester_username?: string;
}

export interface DeveloperOverview {
  apps: DeveloperApp[];
  agents: AiAgent[];
  logs: AiInvocationLog[];
}
