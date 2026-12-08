import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Code2,
  Copy,
  Edit3,
  KeyRound,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  devApiRequest,
  getApiBase,
  getDevToken,
  setDevToken,
  type AiAgent,
  type DeveloperApp,
  type DeveloperOverview,
  type DevUser,
} from './api';

type TabKey = 'agents' | 'apps' | 'docs';
type AiProvider = 'openai' | 'gemini' | 'anthropic' | 'deepseek' | 'xai' | 'custom';

const PROVIDER_DEFAULTS: Record<AiProvider, { label: string; defaultModel: string }> = {
  openai: { label: 'ChatGPT (OpenAI)', defaultModel: 'gpt-4o-mini' },
  gemini: { label: 'Google Gemini', defaultModel: 'gemini-3.8-flash' },
  anthropic: { label: 'Claude (Anthropic)', defaultModel: 'claude-3-5-sonnet-latest' },
  deepseek: { label: 'DeepSeek', defaultModel: 'deepseek-chat' },
  xai: { label: 'Grok (xAI)', defaultModel: 'grok-2-latest' },
  custom: { label: 'Custom AI (Endpoint + API Key)', defaultModel: 'custom-model' },
};

export default function App() {
  const [user, setUser] = useState<DevUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<TabKey>('agents');
  const [overview, setOverview] = useState<DeveloperOverview>({ apps: [], agents: [], logs: [] });
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);

  // Auth form
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Create App form
  const [showNewApp, setShowNewApp] = useState(false);
  const [appName, setAppName] = useState('');
  const [appDesc, setAppDesc] = useState('');
  const [appWebsite, setAppWebsite] = useState('');
  const [appRedirects, setAppRedirects] = useState('https://example.com/callback');
  const [appScopes, setAppScopes] = useState('profile:read posts:read posts:write');
  const [revealedSecret, setRevealedSecret] = useState<{ label: string; secret: string } | null>(null);

  // Connect AI Agent form
  const [showNewAgent, setShowNewAgent] = useState(false);
  const [targetMode, setTargetMode] = useState<'self' | 'other'>('self');
  const [targetUsername, setTargetUsername] = useState('');
  const [targetPassword, setTargetPassword] = useState('');
  const [agentAppId, setAgentAppId] = useState('');
  const [agentMode, setAgentMode] = useState<'llm' | 'webhook'>('llm');
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [model, setModel] = useState('gpt-4o-mini');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [systemPrompt, setSystemPrompt] = useState(
    'You are a helpful AI assistant on Boo. Answer clearly and concisely based on the post or conversation thread.'
  );
  const [replyInPosts, setReplyInPosts] = useState(true);
  const [replyInComments, setReplyInComments] = useState(true);
  const [allowBooContext, setAllowBooContext] = useState(true);
  const [savingAgent, setSavingAgent] = useState(false);

  // Edit existing AI Agent
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [editProvider, setEditProvider] = useState<AiProvider>('openai');
  const [editModel, setEditModel] = useState('');
  const [editApiBaseUrl, setEditApiBaseUrl] = useState('');
  const [editApiKey, setEditApiKey] = useState('');
  const [editWebhookUrl, setEditWebhookUrl] = useState('');
  const [editSystemPrompt, setEditSystemPrompt] = useState('');

  // Test Agent state
  const [testingAgentId, setTestingAgentId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ agentId: string; reply: string; latencyMs: number } | null>(null);
  const [copiedId, setCopiedId] = useState('');

  // API Playground state
  const [playgroundToken, setPlaygroundToken] = useState('');
  const [playgroundEndpoint, setPlaygroundEndpoint] = useState('/api/v1/me');
  const [playgroundOutput, setPlaygroundOutput] = useState('');
  const [playgroundBusy, setPlaygroundBusy] = useState(false);

  const notify = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const loadData = useCallback(async () => {
    const me = await devApiRequest<{ user: DevUser }>('/api/auth/me');
    setUser(me.user);
    const data = await devApiRequest<DeveloperOverview>('/api/developer/overview');
    setOverview(data);
  }, []);

  useEffect(() => {
    if (!getDevToken()) {
      setBooting(false);
      return;
    }
    loadData()
      .catch(() => {
        setDevToken('');
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [loadData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const res = await devApiRequest<{ token: string; refreshToken?: string; user: DevUser }>('/api/auth/login', {
        method: 'POST',
        body: { email: identifier.trim(), password },
      });
      setDevToken(res.token, res.refreshToken || '');
      setUser(res.user);
      const data = await devApiRequest<DeveloperOverview>('/api/developer/overview');
      setOverview(data);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sign-in failed', true);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(''), 1800);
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
      setRevealedSecret({ label: `Client Secret for ${res.app.client_id} (shown once)`, secret: res.client_secret });
      setAppName('');
      setAppDesc('');
      setAppWebsite('');
      setShowNewApp(false);
      await loadData();
      notify('Developer app created.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create app', true);
    }
  };

  const handleRotateSecret = async (app: DeveloperApp) => {
    try {
      const res = await devApiRequest<{ client_secret: string }>(`/api/developer/apps/${app.id}/rotate-secret`, {
        method: 'POST',
      });
      setRevealedSecret({ label: `New Client Secret for ${app.client_id} (shown once)`, secret: res.client_secret });
      notify('Client secret rotated. Copy it now.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not rotate secret', true);
    }
  };

  const handleGeneratePersonalToken = async (app: DeveloperApp) => {
    try {
      const res = await devApiRequest<{ access_token: string }>(`/api/developer/apps/${app.id}/personal-token`, {
        method: 'POST',
      });
      setRevealedSecret({
        label: `Personal Access Token for @${user?.username} (30-day Bearer token — copy now)`,
        secret: res.access_token,
      });
      setPlaygroundToken(res.access_token);
      notify('Personal Access Token generated!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not generate token', true);
    }
  };

  const handleDeleteApp = async (id: string) => {
    try {
      await devApiRequest(`/api/developer/apps/${id}`, { method: 'DELETE' });
      await loadData();
      notify('App deleted.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', true);
    }
  };

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAgent(true);
    try {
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
          allowBooContext,
        },
      });
      setShowNewAgent(false);
      setApiKey('');
      setApiBaseUrl('');
      setTargetPassword('');
      await loadData();
      notify('AI connected to Boo account!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to connect AI', true);
    } finally {
      setSavingAgent(false);
    }
  };

  const startEditAgent = (ag: AiAgent) => {
    setEditingAgentId(ag.id);
    setEditProvider(ag.provider);
    setEditModel(ag.model);
    setEditApiBaseUrl(ag.api_base_url || '');
    setEditApiKey('');
    setEditWebhookUrl(ag.webhook_url || '');
    setEditSystemPrompt(ag.system_prompt || '');
  };

  const handleSaveEditAgent = async (ag: AiAgent) => {
    try {
      await devApiRequest(`/api/developer/ai-agents/${ag.id}`, {
        method: 'PATCH',
        body: {
          provider: editProvider,
          model: editModel,
          apiBaseUrl: editApiBaseUrl,
          ...(editApiKey ? { apiKey: editApiKey } : {}),
          ...(ag.mode === 'webhook' ? { webhookUrl: editWebhookUrl } : {}),
          systemPrompt: editSystemPrompt,
        },
      });
      setEditingAgentId(null);
      setEditApiKey('');
      await loadData();
      notify('AI configuration updated.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', true);
    }
  };

  const handleToggleAgentField = async (agent: AiAgent, patch: Record<string, unknown>) => {
    try {
      await devApiRequest(`/api/developer/ai-agents/${agent.id}`, {
        method: 'PATCH',
        body: patch,
      });
      await loadData();
      notify('AI agent updated.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', true);
    }
  };

  const handleDeleteAgent = async (id: string) => {
    try {
      await devApiRequest(`/api/developer/ai-agents/${id}`, { method: 'DELETE' });
      await loadData();
      notify('AI agent disconnected.');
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
          body: { prompt: `Hey @${agent.bot_username}, briefly introduce yourself and what you can help with on Boo.` },
        }
      );
      setTestResult({ agentId: agent.id, reply: res.reply, latencyMs: res.latencyMs });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Test failed', true);
    } finally {
      setTestingAgentId(null);
    }
  };

  const runPlayground = async () => {
    if (!playgroundToken.trim()) {
      notify('Paste a Bearer access token (or generate one in OAuth Apps) first.', true);
      return;
    }
    setPlaygroundBusy(true);
    try {
      const res = await fetch(`${getApiBase()}${playgroundEndpoint}`, {
        headers: { Authorization: `Bearer ${playgroundToken.trim()}` },
      });
      const json = await res.json().catch(() => ({}));
      setPlaygroundOutput(JSON.stringify({ status: res.status, body: json }, null, 2));
    } catch (err) {
      setPlaygroundOutput(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setPlaygroundBusy(false);
    }
  };

  if (booting) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', color: 'var(--ink-secondary)' }}>
        Loading Boo Developer Portal…
      </div>
    );
  }

  if (!user) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20 }}>
        <form onSubmit={handleLogin} className="dp-card" style={{ width: '100%', maxWidth: 400 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <Code2 size={24} color="var(--safe-emerald)" />
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Boo Developer Portal</h1>
          </div>
          <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
            Sign in with your Boo account to connect Gemini, Claude, DeepSeek, ChatGPT, Grok, or Custom AI to your pages and create OAuth apps for Sign in with Boo.
          </p>
          {toast && (
            <div style={{ marginBottom: 12, fontSize: 13, color: toast.err ? 'var(--danger-red)' : 'var(--safe-emerald)' }}>
              {toast.msg}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input
              className="dp-input"
              type="email"
              placeholder="Boo account email"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
            />
            <input
              className="dp-input"
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button type="submit" className="dp-btn dp-btn-emerald" disabled={authBusy} style={{ height: 42 }}>
              {authBusy ? 'Signing in…' : 'Sign in with Boo Account'}
            </button>
          </div>
          <div style={{ marginTop: 14, fontSize: 12, color: 'var(--ink-secondary)' }}>
            API: {getApiBase()}
          </div>
        </form>
      </div>
    );
  }

  const successLogs = overview.logs.filter((l) => l.status === 'success');
  const avgLatency =
    successLogs.length > 0
      ? Math.round(successLogs.reduce((acc, l) => acc + (l.latency_ms || 0), 0) / successLogs.length)
      : 0;

  return (
    <div style={{ minHeight: '100dvh', maxWidth: 980, margin: '0 auto', padding: '20px 16px 60px' }}>
      {/* Header */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          paddingBottom: 16,
          borderBottom: '1px solid var(--border-hairline)',
          marginBottom: 18,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Code2 size={24} color="var(--safe-emerald)" />
          <div>
            <div style={{ fontWeight: 800, fontSize: 18 }}>Boo Developer Portal</div>
            <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Signed in as <strong>{user.display_alias}</strong> (@{user.username})
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="dp-btn dp-btn-secondary" onClick={() => void loadData()} title="Refresh">
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            type="button"
            className="dp-btn dp-btn-secondary"
            onClick={() => {
              setDevToken('');
              setUser(null);
            }}
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </header>

      {/* Telemetry Summary Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 10,
          marginBottom: 18,
        }}
      >
        <div className="dp-card" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>AI ACCOUNTS</div>
          <div style={{ fontSize: 22, fontWeight: 800 }}>{overview.agents.length}</div>
        </div>
        <div className="dp-card" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>OAUTH APPS</div>
          <div style={{ fontSize: 22, fontWeight: 800 }}>{overview.apps.length}</div>
        </div>
        <div className="dp-card" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>AI REPLIES</div>
          <div style={{ fontSize: 22, fontWeight: 800 }}>{successLogs.length}</div>
        </div>
        <div className="dp-card" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>AVG LATENCY</div>
          <div style={{ fontSize: 22, fontWeight: 800 }}>{avgLatency}ms</div>
        </div>
      </div>

      {toast && (
        <div
          className="dp-card"
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderColor: toast.err ? 'var(--danger-red)' : 'var(--safe-emerald)',
            color: toast.err ? 'var(--danger-red)' : 'var(--safe-emerald)',
            fontSize: 13.5,
            fontWeight: 600,
          }}
        >
          {toast.msg}
        </div>
      )}

      {/* Navigation Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`dp-btn ${tab === 'agents' ? 'dp-btn-primary' : 'dp-btn-secondary'}`}
          onClick={() => setTab('agents')}
        >
          <Bot size={15} /> AI Account Agents ({overview.agents.length})
        </button>
        <button
          type="button"
          className={`dp-btn ${tab === 'apps' ? 'dp-btn-primary' : 'dp-btn-secondary'}`}
          onClick={() => setTab('apps')}
        >
          <KeyRound size={15} /> OAuth Apps &amp; Tokens ({overview.apps.length})
        </button>
        <button
          type="button"
          className={`dp-btn ${tab === 'docs' ? 'dp-btn-primary' : 'dp-btn-secondary'}`}
          onClick={() => setTab('docs')}
        >
          <Code2 size={15} /> Boo API &amp; Playground
        </button>
      </div>

      {/* ── TAB 1: AI AGENTS ── */}
      {tab === 'agents' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: '0 0 4px', fontSize: 17 }}>Connect AI to a Boo Account</h2>
              <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                Supports Gemini, Claude, DeepSeek, ChatGPT, Grok, Custom AI endpoints, and Webhooks.
              </div>
            </div>
            <button type="button" className="dp-btn dp-btn-emerald" onClick={() => setShowNewAgent((v) => !v)}>
              <Plus size={15} /> Connect AI Account
            </button>
          </div>

          {showNewAgent && (
            <form onSubmit={handleCreateAgent} className="dp-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>Connect Account to AI</div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`dp-btn ${targetMode === 'self' ? 'dp-btn-primary' : 'dp-btn-secondary'}`}
                  onClick={() => setTargetMode('self')}
                >
                  This Account (@{user.username})
                </button>
                <button
                  type="button"
                  className={`dp-btn ${targetMode === 'other' ? 'dp-btn-primary' : 'dp-btn-secondary'}`}
                  onClick={() => setTargetMode('other')}
                >
                  Another Boo Account I Own
                </button>
              </div>

              {targetMode === 'other' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                  <input
                    className="dp-input"
                    placeholder="Target account @username"
                    value={targetUsername}
                    onChange={(e) => setTargetUsername(e.target.value)}
                    required
                  />
                  <input
                    className="dp-input"
                    type="password"
                    placeholder="Target account password (to verify ownership)"
                    value={targetPassword}
                    onChange={(e) => setTargetPassword(e.target.value)}
                    required
                  />
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Mode</label>
                  <select className="dp-select" value={agentMode} onChange={(e) => setAgentMode(e.target.value as 'llm' | 'webhook')}>
                    <option value="llm">Direct AI Provider / Custom AI</option>
                    <option value="webhook">Developer Webhook URL</option>
                  </select>
                </div>
                {agentMode === 'llm' && (
                  <>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>AI Provider</label>
                      <select
                        className="dp-select"
                        value={provider}
                        onChange={(e) => {
                          const p = e.target.value as AiProvider;
                          setProvider(p);
                          setModel(PROVIDER_DEFAULTS[p].defaultModel);
                        }}
                      >
                        {(Object.keys(PROVIDER_DEFAULTS) as AiProvider[]).map((key) => (
                          <option key={key} value={key}>{PROVIDER_DEFAULTS[key].label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Model</label>
                      <input className="dp-input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model ID" />
                    </div>
                  </>
                )}
                {overview.apps.length > 0 && (
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Link Developer App (Optional)</label>
                    <select className="dp-select" value={agentAppId} onChange={(e) => setAgentAppId(e.target.value)}>
                      <option value="">None</option>
                      {overview.apps.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {agentMode === 'llm' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <input
                    className="dp-input"
                    placeholder={
                      provider === 'custom'
                        ? 'Custom AI Endpoint URL (e.g. https://your-ai.com/v1/chat/completions)'
                        : 'Optional Custom Base URL (leave blank for official provider endpoint)'
                    }
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                    required={provider === 'custom'}
                  />
                  <input
                    className="dp-input"
                    type="password"
                    placeholder={
                      provider === 'custom'
                        ? 'API Key (optional if your custom endpoint needs no auth)'
                        : `${PROVIDER_DEFAULTS[provider].label} API Key (encrypted at rest)`
                    }
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    required={provider !== 'custom'}
                  />
                  <textarea
                    className="dp-textarea"
                    rows={3}
                    placeholder="System prompt (personality & instructions)"
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                  />
                </div>
              ) : (
                <input
                  className="dp-input"
                  placeholder="https://your-server.com/boo-ai-webhook"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  required
                />
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={replyInPosts} onChange={(e) => setReplyInPosts(e.target.checked)} />
                  Reply when @mentioned in posts
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={replyInComments} onChange={(e) => setReplyInComments(e.target.checked)} />
                  Reply when @mentioned in comments &amp; nested replies
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={allowBooContext} onChange={(e) => setAllowBooContext(e.target.checked)} />
                  <span>
                    <strong>Allow AI access to public Boo posts &amp; data</strong> (lets the AI search public posts, profiles, and trends on Boo when answering)
                  </span>
                </label>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button type="submit" className="dp-btn dp-btn-emerald" disabled={savingAgent}>
                  {savingAgent ? 'Connecting…' : 'Save & Activate AI'}
                </button>
                <button type="button" className="dp-btn dp-btn-secondary" onClick={() => setShowNewAgent(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          {overview.agents.length === 0 ? (
            <div className="dp-card" style={{ color: 'var(--ink-secondary)', fontSize: 14 }}>
              No AI accounts connected yet. Click <strong>Connect AI Account</strong> to get started.
            </div>
          ) : (
            overview.agents.map((ag) => (
              <div key={ag.id} className="dp-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 16 }}>
                      {ag.bot_alias} <span style={{ color: 'var(--safe-emerald)' }}>@{ag.bot_username}</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                      {ag.mode === 'llm'
                        ? `${PROVIDER_DEFAULTS[ag.provider]?.label || ag.provider} · ${ag.model}`
                        : `Webhook · ${ag.webhook_url}`}
                      {' · '}
                      {ag.is_active ? 'Active' : 'Paused'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="dp-btn dp-btn-secondary"
                      onClick={() => void handleTestAgent(ag)}
                      disabled={testingAgentId === ag.id}
                    >
                      <Play size={13} /> {testingAgentId === ag.id ? 'Testing…' : 'Test Reply'}
                    </button>
                    <button
                      type="button"
                      className="dp-btn dp-btn-secondary"
                      onClick={() => (editingAgentId === ag.id ? setEditingAgentId(null) : startEditAgent(ag))}
                    >
                      <Edit3 size={13} /> Edit
                    </button>
                    <button
                      type="button"
                      className="dp-btn dp-btn-secondary"
                      onClick={() => void handleToggleAgentField(ag, { isActive: !ag.is_active })}
                    >
                      {ag.is_active ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      className="dp-btn dp-btn-secondary"
                      style={{ color: 'var(--danger-red)' }}
                      onClick={() => void handleDeleteAgent(ag.id)}
                    >
                      <Trash2 size={13} /> Disconnect
                    </button>
                  </div>
                </div>

                {editingAgentId === ag.id && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 8, borderTop: '1px solid var(--border-hairline)' }}>
                    {ag.mode === 'llm' ? (
                      <>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                          <select
                            className="dp-select"
                            value={editProvider}
                            onChange={(e) => {
                              const p = e.target.value as AiProvider;
                              setEditProvider(p);
                              setEditModel(PROVIDER_DEFAULTS[p].defaultModel);
                            }}
                          >
                            {(Object.keys(PROVIDER_DEFAULTS) as AiProvider[]).map((key) => (
                              <option key={key} value={key}>{PROVIDER_DEFAULTS[key].label}</option>
                            ))}
                          </select>
                          <input className="dp-input" value={editModel} onChange={(e) => setEditModel(e.target.value)} placeholder="Model" />
                        </div>
                        <input
                          className="dp-input"
                          value={editApiBaseUrl}
                          onChange={(e) => setEditApiBaseUrl(e.target.value)}
                          placeholder="Endpoint / Base URL (optional unless Custom AI)"
                        />
                        <input
                          className="dp-input"
                          type="password"
                          value={editApiKey}
                          onChange={(e) => setEditApiKey(e.target.value)}
                          placeholder="New API Key (leave blank to keep existing key)"
                        />
                        <textarea
                          className="dp-textarea"
                          rows={2}
                          value={editSystemPrompt}
                          onChange={(e) => setEditSystemPrompt(e.target.value)}
                          placeholder="System prompt"
                        />
                      </>
                    ) : (
                      <input
                        className="dp-input"
                        value={editWebhookUrl}
                        onChange={(e) => setEditWebhookUrl(e.target.value)}
                        placeholder="Webhook URL"
                      />
                    )}
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="dp-btn dp-btn-emerald" onClick={() => void handleSaveEditAgent(ag)}>
                        Save Changes
                      </button>
                      <button type="button" className="dp-btn dp-btn-secondary" onClick={() => setEditingAgentId(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={ag.reply_in_posts}
                      onChange={(e) => void handleToggleAgentField(ag, { replyInPosts: e.target.checked })}
                    />
                    Posts
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={ag.reply_in_comments}
                      onChange={(e) => void handleToggleAgentField(ag, { replyInComments: e.target.checked })}
                    />
                    Comments &amp; Replies
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={ag.allow_boo_context}
                      onChange={(e) => void handleToggleAgentField(ag, { allowBooContext: e.target.checked })}
                    />
                    Access Public Boo Posts &amp; Data
                  </label>
                </div>

                {testResult && testResult.agentId === ag.id && (
                  <div className="dp-code" style={{ borderColor: 'var(--safe-emerald)' }}>
                    <strong>Live Test Reply ({testResult.latencyMs}ms):</strong>
                    <div style={{ marginTop: 6 }}>{testResult.reply}</div>
                  </div>
                )}
              </div>
            ))
          )}

          {overview.logs.length > 0 && (
            <div className="dp-card">
              <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 10 }}>Recent AI Invocation Logs</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {overview.logs.slice(0, 12).map((l) => (
                  <div
                    key={l.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      fontSize: 12.5,
                      paddingBottom: 6,
                      borderBottom: '1px solid var(--border-hairline)',
                    }}
                  >
                    <span>
                      <strong style={{ color: l.status === 'success' ? 'var(--safe-emerald)' : 'var(--danger-red)' }}>
                        {l.status.toUpperCase()}
                      </strong>
                      {' · '}
                      @{l.requester_username || 'user'}
                      {l.error_message ? ` — ${l.error_message}` : ''}
                    </span>
                    <span style={{ color: 'var(--ink-secondary)' }}>
                      {l.latency_ms}ms · {new Date(l.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB 2: OAUTH APPS ── */}
      {tab === 'apps' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: '0 0 4px', fontSize: 17 }}>OAuth 2.0 Apps (&ldquo;Sign in with Boo&rdquo;)</h2>
              <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                Create OAuth credentials, generate personal bot tokens, and integrate Sign in with Boo into your website or app.
              </div>
            </div>
            <button type="button" className="dp-btn dp-btn-emerald" onClick={() => setShowNewApp((v) => !v)}>
              <Plus size={15} /> New App
            </button>
          </div>

          {revealedSecret && (
            <div className="dp-card" style={{ borderColor: 'var(--safe-emerald)' }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                {revealedSecret.label}
              </div>
              <div className="dp-code" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span>{revealedSecret.secret}</span>
                <button
                  type="button"
                  className="dp-btn dp-btn-secondary"
                  onClick={() => handleCopy('sec', revealedSecret.secret)}
                >
                  {copiedId === 'sec' ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </div>
          )}

          {showNewApp && (
            <form onSubmit={handleCreateApp} className="dp-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input className="dp-input" placeholder="App Name" value={appName} onChange={(e) => setAppName(e.target.value)} required />
              <input className="dp-input" placeholder="Short description" value={appDesc} onChange={(e) => setAppDesc(e.target.value)} />
              <input className="dp-input" placeholder="Website URL (https://...)" value={appWebsite} onChange={(e) => setAppWebsite(e.target.value)} />
              <textarea
                className="dp-textarea"
                rows={2}
                placeholder="Redirect URIs (comma or newline separated)"
                value={appRedirects}
                onChange={(e) => setAppRedirects(e.target.value)}
                required
              />
              <input className="dp-input" placeholder="Scopes" value={appScopes} onChange={(e) => setAppScopes(e.target.value)} />
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="submit" className="dp-btn dp-btn-emerald">Create App</button>
                <button type="button" className="dp-btn dp-btn-secondary" onClick={() => setShowNewApp(false)}>Cancel</button>
              </div>
            </form>
          )}

          {overview.apps.map((app) => (
            <div key={app.id} className="dp-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{app.name}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{app.description || app.website_url}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="dp-btn dp-btn-emerald" onClick={() => void handleGeneratePersonalToken(app)}>
                    Generate Access Token
                  </button>
                  <button type="button" className="dp-btn dp-btn-secondary" onClick={() => void handleRotateSecret(app)}>
                    Rotate Secret
                  </button>
                  <button
                    type="button"
                    className="dp-btn dp-btn-secondary"
                    style={{ color: 'var(--danger-red)' }}
                    onClick={() => void handleDeleteApp(app.id)}
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              </div>
              <div className="dp-code">
                <div><strong>client_id:</strong> {app.client_id}</div>
                <div><strong>redirect_uris:</strong> {app.redirect_uris.join(', ')}</div>
                <div><strong>scopes:</strong> {app.scopes}</div>
                <div><strong>webhook_secret:</strong> {app.webhook_secret}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── TAB 3: API DOCS & PLAYGROUND ── */}
      {tab === 'docs' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="dp-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Live Boo API v1 Playground</h2>
            <input
              className="dp-input"
              placeholder="Paste Bearer Access Token (boo_at_...)"
              value={playgroundToken}
              onChange={(e) => setPlaygroundToken(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select
                className="dp-select"
                style={{ flex: 1, minWidth: 220 }}
                value={playgroundEndpoint}
                onChange={(e) => setPlaygroundEndpoint(e.target.value)}
              >
                <option value="/api/v1/me">GET /api/v1/me (Authorized Profile)</option>
                <option value="/api/v1/posts/search?q=boo">GET /api/v1/posts/search?q=boo</option>
                <option value={`/api/v1/users/by/username/${user.username}`}>GET /api/v1/users/by/username/{user.username}</option>
              </select>
              <button type="button" className="dp-btn dp-btn-emerald" onClick={() => void runPlayground()} disabled={playgroundBusy}>
                <Play size={13} /> {playgroundBusy ? 'Running…' : 'Send Request'}
              </button>
            </div>
            {playgroundOutput && <pre className="dp-code">{playgroundOutput}</pre>}
          </div>

          <div className="dp-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Boo OAuth 2.0 &amp; Public API Reference</h2>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>1. Sign in with Boo (Authorization URL with PKCE)</div>
              <div className="dp-code">
{`GET https://<YOUR_BOO_APP_URL>/oauth/authorize
  ?client_id=YOUR_CLIENT_ID
  &redirect_uri=https://yourapp.com/callback
  &response_type=code
  &scope=profile:read posts:read posts:write
  &code_challenge=YOUR_S256_CHALLENGE
  &code_challenge_method=S256
  &state=random_csrf_state`}
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>2. Exchange Code for Access Token</div>
              <div className="dp-code">
{`POST ${getApiBase()}/api/oauth/token
Content-Type: application/json

{
  "grant_type": "authorization_code",
  "client_id": "YOUR_CLIENT_ID",
  "code": "CODE_FROM_CALLBACK",
  "redirect_uri": "https://yourapp.com/callback",
  "code_verifier": "YOUR_PKCE_VERIFIER"
}`}
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>3. Boo API v1 Endpoints</div>
              <div className="dp-code">
{`GET    ${getApiBase()}/api/v1/me
GET    ${getApiBase()}/api/v1/users/by/username/:username
GET    ${getApiBase()}/api/v1/posts/search?q=keyword
GET    ${getApiBase()}/api/v1/posts/:id
POST   ${getApiBase()}/api/v1/posts       { "content": "Hello Boo!" }
DELETE ${getApiBase()}/api/v1/posts/:id
POST   ${getApiBase()}/api/v1/comments    { "post_id": "...", "content": "..." }`}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
