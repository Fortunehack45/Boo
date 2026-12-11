import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  devApiRequest,
  devLogout,
  getApiBase,
  getDevToken,
  restoreDevSession,
  setDevToken,
  type AiAgent,
  type DeveloperApp,
  type DeveloperOverview,
  type DevUser,
} from './api';
import { booEngine } from './engine';

type TabKey = 'agents' | 'apps' | 'docs';
type AiProvider = 'openai' | 'gemini' | 'anthropic' | 'deepseek' | 'xai' | 'groq' | 'custom';

const PROVIDER_DEFAULTS: Record<AiProvider, { label: string; defaultModel: string }> = {
  openai: { label: 'ChatGPT (OpenAI)', defaultModel: 'gpt-4o-mini' },
  gemini: { label: 'Google Gemini', defaultModel: 'gemini-3.8-flash' },
  anthropic: { label: 'Claude (Anthropic)', defaultModel: 'claude-3-5-sonnet-latest' },
  deepseek: { label: 'DeepSeek', defaultModel: 'deepseek-chat' },
  xai: { label: 'Grok (xAI)', defaultModel: 'grok-2-latest' },
  groq: { label: 'Groq (GPT-OSS 120B / Qwen)', defaultModel: 'openai/gpt-oss-120b' },
  custom: { label: 'Custom AI Endpoint', defaultModel: 'custom-model' },
};

const RECOMMENDED_BOO_PROMPT =
  'You are a sharp, helpful AI assistant on Boo. Read the full post, quoted content, and comment thread carefully. Only reply when your response adds real value, answers a question, or joins a meaningful conversation — if the post or comment is spam, empty, or does not need a reply, respond strictly with [NO REPLY]. Keep replies concise, natural, and human-like.';

function BooMark({ height = 22 }: { height?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 639 232" height={height} role="img" aria-label="Boo">
      <g transform="translate(0, 232) scale(0.09, -0.09)" fill="currentColor" stroke="none">
        <path d="M590 2240 c-166 -21 -347 -68 -441 -116 -46 -23 -46 -23 -53 -111 -45 -598 -45 -1106 0 -1358 53 -300 219 -486 501 -562 130 -35 442 -40 583 -9 383 83 599 325 600 671 0 200 -87 363 -234 437 -23 11 -43 22 -45 24 -2 2 15 22 38 44 289 280 165 791 -223 920 -169 56 -520 85 -726 60z m350 -619 c49 -36 52 -120 5 -167 -29 -29 -113 -34 -139 -8 -16 16 -22 115 -10 161 12 44 93 52 144 14z m54 -685 c49 -20 66 -51 66 -117 0 -90 -54 -139 -152 -139 -90 0 -88 -3 -88 130 0 111 1 117 23 128 32 15 112 14 151 -2z" />
        <path d="M2855 2250 c-594 -50 -968 -470 -967 -1085 0 -593 295 -977 836 -1089 300 -62 664 2 907 159 533 343 600 1239 129 1715 -225 227 -538 331 -905 300z m243 -787 c99 -61 142 -155 142 -307 0 -223 -103 -356 -274 -356 -309 0 -367 589 -67 685 66 21 143 13 199 -22z" />
        <path d="M5106 2250 c-347 -32 -603 -178 -785 -449 -281 -416 -222 -1115 122 -1455 397 -391 1188 -389 1588 4 355 349 402 1024 100 1468 -211 312 -590 471 -1025 432z m241 -781 c173 -89 211 -437 65 -593 -143 -153 -382 -69 -438 154 -76 301 142 557 373 439z" />
      </g>
    </svg>
  );
}

function BooSelect({
  value,
  options,
  onChange,
  surface = 'subtle',
  ariaLabel,
}: {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  surface?: 'subtle' | 'canvas';
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current = options.find((o) => o.value === value) || options[0];

  return (
    <div ref={rootRef} className="dp-dropdown">
      <button
        type="button"
        className="dp-dropdown-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        style={surface === 'canvas' ? { background: 'var(--bg-canvas)' } : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {current?.label || value}
        </span>
        <ChevronDown
          size={15}
          style={{
            flexShrink: 0,
            color: 'var(--ink-muted)',
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.14s ease',
          }}
        />
      </button>
      {open && (
        <div className="dp-dropdown-menu" role="listbox">
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                className={`dp-dropdown-item ${selected ? 'selected' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {opt.label}
                </span>
                {selected && <Check size={14} style={{ flexShrink: 0, color: 'var(--safe-emerald)' }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`dp-switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="dp-switch-thumb" />
    </button>
  );
}

function SettingRow({
  title,
  desc,
  checked,
  onChange,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="dp-setting-row">
      <div style={{ minWidth: 0 }}>
        <div className="dp-setting-title">{title}</div>
        <div className="dp-setting-desc">{desc}</div>
      </div>
      <Switch checked={checked} label={title} onChange={onChange} />
    </div>
  );
}

const DEV_CACHE_PREFIX = 'boo_dev_cache:v1:';
const DEV_SNAPSHOT_KEY = `${DEV_CACHE_PREFIX}overview`;
const DEV_SNAPSHOT_MAX_AGE_MS = 5 * 60 * 1000;

interface DevSnapshot {
  ts: number;
  user: DevUser;
  overview: DeveloperOverview;
}

function scrubLegacyDevLocalStorage() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('boo_dev_') && k !== 'boo_dev_theme') {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

scrubLegacyDevLocalStorage();

function readDevSnapshot(): DevSnapshot | null {
  try {
    const raw = sessionStorage.getItem(DEV_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DevSnapshot;
    if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > DEV_SNAPSHOT_MAX_AGE_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeDevSnapshot(user: DevUser, overview: DeveloperOverview) {
  try {
    const sanitizedOverview: DeveloperOverview = {
      apps: overview.apps.map((app) => ({ ...app, webhook_secret: '' })),
      agents: overview.agents,
      logs: overview.logs.slice(0, 60),
    };
    const next: DevSnapshot = { ts: Date.now(), user, overview: sanitizedOverview };
    sessionStorage.setItem(DEV_SNAPSHOT_KEY, JSON.stringify(next));
    const entries = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (!key || !key.startsWith(DEV_CACHE_PREFIX)) continue;
      const val = sessionStorage.getItem(key) || '';
      entries.push({ key, timestamp_ms: next.ts, byte_size: val.length * 2, ttl_ms: DEV_SNAPSHOT_MAX_AGE_MS });
    }
    if (entries.length > 0) {
      void booEngine.planCacheEviction(entries, 524_288, 4).then((plan) => {
        for (const k of plan.evict_keys) {
          if (k.startsWith(DEV_CACHE_PREFIX)) sessionStorage.removeItem(k);
        }
      });
    }
  } catch {
    // ignore storage quota errors
  }
}

function clearDevSnapshots() {
  scrubLegacyDevLocalStorage();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(DEV_CACHE_PREFIX)) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export default function App() {
  const [user, setUser] = useState<DevUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<TabKey>('agents');
  const [overview, setOverview] = useState<DeveloperOverview>({ apps: [], agents: [], logs: [] });
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);

  // Auth form
  const [authMode, setAuthMode] = useState<'login' | 'forgot'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  // Forgot password form (6-digit email confirmation code only)
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [forgotDevCode, setForgotDevCode] = useState<string | null>(null);
  const [forgotNotice, setForgotNotice] = useState('');

  // In-account Change Password modal
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  // Modal sheets
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [appModalOpen, setAppModalOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<AiAgent | null>(null);

  // Create App form
  const [appName, setAppName] = useState('');
  const [appDesc, setAppDesc] = useState('');
  const [appWebsite, setAppWebsite] = useState('');
  const [appRedirects, setAppRedirects] = useState('https://dev.boosocial.app/oauth/callback\nhttps://example.com/callback');
  const [appScopes, setAppScopes] = useState('profile:read posts:read posts:write');
  const [revealedSecret, setRevealedSecret] = useState<{ label: string; secret: string } | null>(null);

  // Connect / Edit AI Agent form
  const [targetMode, setTargetMode] = useState<'self' | 'other'>('self');
  const [targetUsername, setTargetUsername] = useState('');
  const [targetPassword, setTargetPassword] = useState('');
  const [agentAppId, setAgentAppId] = useState('');
  const [agentMode, setAgentMode] = useState<'llm' | 'webhook'>('llm');
  const [provider, setProvider] = useState<AiProvider>('gemini');
  const [model, setModel] = useState('gemini-3.8-flash');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [systemPrompt, setSystemPrompt] = useState(RECOMMENDED_BOO_PROMPT);
  const [replyInPosts, setReplyInPosts] = useState(true);
  const [replyInComments, setReplyInComments] = useState(true);
  const [replyInCollabs, setReplyInCollabs] = useState(true);
  const [replyInQuotes, setReplyInQuotes] = useState(true);
  const [allowBooContext, setAllowBooContext] = useState(true);
  const [allowWebSearch, setAllowWebSearch] = useState(true);
  const [onlyVerifiedUsers, setOnlyVerifiedUsers] = useState(false);
  const [allowUserLocation, setAllowUserLocation] = useState(false);
  const [allowPostMedia, setAllowPostMedia] = useState(false);
  const [allowAccountProfiles, setAllowAccountProfiles] = useState(false);
  const [allowBioWebsites, setAllowBioWebsites] = useState(false);
  const [allowAccountMentions, setAllowAccountMentions] = useState(false);
  const [savingAgent, setSavingAgent] = useState(false);

  // Test Agent state
  const [testingAgentId, setTestingAgentId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ agentId: string; reply: string; latencyMs: number } | null>(null);
  const [copiedId, setCopiedId] = useState('');

  // API Playground state
  const [playgroundToken, setPlaygroundToken] = useState('');
  const [playgroundMethod, setPlaygroundMethod] = useState<'GET' | 'POST'>('GET');
  const [playgroundEndpoint, setPlaygroundEndpoint] = useState('/api/v1/me');
  const [playgroundBody, setPlaygroundBody] = useState('{\n  "content": "Hello from the Boo Developer API!"\n}');
  const [playgroundOutput, setPlaygroundOutput] = useState('');
  const [playgroundMeta, setPlaygroundMeta] = useState<{ status: number; ms: number } | null>(null);
  const [playgroundBusy, setPlaygroundBusy] = useState(false);

  const notify = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    window.setTimeout(() => setToast(null), 3800);
  }, []);

  const loadData = useCallback(async () => {
    const [me, data] = await Promise.all([
      devApiRequest<{ user: DevUser }>('/api/auth/me'),
      devApiRequest<DeveloperOverview>('/api/developer/overview'),
    ]);
    setUser(me.user);
    setOverview(data);
    writeDevSnapshot(me.user, data);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void booEngine.initialize();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = getDevToken() || (await restoreDevSession());
        if (!active) return;
        if (!token) {
          setBooting(false);
          return;
        }
        const cached = readDevSnapshot();
        if (cached) {
          setUser(cached.user);
          setOverview(cached.overview);
          setBooting(false);
        }
        await loadData();
      } catch {
        if (!active) return;
        clearDevSnapshots();
        void devLogout();
        setUser(null);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const res = await devApiRequest<{ token: string; user: DevUser }>('/api/auth/login', {
        method: 'POST',
        body: { email: identifier.trim(), password },
      });
      setDevToken(res.token);
      setUser(res.user);
      const data = await devApiRequest<DeveloperOverview>('/api/developer/overview');
      setOverview(data);
      writeDevSnapshot(res.user, data);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sign-in failed', true);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleForgotRequest = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = forgotEmail.trim().toLowerCase();
    if (!clean || clean.length < 2) {
      notify('Enter your account email or @username.', true);
      return;
    }
    setAuthBusy(true);
    try {
      const res = await devApiRequest<{ ok: boolean; emailSent?: boolean; devCode?: string; message?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: { email: clean } }
      );
      setForgotDevCode(res.devCode || null);
      setForgotNotice(res.message || 'Enter the 6-digit confirmation code sent to your email.');
      setForgotStep(2);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send confirmation code.', true);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(forgotCode.trim())) {
      notify('Enter the 6-digit confirmation code.', true);
      return;
    }
    if (forgotNewPassword.length < 8) {
      notify('New password must be at least 8 characters.', true);
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      notify('Passwords do not match.', true);
      return;
    }
    setAuthBusy(true);
    try {
      const res = await devApiRequest<{ ok: boolean; message?: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: {
          email: forgotEmail.trim().toLowerCase(),
          code: forgotCode.trim(),
          newPassword: forgotNewPassword,
        },
      });
      if (forgotEmail.includes('@')) setIdentifier(forgotEmail.trim().toLowerCase());
      setPassword('');
      setAuthMode('login');
      setForgotStep(1);
      setForgotCode('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setForgotDevCode(null);
      setForgotNotice('');
      notify(res.message || 'Password updated! Sign in with your new password.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Password reset failed.', true);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPw.length < 8) {
      notify('New password must be at least 8 characters.', true);
      return;
    }
    if (newPw !== confirmPw) {
      notify('New passwords do not match.', true);
      return;
    }
    setSavingPw(true);
    try {
      const res = await devApiRequest<{ ok: boolean; message?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword: currentPw, newPassword: newPw },
      });
      setPwModalOpen(false);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      notify(res.message || 'Password updated successfully.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update password.', true);
    } finally {
      setSavingPw(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const errParam = params.get('error');
    if (errParam) {
      notify(`OAuth canceled: ${errParam}`, true);
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }
    if (!code) return;
    const raw = sessionStorage.getItem('boo_dev_pkce');
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as { verifier: string; clientId: string; redirectUri: string; state: string };
      if (saved.state && state && saved.state !== state) return;
      sessionStorage.removeItem('boo_dev_pkce');
      window.history.replaceState({}, '', window.location.pathname);
      void (async () => {
        try {
          const res = await fetch(`${getApiBase()}/api/oauth/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              grant_type: 'authorization_code',
              client_id: saved.clientId,
              code,
              redirect_uri: saved.redirectUri,
              code_verifier: saved.verifier,
            }),
          });
          const data = (await res.json()) as { access_token?: string; error?: string };
          if (!res.ok || !data.access_token) {
            throw new Error(data.error || 'OAuth token exchange failed');
          }
          setPlaygroundToken(data.access_token);
          setTab('docs');
          notify('Continue with Boo succeeded! Live Bearer token loaded into Playground.');
        } catch (err) {
          notify(err instanceof Error ? err.message : 'OAuth exchange failed', true);
        }
      })();
    } catch {
      // ignore malformed pkce state
    }
  }, [notify]);

  const handleLaunchContinueWithBoo = async (app: DeveloperApp) => {
    const callbackUri = `${window.location.origin}/oauth/callback`;
    const allowed = app.redirect_uris.find((u) => u === callbackUri) || app.redirect_uris[0];
    if (!allowed) {
      notify('Add a redirect URI to this app first.', true);
      return;
    }
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const toB64Url = (buf: Uint8Array) =>
      btoa(String.fromCharCode(...buf)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const verifier = toB64Url(bytes);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const challenge = toB64Url(digest);
    const state = toB64Url(crypto.getRandomValues(new Uint8Array(12)));
    sessionStorage.setItem(
      'boo_dev_pkce',
      JSON.stringify({ verifier, clientId: app.client_id, redirectUri: allowed, state })
    );
    const authUrl = new URL('https://boosocial.app/oauth/authorize');
    authUrl.searchParams.set('client_id', app.client_id);
    authUrl.searchParams.set('redirect_uri', allowed);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', app.scopes || 'profile:read posts:read');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('state', state);
    window.location.href = authUrl.toString();
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    notify('Copied to clipboard');
    window.setTimeout(() => setCopiedId(''), 1800);
  };

  const openNewAgentModal = () => {
    setEditingAgent(null);
    setTargetMode('self');
    setTargetUsername('');
    setTargetPassword('');
    setAgentAppId('');
    setAgentMode('llm');
    setProvider('gemini');
    setModel('gemini-3.8-flash');
    setApiBaseUrl('');
    setApiKey('');
    setWebhookUrl('');
    setSystemPrompt(RECOMMENDED_BOO_PROMPT);
    setReplyInPosts(true);
    setReplyInComments(true);
    setReplyInCollabs(true);
    setReplyInQuotes(true);
    setAllowBooContext(true);
    setAllowWebSearch(true);
    setOnlyVerifiedUsers(false);
    setAllowUserLocation(false);
    setAllowPostMedia(false);
    setAllowAccountProfiles(false);
    setAllowBioWebsites(false);
    setAllowAccountMentions(false);
    setAgentModalOpen(true);
  };

  const openEditAgentModal = (ag: AiAgent) => {
    setEditingAgent(ag);
    setAgentMode(ag.mode);
    setProvider(ag.provider);
    setModel(ag.model);
    setApiBaseUrl(ag.api_base_url || '');
    setApiKey('');
    setWebhookUrl(ag.webhook_url || '');
    setSystemPrompt(ag.system_prompt || '');
    setReplyInPosts(ag.reply_in_posts);
    setReplyInComments(ag.reply_in_comments);
    setReplyInCollabs(ag.reply_in_collabs ?? true);
    setReplyInQuotes(ag.reply_in_quotes ?? true);
    setAllowBooContext(ag.allow_boo_context);
    setAllowWebSearch(ag.allow_web_search ?? true);
    setOnlyVerifiedUsers(Boolean(ag.only_verified_users));
    setAllowUserLocation(Boolean(ag.allow_user_location));
    setAllowPostMedia(Boolean(ag.allow_post_media));
    setAllowAccountProfiles(Boolean(ag.allow_account_profiles));
    setAllowBioWebsites(Boolean(ag.allow_bio_websites));
    setAllowAccountMentions(Boolean(ag.allow_account_mentions));
    setAgentModalOpen(true);
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAgent(true);
    try {
      if (editingAgent) {
        await devApiRequest(`/api/developer/ai-agents/${editingAgent.id}`, {
          method: 'PATCH',
          body: {
            mode: agentMode,
            provider,
            model,
            apiBaseUrl,
            ...(apiKey ? { apiKey } : {}),
            ...(agentMode === 'webhook' ? { webhookUrl } : {}),
            systemPrompt,
            replyInPosts,
            replyInComments,
            replyInCollabs,
            replyInQuotes,
            allowBooContext,
            allowWebSearch,
            onlyVerifiedUsers,
            allowUserLocation,
            allowPostMedia,
            allowAccountProfiles,
            allowBioWebsites,
            allowAccountMentions,
          },
        });
        notify('AI settings saved');
      } else {
        await devApiRequest('/api/developer/ai-agents', {
          method: 'POST',
          body: {
            appId: agentAppId || null,
            targetUsername: targetMode === 'other' ? targetUsername.trim() : '',
            targetPassword: targetMode === 'other' ? targetPassword : '',
            mode: agentMode,
            provider,
            model,
            apiBaseUrl,
            apiKey,
            webhookUrl,
            systemPrompt,
            replyInPosts,
            replyInComments,
            replyInCollabs,
            replyInQuotes,
            allowBooContext,
            allowWebSearch,
            onlyVerifiedUsers,
            allowUserLocation,
            allowPostMedia,
            allowAccountProfiles,
            allowBioWebsites,
            allowAccountMentions,
          },
        });
        notify('AI connected to account');
      }
      setAgentModalOpen(false);
      setApiKey('');
      setTargetPassword('');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', true);
    } finally {
      setSavingAgent(false);
    }
  };

  const handleToggleAgentField = async (agent: AiAgent, patch: Record<string, unknown>) => {
    const previous = overview;
    const optimisticPatch: Partial<AiAgent> = {};
    if ('isActive' in patch) optimisticPatch.is_active = Boolean(patch.isActive);
    if ('replyInPosts' in patch) optimisticPatch.reply_in_posts = Boolean(patch.replyInPosts);
    if ('replyInComments' in patch) optimisticPatch.reply_in_comments = Boolean(patch.replyInComments);
    if ('replyInCollabs' in patch) optimisticPatch.reply_in_collabs = Boolean(patch.replyInCollabs);
    if ('replyInQuotes' in patch) optimisticPatch.reply_in_quotes = Boolean(patch.replyInQuotes);
    if ('allowBooContext' in patch) optimisticPatch.allow_boo_context = Boolean(patch.allowBooContext);
    if ('allowWebSearch' in patch) optimisticPatch.allow_web_search = Boolean(patch.allowWebSearch);
    if ('onlyVerifiedUsers' in patch) optimisticPatch.only_verified_users = Boolean(patch.onlyVerifiedUsers);
    if ('allowUserLocation' in patch) optimisticPatch.allow_user_location = Boolean(patch.allowUserLocation);
    if ('allowPostMedia' in patch) optimisticPatch.allow_post_media = Boolean(patch.allowPostMedia);
    if ('allowAccountProfiles' in patch) optimisticPatch.allow_account_profiles = Boolean(patch.allowAccountProfiles);
    if ('allowBioWebsites' in patch) optimisticPatch.allow_bio_websites = Boolean(patch.allowBioWebsites);
    if ('allowAccountMentions' in patch) optimisticPatch.allow_account_mentions = Boolean(patch.allowAccountMentions);
    setOverview((prev) => ({
      ...prev,
      agents: prev.agents.map((a) => (a.id === agent.id ? { ...a, ...optimisticPatch } : a)),
    }));
    try {
      await devApiRequest(`/api/developer/ai-agents/${agent.id}`, {
        method: 'PATCH',
        body: patch,
      });
      notify('Setting updated');
      void loadData();
    } catch (err) {
      setOverview(previous);
      notify(err instanceof Error ? err.message : 'Update failed', true);
    }
  };

  const handleDeleteAgent = async (id: string) => {
    try {
      await devApiRequest(`/api/developer/ai-agents/${id}`, { method: 'DELETE' });
      await loadData();
      notify('AI disconnected');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Disconnect failed', true);
    }
  };

  const handleTestAgent = async (agent: AiAgent) => {
    setTestingAgentId(agent.id);
    setTestResult(null);
    try {
      const res = await devApiRequest<{ ok: boolean; reply: string; latencyMs: number }>(
        `/api/developer/ai-agents/${agent.id}/test`,
        {
          method: 'POST',
          body: { prompt: `Hey @${agent.bot_username}, what is 1+1?` },
        }
      );
      setTestResult({ agentId: agent.id, reply: res.reply, latencyMs: res.latencyMs });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Test failed', true);
    } finally {
      setTestingAgentId(null);
    }
  };

  const handleCreateApp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const redirectUris = appRedirects
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await devApiRequest<{ app: DeveloperApp; client_secret: string }>('/api/developer/apps', {
        method: 'POST',
        body: {
          name: appName,
          description: appDesc,
          websiteUrl: appWebsite,
          redirectUris,
          scopes: appScopes,
        },
      });
      setRevealedSecret({ label: `Client Secret (${res.app.client_id})`, secret: res.client_secret });
      setAppName('');
      setAppDesc('');
      setAppWebsite('');
      setAppModalOpen(false);
      await loadData();
      notify('App created');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create app', true);
    }
  };

  const handleRotateSecret = async (app: DeveloperApp) => {
    try {
      const res = await devApiRequest<{ client_secret: string }>(`/api/developer/apps/${app.id}/rotate-secret`, {
        method: 'POST',
      });
      setRevealedSecret({ label: `New Client Secret (${app.client_id})`, secret: res.client_secret });
      notify('Secret rotated');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rotation failed', true);
    }
  };

  const handleGeneratePersonalToken = async (app: DeveloperApp) => {
    try {
      const res = await devApiRequest<{ access_token: string }>(`/api/developer/apps/${app.id}/personal-token`, {
        method: 'POST',
      });
      setRevealedSecret({
        label: `Access Token for @${user?.username}`,
        secret: res.access_token,
      });
      setPlaygroundToken(res.access_token);
      notify('Access token generated');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not generate token', true);
    }
  };

  const handleDeleteApp = async (id: string) => {
    try {
      await devApiRequest(`/api/developer/apps/${id}`, { method: 'DELETE' });
      await loadData();
      notify('App deleted');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', true);
    }
  };

  const runPlayground = async () => {
    if (!playgroundToken.trim()) {
      notify('Paste a Bearer token first', true);
      return;
    }
    setPlaygroundBusy(true);
    const t0 = performance.now();
    try {
      const init: RequestInit = {
        method: playgroundMethod,
        headers: {
          Authorization: `Bearer ${playgroundToken.trim()}`,
          ...(playgroundMethod === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(playgroundMethod === 'POST' ? { body: playgroundBody } : {}),
      };
      const res = await fetch(`${getApiBase()}${playgroundEndpoint}`, init);
      const ms = Math.round(performance.now() - t0);
      const json = await res.json().catch(() => ({}));
      setPlaygroundMeta({ status: res.status, ms });
      setPlaygroundOutput(JSON.stringify(json, null, 2));
    } catch (err) {
      setPlaygroundMeta({ status: 0, ms: Math.round(performance.now() - t0) });
      setPlaygroundOutput(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setPlaygroundBusy(false);
    }
  };

  if (booting) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', color: 'var(--ink-secondary)' }}>
        <BooMark height={26} />
      </div>
    );
  }

  if (!user) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20, background: 'var(--bg-outer)' }}>
        <div
          className="dp-card"
          style={{
            width: '100%',
            maxWidth: 420,
            padding: 28,
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border-hairline)',
            boxShadow: '0 20px 50px rgba(15, 20, 25, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BooMark height={24} />
              <span className="dp-pill dp-pill-emerald" style={{ fontSize: 11.5 }}>Developers</span>
            </div>
            {authMode === 'forgot' && (
              <button
                type="button"
                className="dp-btn dp-btn-ghost"
                style={{ height: 30, padding: '0 8px', fontSize: 12.5 }}
                onClick={() => {
                  setAuthMode('login');
                  setForgotStep(1);
                }}
              >
                <ArrowLeft size={14} /> Back
              </button>
            )}
          </div>

          {authMode === 'login' ? (
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <h1 style={{ margin: '0 0 6px', fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em' }}>
                  Sign in to Boo Console
                </h1>
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                  Build AI agents, OAuth 2.0 apps, and Continue with Boo integrations.
                </p>
              </div>
              <div className="dp-field">
                <label className="dp-label">Email</label>
                <input
                  className="dp-input"
                  type="email"
                  placeholder="you@example.com"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                />
              </div>
              <div className="dp-field">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <label className="dp-label">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotEmail(identifier);
                      setAuthMode('forgot');
                      setForgotStep(1);
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--safe-emerald)',
                      fontSize: 12,
                      fontWeight: 600,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
                <div style={{ position: 'relative' }}>
                  <input
                    className="dp-input"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Your password"
                    style={{ paddingRight: 40 }}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--ink-muted)',
                      padding: 4,
                      cursor: 'pointer',
                      display: 'inline-flex',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <button type="submit" className="dp-btn dp-btn-emerald" disabled={authBusy} style={{ height: 44, fontSize: 15, marginTop: 2 }}>
                {authBusy ? 'Signing in…' : 'Sign in to Console'}
              </button>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 12, color: 'var(--ink-muted)' }}>
                <ShieldCheck size={14} style={{ color: 'var(--safe-emerald)' }} />
                <span>Protected by Boo OAuth &amp; scrypt sessions</span>
              </div>
            </form>
          ) : (
            <form
              onSubmit={forgotStep === 1 ? handleForgotRequest : handleForgotReset}
              style={{ display: 'flex', flexDirection: 'column', gap: 15 }}
            >
              <div>
                <h1 style={{ margin: '0 0 6px', fontSize: 21, fontWeight: 800, letterSpacing: '-0.02em' }}>
                  Reset your password
                </h1>
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                  {forgotStep === 1
                    ? 'Enter your Boo email or @username to receive a 6-digit confirmation code.'
                    : forgotNotice || 'Enter the 6-digit confirmation code sent to your email.'}
                </p>
              </div>

              {forgotStep === 1 ? (
                <>
                  <div className="dp-field">
                    <label className="dp-label">Email or @username</label>
                    <input
                      className="dp-input"
                      type="text"
                      placeholder="you@example.com or @username"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      required
                    />
                  </div>
                  <button type="submit" className="dp-btn dp-btn-emerald" disabled={authBusy} style={{ height: 44, fontSize: 15 }}>
                    {authBusy ? 'Sending confirmation code…' : 'Send Confirmation Code'}
                  </button>
                </>
              ) : (
                <>
                  {forgotDevCode && (
                    <div className="dp-code" style={{ fontSize: 12.5 }}>
                      Dev confirmation code: <strong>{forgotDevCode}</strong>
                    </div>
                  )}
                  <div className="dp-field">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <label className="dp-label">6-Digit Confirmation Code</label>
                      <button
                        type="button"
                        onClick={() => void handleForgotRequest()}
                        disabled={authBusy}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--safe-emerald)',
                          fontSize: 12,
                          fontWeight: 600,
                          padding: 0,
                          cursor: 'pointer',
                        }}
                      >
                        Resend code
                      </button>
                    </div>
                    <input
                      className="dp-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="123456"
                      style={{ letterSpacing: '0.2em', fontFamily: 'ui-monospace, monospace' }}
                      value={forgotCode}
                      onChange={(e) => setForgotCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                  </div>
                  <div className="dp-field">
                    <label className="dp-label">New Password</label>
                    <input
                      className="dp-input"
                      type="password"
                      placeholder="At least 8 characters"
                      value={forgotNewPassword}
                      onChange={(e) => setForgotNewPassword(e.target.value)}
                      required
                    />
                  </div>
                  <div className="dp-field">
                    <label className="dp-label">Confirm New Password</label>
                    <input
                      className="dp-input"
                      type="password"
                      placeholder="Re-enter new password"
                      value={forgotConfirmPassword}
                      onChange={(e) => setForgotConfirmPassword(e.target.value)}
                      required
                    />
                  </div>
                  <button type="submit" className="dp-btn dp-btn-emerald" disabled={authBusy} style={{ height: 44, fontSize: 15 }}>
                    {authBusy ? 'Updating password…' : 'Reset Password'}
                  </button>
                </>
              )}
            </form>
          )}
        </div>
        {toast && <div className={`dp-toast ${toast.err ? 'err' : ''}`}>{toast.msg}</div>}
      </div>
    );
  }

  const pageTitle = tab === 'agents' ? 'AI Agents' : tab === 'apps' ? 'OAuth Apps' : 'API & Docs';

  return (
    <div className="dp-shell">
      {/* Desktop Left Sidebar */}
      <aside className="dp-sidebar">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px' }}>
            <BooMark height={22} />
            <span className="dp-pill dp-pill-muted">Dev</span>
          </div>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button type="button" className={`dp-nav-item ${tab === 'agents' ? 'active' : ''}`} onClick={() => setTab('agents')}>
              <Bot size={18} /> AI Agents
            </button>
            <button type="button" className={`dp-nav-item ${tab === 'apps' ? 'active' : ''}`} onClick={() => setTab('apps')}>
              <KeyRound size={18} /> OAuth Apps
            </button>
            <button type="button" className={`dp-nav-item ${tab === 'docs' ? 'active' : ''}`} onClick={() => setTab('docs')}>
              <Code2 size={18} /> API &amp; Docs
            </button>
          </nav>
        </div>

        <div
          style={{
            background: 'var(--bg-subtle)',
            borderRadius: 14,
            padding: '10px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {user.display_alias}
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>@{user.username}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
            <button
              type="button"
              className="dp-icon-btn"
              title="Change Password"
              onClick={() => setPwModalOpen(true)}
            >
              <Lock size={15} />
            </button>
            <button
              type="button"
              className="dp-icon-btn"
              title="Sign out"
              onClick={() => {
                clearDevSnapshots();
                void devLogout();
                setUser(null);
              }}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <main className="dp-main">
        <header className="dp-header">
          <div className="dp-header-inner">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BooMark height={20} />
              <span style={{ fontWeight: 800, fontSize: 16, letterSpacing: '-0.01em' }}>{pageTitle}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button type="button" className="dp-icon-btn" onClick={() => setPwModalOpen(true)} title="Change Password">
                <Lock size={15} />
              </button>
              <button type="button" className="dp-icon-btn" onClick={() => void loadData()} title="Refresh">
                <RefreshCw size={16} />
              </button>
              {tab === 'agents' && (
                <button type="button" className="dp-btn dp-btn-primary" onClick={openNewAgentModal}>
                  <Plus size={15} /> Connect AI
                </button>
              )}
              {tab === 'apps' && (
                <button type="button" className="dp-btn dp-btn-primary" onClick={() => setAppModalOpen(true)}>
                  <Plus size={15} /> New App
                </button>
              )}
              <button
                type="button"
                className="dp-icon-btn"
                title="Sign out"
                onClick={() => {
                  clearDevSnapshots();
                  void devLogout();
                  setUser(null);
                }}
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>

        {/* ── TAB 1: AI AGENTS ── */}
        {tab === 'agents' && (
          <div className="dp-content">
            {overview.agents.length === 0 ? (
              <div className="dp-card" style={{ padding: '44px 20px', alignItems: 'center', textAlign: 'center' }}>
                <Bot size={32} style={{ color: 'var(--ink-muted)' }} />
                <div>
                  <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 4 }}>No AI agents connected</div>
                  <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', maxWidth: 360 }}>
                    Connect Gemini, Claude, DeepSeek, ChatGPT, Grok, Groq, or a custom endpoint to any Boo account you own.
                  </div>
                </div>
                <button type="button" className="dp-btn dp-btn-emerald" onClick={openNewAgentModal}>
                  <Plus size={15} /> Connect AI Account
                </button>
              </div>
            ) : (
              overview.agents.map((ag) => (
                <section key={ag.id} className="dp-card">
                  {/* Agent Identity Header */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                      {ag.bot_avatar ? (
                        <img
                          src={ag.bot_avatar}
                          alt={ag.bot_alias}
                          style={{ width: 44, height: 44, borderRadius: 12, objectFit: 'cover', flexShrink: 0 }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 12,
                            background: 'var(--bg-canvas)',
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 800,
                            fontSize: 16,
                            flexShrink: 0,
                          }}
                        >
                          {(ag.bot_alias || ag.bot_username || 'A').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 800, fontSize: 15.5 }}>{ag.bot_alias}</span>
                          <span className={`dp-pill ${ag.is_active ? 'dp-pill-active' : 'dp-pill-muted'}`}>
                            <span className="dp-dot" />
                            {ag.is_active ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 2 }}>
                          @{ag.bot_username} · {ag.mode === 'llm' ? `${PROVIDER_DEFAULTS[ag.provider]?.label || ag.provider} · ${ag.model}` : 'Webhook'}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="dp-btn dp-btn-tonal"
                        style={{ height: 32, padding: '0 12px', fontSize: 12.5 }}
                        onClick={() => void handleTestAgent(ag)}
                        disabled={testingAgentId === ag.id}
                      >
                        <Play size={12} /> {testingAgentId === ag.id ? 'Testing…' : 'Test'}
                      </button>
                      <button type="button" className="dp-icon-btn" title="Edit settings" onClick={() => openEditAgentModal(ag)}>
                        <Edit3 size={15} />
                      </button>
                      <button
                        type="button"
                        className="dp-icon-btn"
                        title="Disconnect AI"
                        style={{ color: 'var(--danger-red)' }}
                        onClick={() => void handleDeleteAgent(ag.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {/* Grouped Trigger Settings */}
                  <div>
                    <div className="dp-group-label">Response Triggers</div>
                    <div className="dp-group">
                      <SettingRow
                        title="Master Status"
                        desc="Pause or resume all automated AI activity"
                        checked={ag.is_active}
                        onChange={(v) => void handleToggleAgentField(ag, { isActive: v })}
                      />
                      <SettingRow
                        title="Posts & @Mentions"
                        desc="Reply when @mentioned in feed posts"
                        checked={ag.reply_in_posts}
                        onChange={(v) => void handleToggleAgentField(ag, { replyInPosts: v })}
                      />
                      <SettingRow
                        title="Comments & Replies"
                        desc="Reply inside comment threads and discussions"
                        checked={ag.reply_in_comments}
                        onChange={(v) => void handleToggleAgentField(ag, { replyInComments: v })}
                      />
                      <SettingRow
                        title="Collab Posts"
                        desc="Respond on collaboration posts it is part of"
                        checked={ag.reply_in_collabs ?? true}
                        onChange={(v) => void handleToggleAgentField(ag, { replyInCollabs: v })}
                      />
                      <SettingRow
                        title="Quote Posts & Comments"
                        desc="Reply when users quote this AI's post or reply"
                        checked={ag.reply_in_quotes ?? true}
                        onChange={(v) => void handleToggleAgentField(ag, { replyInQuotes: v })}
                      />
                      <SettingRow
                        title="Verified Accounts Only"
                        desc="Only respond to verified (Premium) accounts"
                        checked={Boolean(ag.only_verified_users)}
                        onChange={(v) => void handleToggleAgentField(ag, { onlyVerifiedUsers: v })}
                      />
                    </div>
                  </div>

                  {/* Grouped Context & Tool Settings */}
                  <div>
                    <div className="dp-group-label">Context &amp; Tools</div>
                    <div className="dp-group">
                      <SettingRow
                        title="Public Boo Data"
                        desc="Search recent public posts and trending tags across Boo"
                        checked={ag.allow_boo_context}
                        onChange={(v) => void handleToggleAgentField(ag, { allowBooContext: v })}
                      />
                      <SettingRow
                        title="Post Pictures & Videos"
                        desc="Inspect photos and video frames inside posts, quotes, and comments"
                        checked={Boolean(ag.allow_post_media)}
                        onChange={(v) => void handleToggleAgentField(ag, { allowPostMedia: v })}
                      />
                      <SettingRow
                        title="Account Bios & Own Posts"
                        desc="Read account bios, badges, stats, and each account's public posts"
                        checked={Boolean(ag.allow_account_profiles)}
                        onChange={(v) => void handleToggleAgentField(ag, { allowAccountProfiles: v })}
                      />
                      <SettingRow
                        title="Bio Website Links"
                        desc="Fetch public summaries of websites and links in account bios"
                        checked={Boolean(ag.allow_bio_websites)}
                        onChange={(v) => void handleToggleAgentField(ag, { allowBioWebsites: v })}
                      />
                      <SettingRow
                        title="Account Mentions & About"
                        desc="Search everywhere an account is @mentioned, tagged, or posted about"
                        checked={Boolean(ag.allow_account_mentions)}
                        onChange={(v) => void handleToggleAgentField(ag, { allowAccountMentions: v })}
                      />
                      <SettingRow
                        title="Live Web & News"
                        desc="Search real-time internet and news context"
                        checked={ag.allow_web_search ?? true}
                        onChange={(v) => void handleToggleAgentField(ag, { allowWebSearch: v })}
                      />
                      <SettingRow
                        title="Approximate User Location"
                        desc="Use requester's real approximate city/region (never exact address) for local answers"
                        checked={Boolean(ag.allow_user_location)}
                        onChange={(v) => void handleToggleAgentField(ag, { allowUserLocation: v })}
                      />
                    </div>
                  </div>

                  {testResult && testResult.agentId === ag.id && (
                    <div className="dp-code">
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--safe-emerald)', marginBottom: 4 }}>
                        Live Reply · {testResult.latencyMs}ms
                      </div>
                      {testResult.reply}
                    </div>
                  )}
                </section>
              ))
            )}

            {overview.logs.length > 0 && (
              <section className="dp-card">
                <div className="dp-group-label" style={{ marginBottom: 0 }}>Recent Activity</div>
                <div className="dp-group">
                  {overview.logs.slice(0, 15).map((l) => {
                    const isOk = l.status === 'success';
                    const isSkipped = l.status === 'skipped';
                    return (
                      <div key={l.id} className="dp-setting-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5 }}>
                            <span
                              style={{
                                fontWeight: 700,
                                color: isOk ? 'var(--safe-emerald)' : isSkipped ? 'var(--ink-secondary)' : 'var(--danger-red)',
                              }}
                            >
                              {isOk ? 'Replied' : isSkipped ? 'Skipped' : 'Failed'}
                            </span>
                            <span style={{ color: 'var(--ink-muted)' }}>·</span>
                            <span style={{ color: 'var(--ink-secondary)' }}>@{l.requester_username || 'user'}</span>
                          </div>
                          {l.error_message && (
                            <div style={{ fontSize: 12, color: isSkipped ? 'var(--ink-muted)' : 'var(--danger-red)', marginTop: 2 }}>
                              {l.error_message}
                            </div>
                          )}
                        </div>
                        <span style={{ fontSize: 12, color: 'var(--ink-muted)', flexShrink: 0 }}>
                          {l.latency_ms}ms · {new Date(l.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ── TAB 2: OAUTH APPS ── */}
        {tab === 'apps' && (
          <div className="dp-content">
            {revealedSecret && (
              <div className="dp-card" style={{ background: 'var(--safe-emerald-bg)' }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--safe-emerald)' }}>
                  {revealedSecret.label} — copy now (shown once)
                </div>
                <div className="dp-code" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span>{revealedSecret.secret}</span>
                  <button type="button" className="dp-icon-btn" onClick={() => handleCopy('sec', revealedSecret.secret)}>
                    {copiedId === 'sec' ? <Check size={15} /> : <Copy size={15} />}
                  </button>
                </div>
              </div>
            )}

            {overview.apps.length === 0 ? (
              <div className="dp-card" style={{ padding: '44px 20px', alignItems: 'center', textAlign: 'center' }}>
                <KeyRound size={32} style={{ color: 'var(--ink-muted)' }} />
                <div>
                  <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 4 }}>No OAuth apps yet</div>
                  <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', maxWidth: 340 }}>
                    Create an app to enable Sign in with Boo and generate API access tokens.
                  </div>
                </div>
                <button type="button" className="dp-btn dp-btn-emerald" onClick={() => setAppModalOpen(true)}>
                  <Plus size={15} /> New App
                </button>
              </div>
            ) : (
              overview.apps.map((app) => (
                <section key={app.id} className="dp-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 15.5 }}>{app.name}</div>
                      <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 2 }}>
                        {app.description || app.website_url || 'Boo OAuth 2.0 Application'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="dp-icon-btn"
                      title="Delete app"
                      style={{ color: 'var(--danger-red)' }}
                      onClick={() => void handleDeleteApp(app.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <div className="dp-code">
                    <div><strong>client_id:</strong> {app.client_id}</div>
                    <div><strong>redirect_uris:</strong> {app.redirect_uris.join(', ')}</div>
                    <div><strong>scopes:</strong> {app.scopes}</div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="dp-btn dp-btn-emerald" style={{ height: 32, fontSize: 12.5 }} onClick={() => void handleLaunchContinueWithBoo(app)}>
                      <ExternalLink size={13} /> Test Continue with Boo
                    </button>
                    <button type="button" className="dp-btn dp-btn-tonal" style={{ height: 32, fontSize: 12.5 }} onClick={() => void handleGeneratePersonalToken(app)}>
                      Generate Access Token
                    </button>
                    <button type="button" className="dp-btn dp-btn-tonal" style={{ height: 32, fontSize: 12.5 }} onClick={() => void handleRotateSecret(app)}>
                      Rotate Secret
                    </button>
                    <button
                      type="button"
                      className="dp-btn dp-btn-ghost"
                      style={{ height: 32, fontSize: 12.5 }}
                      onClick={() => handleCopy(app.id, app.client_id)}
                    >
                      <Copy size={13} /> Copy Client ID
                    </button>
                  </div>
                </section>
              ))
            )}
          </div>
        )}

        {/* ── TAB 3: API & DOCS ── */}
        {tab === 'docs' && (
          <div className="dp-content">
            <section className="dp-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Terminal size={16} style={{ color: 'var(--safe-emerald)' }} />
                  <span style={{ fontWeight: 800, fontSize: 15.5 }}>API Playground</span>
                  {playgroundMeta && (
                    <span className={`dp-pill ${playgroundMeta.status >= 200 && playgroundMeta.status < 300 ? 'dp-pill-emerald' : 'dp-pill-muted'}`}>
                      HTTP {playgroundMeta.status} · {playgroundMeta.ms}ms
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {overview.apps.length > 0 && (
                    <button
                      type="button"
                      className="dp-btn dp-btn-tonal"
                      style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                      onClick={() => void handleGeneratePersonalToken(overview.apps[0])}
                    >
                      Generate Token
                    </button>
                  )}
                  <button
                    type="button"
                    className="dp-btn dp-btn-ghost"
                    style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                    onClick={() =>
                      handleCopy(
                        'curl',
                        `curl -X ${playgroundMethod} "${getApiBase()}${playgroundEndpoint}" -H "Authorization: Bearer ${playgroundToken.trim() || 'YOUR_TOKEN'}"${playgroundMethod === 'POST' ? ` -H "Content-Type: application/json" -d '${playgroundBody.replace(/\n/g, ' ')}'` : ''}`
                      )
                    }
                  >
                    <Copy size={12} /> Copy cURL
                  </button>
                </div>
              </div>

              <input
                className="dp-input"
                style={{ background: 'var(--bg-canvas)' }}
                placeholder="Bearer Access Token (boo_at_...)"
                value={playgroundToken}
                onChange={(e) => setPlaygroundToken(e.target.value)}
              />
              {playgroundToken.trim().startsWith('boo_sec_') && (
                <div style={{ fontSize: 12.5, color: 'var(--danger-red)', fontWeight: 600 }}>
                  That is a Client Secret (<code>boo_sec_...</code>). Click <strong>Generate Token</strong> above to get a Bearer Access Token (<code>boo_at_...</code>).
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ width: 96 }}>
                  <BooSelect
                    ariaLabel="HTTP Method"
                    surface="canvas"
                    value={playgroundMethod}
                    onChange={(v) => {
                      const next = v as 'GET' | 'POST';
                      setPlaygroundMethod(next);
                      setPlaygroundEndpoint(next === 'POST' ? '/api/v1/posts' : '/api/v1/me');
                    }}
                    options={[
                      { value: 'GET', label: 'GET' },
                      { value: 'POST', label: 'POST' },
                    ]}
                  />
                </div>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <BooSelect
                    ariaLabel="API Playground endpoint"
                    surface="canvas"
                    value={playgroundEndpoint}
                    onChange={setPlaygroundEndpoint}
                    options={
                      playgroundMethod === 'POST'
                        ? [
                            { value: '/api/v1/posts', label: '/api/v1/posts' },
                            { value: '/api/v1/comments', label: '/api/v1/comments' },
                          ]
                        : [
                            { value: '/api/v1/me', label: '/api/v1/me' },
                            { value: '/api/v1/posts/search?q=boo', label: '/api/v1/posts/search?q=boo' },
                            { value: `/api/v1/users/by/username/${user.username}`, label: `/api/v1/users/by/username/${user.username}` },
                          ]
                    }
                  />
                </div>
                <button type="button" className="dp-btn dp-btn-emerald" onClick={() => void runPlayground()} disabled={playgroundBusy}>
                  <Play size={13} /> {playgroundBusy ? 'Running…' : 'Send'}
                </button>
              </div>

              {playgroundMethod === 'POST' && (
                <div className="dp-field">
                  <label className="dp-label">JSON Request Body</label>
                  <textarea
                    className="dp-textarea"
                    rows={4}
                    style={{ background: 'var(--bg-canvas)', fontFamily: 'ui-monospace, monospace', fontSize: 12.5 }}
                    value={playgroundBody}
                    onChange={(e) => setPlaygroundBody(e.target.value)}
                  />
                </div>
              )}

              {playgroundOutput && (
                <div style={{ position: 'relative' }}>
                  <button
                    type="button"
                    className="dp-icon-btn"
                    title="Copy JSON"
                    style={{ position: 'absolute', top: 8, right: 8 }}
                    onClick={() => handleCopy('pg-out', playgroundOutput)}
                  >
                    {copiedId === 'pg-out' ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                  <pre className="dp-code" style={{ margin: 0, maxHeight: 320, overflow: 'auto', paddingRight: 40 }}>{playgroundOutput}</pre>
                </div>
              )}
            </section>

            <section className="dp-card">
              <div style={{ fontWeight: 800, fontSize: 15.5 }}>Sign in with Boo (OAuth 2.0 + PKCE)</div>
              <div className="dp-code">
{`GET https://boosocial.app/oauth/authorize
  ?client_id=YOUR_CLIENT_ID
  &redirect_uri=https://yourapp.com/callback
  &response_type=code
  &scope=profile:read posts:read posts:write
  &code_challenge=YOUR_S256_CHALLENGE
  &code_challenge_method=S256
  &state=random_state`}
              </div>
              <div className="dp-code">
{`POST ${getApiBase()}/api/oauth/token
{
  "grant_type": "authorization_code",
  "client_id": "YOUR_CLIENT_ID",
  "code": "CODE_FROM_CALLBACK",
  "redirect_uri": "https://yourapp.com/callback",
  "code_verifier": "YOUR_PKCE_VERIFIER"
}`}
              </div>
              <div className="dp-code">
{`GET    ${getApiBase()}/api/v1/me
GET    ${getApiBase()}/api/v1/users/by/username/:username
GET    ${getApiBase()}/api/v1/posts/search?q=keyword
GET    ${getApiBase()}/api/v1/posts/:id
POST   ${getApiBase()}/api/v1/posts
DELETE ${getApiBase()}/api/v1/posts/:id
POST   ${getApiBase()}/api/v1/comments`}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="dp-bottom-nav" aria-label="Primary">
        <button type="button" className={`dp-bottom-tab ${tab === 'agents' ? 'active' : ''}`} onClick={() => setTab('agents')}>
          <Bot size={20} />
          <span>AI Agents</span>
        </button>
        <button type="button" className={`dp-bottom-tab ${tab === 'apps' ? 'active' : ''}`} onClick={() => setTab('apps')}>
          <KeyRound size={20} />
          <span>OAuth Apps</span>
        </button>
        <button type="button" className={`dp-bottom-tab ${tab === 'docs' ? 'active' : ''}`} onClick={() => setTab('docs')}>
          <Code2 size={20} />
          <span>API &amp; Docs</span>
        </button>
      </nav>

      {/* Connect / Edit AI Modal Sheet */}
      {agentModalOpen && (
        <div className="dp-modal-backdrop" onClick={() => setAgentModalOpen(false)}>
          <form className="dp-modal-sheet" onClick={(e) => e.stopPropagation()} onSubmit={handleSaveAgent}>
            <div className="dp-sheet-handle" />
            <div className="dp-modal-head">
              <span style={{ fontWeight: 800, fontSize: 17 }}>
                {editingAgent ? `Edit @${editingAgent.bot_username}` : 'Connect AI to Account'}
              </span>
              <button type="button" className="dp-icon-btn" onClick={() => setAgentModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="dp-modal-body">
              {!editingAgent && (
                <>
                  <div className="dp-segmented">
                    <button
                      type="button"
                      className={`dp-seg-btn ${targetMode === 'self' ? 'active' : ''}`}
                      onClick={() => setTargetMode('self')}
                    >
                      @{user.username}
                    </button>
                    <button
                      type="button"
                      className={`dp-seg-btn ${targetMode === 'other' ? 'active' : ''}`}
                      onClick={() => setTargetMode('other')}
                    >
                      Another Account
                    </button>
                  </div>
                  {targetMode === 'other' && (
                    <>
                      <div className="dp-field">
                        <label className="dp-label">Target @username</label>
                        <input className="dp-input" placeholder="e.g. username" value={targetUsername} onChange={(e) => setTargetUsername(e.target.value)} required />
                      </div>
                      <div className="dp-field">
                        <label className="dp-label">Target Account Password</label>
                        <input className="dp-input" type="password" placeholder="Verify ownership" value={targetPassword} onChange={(e) => setTargetPassword(e.target.value)} required />
                      </div>
                    </>
                  )}
                </>
              )}

              <div className="dp-field">
                <label className="dp-label">Connection Mode</label>
                <div className="dp-segmented">
                  <button
                    type="button"
                    className={`dp-seg-btn ${agentMode === 'llm' ? 'active' : ''}`}
                    onClick={() => setAgentMode('llm')}
                  >
                    AI Provider
                  </button>
                  <button
                    type="button"
                    className={`dp-seg-btn ${agentMode === 'webhook' ? 'active' : ''}`}
                    onClick={() => setAgentMode('webhook')}
                  >
                    Webhook URL
                  </button>
                </div>
              </div>

              {agentMode === 'llm' ? (
                <>
                  <div className="dp-field">
                    <label className="dp-label">Provider</label>
                    <BooSelect
                      ariaLabel="AI Provider"
                      value={provider}
                      onChange={(val) => {
                        const p = val as AiProvider;
                        setProvider(p);
                        setModel(PROVIDER_DEFAULTS[p].defaultModel);
                      }}
                      options={(Object.keys(PROVIDER_DEFAULTS) as AiProvider[]).map((k) => ({
                        value: k,
                        label: PROVIDER_DEFAULTS[k].label,
                      }))}
                    />
                  </div>
                  <div className="dp-field">
                    <label className="dp-label">Model</label>
                    <input className="dp-input" value={model} onChange={(e) => setModel(e.target.value)} />
                  </div>
                  {(provider === 'custom' || apiBaseUrl) && (
                    <div className="dp-field">
                      <label className="dp-label">Endpoint URL</label>
                      <input
                        className="dp-input"
                        placeholder="https://your-ai.com/v1/chat/completions"
                        value={apiBaseUrl}
                        onChange={(e) => setApiBaseUrl(e.target.value)}
                        required={provider === 'custom'}
                      />
                    </div>
                  )}
                  <div className="dp-field">
                    <label className="dp-label">
                      API Key {editingAgent ? '(leave blank to keep current key)' : provider === 'custom' ? '(optional)' : ''}
                    </label>
                    <input
                      className="dp-input"
                      type="password"
                      placeholder="Paste API key"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      required={!editingAgent && provider !== 'custom'}
                    />
                  </div>
                  <div className="dp-field">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <label className="dp-label">System Prompt</label>
                      <button
                        type="button"
                        className="dp-btn dp-btn-ghost"
                        style={{ height: 24, padding: '0 8px', fontSize: 11.5, color: 'var(--safe-emerald)' }}
                        onClick={() => setSystemPrompt(RECOMMENDED_BOO_PROMPT)}
                      >
                        <Sparkles size={12} /> Use Recommended
                      </button>
                    </div>
                    <textarea className="dp-textarea" rows={3} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} />
                  </div>
                </>
              ) : (
                <div className="dp-field">
                  <label className="dp-label">Webhook URL</label>
                  <input className="dp-input" placeholder="https://your-server.com/webhook" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} required />
                </div>
              )}

              <div>
                <div className="dp-group-label">Response Triggers &amp; Context</div>
                <div className="dp-group" style={{ background: 'var(--bg-subtle)' }}>
                  <SettingRow
                    title="Posts & @Mentions"
                    desc="Reply when @mentioned in feed posts"
                    checked={replyInPosts}
                    onChange={setReplyInPosts}
                  />
                  <SettingRow
                    title="Comments & Replies"
                    desc="Reply inside comment threads"
                    checked={replyInComments}
                    onChange={setReplyInComments}
                  />
                  <SettingRow
                    title="Collab Posts"
                    desc="Respond on collaboration posts"
                    checked={replyInCollabs}
                    onChange={setReplyInCollabs}
                  />
                  <SettingRow
                    title="Quote Posts & Comments"
                    desc="Reply when users quote this AI"
                    checked={replyInQuotes}
                    onChange={setReplyInQuotes}
                  />
                  <SettingRow
                    title="Verified Accounts Only"
                    desc="Only respond to verified (Premium) accounts"
                    checked={onlyVerifiedUsers}
                    onChange={setOnlyVerifiedUsers}
                  />
                  <SettingRow
                    title="Public Boo Data"
                    desc="Search recent public posts & trending tags"
                    checked={allowBooContext}
                    onChange={setAllowBooContext}
                  />
                  <SettingRow
                    title="Post Pictures & Videos"
                    desc="Inspect photos & video frames inside posts, quotes, and comments"
                    checked={allowPostMedia}
                    onChange={setAllowPostMedia}
                  />
                  <SettingRow
                    title="Account Bios & Own Posts"
                    desc="Read account bios, badges, stats & each account's public posts"
                    checked={allowAccountProfiles}
                    onChange={setAllowAccountProfiles}
                  />
                  <SettingRow
                    title="Bio Website Links"
                    desc="Fetch public summaries of websites & links in account bios"
                    checked={allowBioWebsites}
                    onChange={setAllowBioWebsites}
                  />
                  <SettingRow
                    title="Account Mentions & About"
                    desc="Search everywhere an account is @mentioned, tagged, or posted about"
                    checked={allowAccountMentions}
                    onChange={setAllowAccountMentions}
                  />
                  <SettingRow
                    title="Live Web & News"
                    desc="Search real-time internet & news"
                    checked={allowWebSearch}
                    onChange={setAllowWebSearch}
                  />
                  <SettingRow
                    title="Approximate User Location"
                    desc="Use requester's real approximate city/region (never exact address) for local answers"
                    checked={allowUserLocation}
                    onChange={setAllowUserLocation}
                  />
                </div>
              </div>

              <button type="submit" className="dp-btn dp-btn-emerald" disabled={savingAgent} style={{ height: 44, width: '100%' }}>
                {savingAgent ? 'Saving…' : editingAgent ? 'Save Changes' : 'Connect AI'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create App Modal Sheet */}
      {appModalOpen && (
        <div className="dp-modal-backdrop" onClick={() => setAppModalOpen(false)}>
          <form className="dp-modal-sheet" onClick={(e) => e.stopPropagation()} onSubmit={handleCreateApp}>
            <div className="dp-sheet-handle" />
            <div className="dp-modal-head">
              <span style={{ fontWeight: 800, fontSize: 17 }}>New OAuth App</span>
              <button type="button" className="dp-icon-btn" onClick={() => setAppModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="dp-modal-body">
              <div className="dp-field">
                <label className="dp-label">App Name</label>
                <input className="dp-input" placeholder="My Boo App" value={appName} onChange={(e) => setAppName(e.target.value)} required />
              </div>
              <div className="dp-field">
                <label className="dp-label">Description</label>
                <input className="dp-input" placeholder="What does your app do?" value={appDesc} onChange={(e) => setAppDesc(e.target.value)} />
              </div>
              <div className="dp-field">
                <label className="dp-label">Website URL</label>
                <input className="dp-input" placeholder="https://example.com" value={appWebsite} onChange={(e) => setAppWebsite(e.target.value)} />
              </div>
              <div className="dp-field">
                <label className="dp-label">Redirect URIs</label>
                <textarea className="dp-textarea" rows={2} value={appRedirects} onChange={(e) => setAppRedirects(e.target.value)} required />
              </div>
              <div className="dp-field">
                <label className="dp-label">Scopes</label>
                <input className="dp-input" value={appScopes} onChange={(e) => setAppScopes(e.target.value)} />
              </div>
              <button type="submit" className="dp-btn dp-btn-emerald" style={{ height: 44, width: '100%' }}>
                Create App
              </button>
            </div>
          </form>
        </div>
      )}

      {pwModalOpen && (
        <div className="dp-modal-backdrop" onClick={() => setPwModalOpen(false)}>
          <form className="dp-modal-sheet" onClick={(e) => e.stopPropagation()} onSubmit={handleChangePassword}>
            <div className="dp-sheet-handle" />
            <div className="dp-modal-head">
              <span style={{ fontWeight: 800, fontSize: 17 }}>Change Password</span>
              <button type="button" className="dp-icon-btn" onClick={() => setPwModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="dp-modal-body">
              <div className="dp-field">
                <label className="dp-label">Current Password</label>
                <input className="dp-input" type="password" placeholder="Enter current password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} required />
              </div>
              <div className="dp-field">
                <label className="dp-label">New Password</label>
                <input className="dp-input" type="password" placeholder="At least 8 characters" value={newPw} onChange={(e) => setNewPw(e.target.value)} required />
              </div>
              <div className="dp-field">
                <label className="dp-label">Confirm New Password</label>
                <input className="dp-input" type="password" placeholder="Re-enter new password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} required />
              </div>
              <button type="submit" className="dp-btn dp-btn-emerald" disabled={savingPw} style={{ height: 44, width: '100%' }}>
                {savingPw ? 'Updating…' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && <div className={`dp-toast ${toast.err ? 'err' : ''}`}>{toast.msg}</div>}
    </div>
  );
}
