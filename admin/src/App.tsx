import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  API_BASE_URL,
  apiRequest,
  formatNgn,
  formatRelativeTime,
  getAdminToken,
  setAdminToken,
} from './api';
import { OrgBadge } from './components/OrgBadge';

interface AdminStats {
  totalUsers: number;
  activeUsers: number;
  maleUsers: number;
  femaleUsers: number;
  verifiedUsers: number;
  totalPosts: number;
  totalMessages: number;
  activeSos: number;
  totalReports: number;
  pendingOrgs?: number;
}

interface AdminOrg {
  id: string;
  email: string;
  display_alias: string;
  username: string;
  kyc_status: string;
  org_verified: boolean;
  org_name: string;
  org_registration_number: string;
  org_status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NONE';
  affiliates_count: number;
  created_at: string;
}

interface AdminUser {
  id: string;
  email: string;
  phone: string;
  role: string;
  display_alias: string;
  username: string;
  city: string;
  kyc_status: string;
  last_active_at: string | null;
  created_at: string;
  available_balance_ngn: number;
  pending_balance_ngn: number;
  posts_count: number;
}

interface AdminPost {
  id: string;
  author_alias: string;
  author_username: string;
  content: string;
  post_type: string;
  subscribers_only: number;
  views_count: number;
  likes_count: number;
  comments_count: number;
  created_at: string;
}

interface AdminMessage {
  id: string;
  sender_username: string;
  recipient_username: string;
  media_type: string;
  encrypted_body: string;
  decrypted_body: string | null;
  created_at: string;
}

interface AdminReport {
  id: string;
  reporter_username: string;
  reported_username: string;
  reason: string;
  details: string;
  created_at: string;
}

interface AdminSos {
  id: string;
  display_alias: string;
  username: string;
  trigger_type: string;
  status: string;
  message: string;
  triggered_at: string;
}

type AdminTab = 'overview' | 'orgs' | 'users' | 'posts' | 'messages' | 'safety';

export default function App() {
  const [authed, setAuthed] = useState<boolean>(() => Boolean(getAdminToken()));
  const [adminIdentity, setAdminIdentity] = useState<string>('');
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [orgs, setOrgs] = useState<AdminOrg[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [posts, setPosts] = useState<AdminPost[]>([]);
  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [sosAlerts, setSosAlerts] = useState<AdminSos[]>([]);
  const [decryptKey, setDecryptKey] = useState('');
  const [decrypted, setDecrypted] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3400);
  }, []);

  const handleLogout = useCallback(() => {
    setAdminToken(null);
    setAuthed(false);
    setStats(null);
    setOrgs([]);
    setUsers([]);
    setPosts([]);
    setMessages([]);
    setReports([]);
    setSosAlerts([]);
  }, []);

  const loadAll = useCallback(
    async (keyOverride?: string) => {
      setLoading(true);
      try {
        const activeKey = keyOverride !== undefined ? keyOverride : decryptKey;
        const msgUrl = activeKey
          ? `/api/admin/messages?decryptKey=${encodeURIComponent(activeKey)}`
          : '/api/admin/messages';
        const [sRes, oRes, uRes, pRes, mRes, rRes, sosRes] = await Promise.all([
          apiRequest<{ stats: AdminStats }>('/api/admin/stats'),
          apiRequest<{ organizations: AdminOrg[] }>('/api/admin/organizations'),
          apiRequest<{ users: AdminUser[] }>('/api/admin/users'),
          apiRequest<{ posts: AdminPost[] }>('/api/admin/posts'),
          apiRequest<{ messages: AdminMessage[]; decrypted: boolean }>(msgUrl),
          apiRequest<{ reports: AdminReport[] }>('/api/admin/reports'),
          apiRequest<{ alerts: AdminSos[] }>('/api/admin/sos'),
        ]);
        setStats(sRes.stats);
        setOrgs(oRes.organizations || []);
        setUsers(uRes.users || []);
        setPosts(pRes.posts || []);
        setMessages(mRes.messages || []);
        setDecrypted(Boolean(mRes.decrypted));
        setReports(rRes.reports || []);
        setSosAlerts(sosRes.alerts || []);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load admin data.';
        if (msg.toLowerCase().includes('unauthorized') || msg.toLowerCase().includes('forbidden') || msg.toLowerCase().includes('admin')) {
          handleLogout();
          setLoginError(msg);
        } else {
          showToast(msg, true);
        }
      } finally {
        setLoading(false);
      }
    },
    [decryptKey, handleLogout, showToast]
  );

  useEffect(() => {
    if (authed) {
      loadAll();
    }
  }, [authed, loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId.trim() || !loginPassword) return;
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await apiRequest<{ token: string; user?: { username?: string; email?: string } }>('/api/auth/login', {
        method: 'POST',
        body: { identifier: loginId.trim(), email: loginId.trim(), password: loginPassword },
      });
      if (!res.token) throw new Error('Missing session token.');
      setAdminToken(res.token);
      // Verify this account has admin privileges before entering
      await apiRequest<{ stats: AdminStats }>('/api/admin/stats');
      setAdminIdentity(res.user?.username ? `@${res.user.username}` : res.user?.email || loginId.trim());
      setAuthed(true);
      setLoginPassword('');
    } catch (err) {
      setAdminToken(null);
      setLoginError(err instanceof Error ? err.message : 'Admin sign-in failed.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleReviewOrg = async (userId: string, action: 'approve' | 'reject') => {
    setBusyId(userId);
    try {
      await apiRequest(`/api/admin/organizations/${encodeURIComponent(userId)}/review`, {
        method: 'POST',
        body: { action },
      });
      showToast(action === 'approve' ? 'Organization approved and badge granted.' : 'Organization request updated.');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update organization.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleKyc = async (u: AdminUser) => {
    setBusyId(u.id);
    const nextStatus = u.kyc_status === 'VERIFIED' ? 'UNVERIFIED' : 'VERIFIED';
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}/kyc`, {
        method: 'POST',
        body: { status: nextStatus },
      });
      showToast(`@${u.username} marked as ${nextStatus}.`);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update KYC.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePost = async (postId: string) => {
    setBusyId(postId);
    try {
      await apiRequest(`/api/admin/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
      showToast('Post deleted.');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete post.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveSos = async (sosId: string) => {
    setBusyId(sosId);
    try {
      await apiRequest(`/api/admin/sos/${encodeURIComponent(sosId)}/resolve`, { method: 'POST' });
      showToast('SOS alert resolved.');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to resolve SOS.', true);
    } finally {
      setBusyId(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.display_alias.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
    );
  }, [users, search]);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter(
      (p) =>
        p.author_username.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q)
    );
  }, [posts, search]);

  if (!authed) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <form onSubmit={handleLogin} className="card" style={{ width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: '#181c25', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--emerald)' }}>
              <ShieldCheck size={20} />
            </div>
            <div>
              <div style={{ fontSize: 17, fontWeight: 800 }}>Boo Admin</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>Authorized administrators only</div>
            </div>
          </div>

          {loginError && (
            <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)', color: '#fca5a5', fontSize: 12.5 }}>
              {loginError}
            </div>
          )}

          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, color: 'var(--muted)' }}>
            <span>Admin Email or Username</span>
            <input
              className="input"
              type="text"
              autoComplete="username"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              placeholder="admin@boo.ng"
              required
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, color: 'var(--muted)' }}>
            <span>Password</span>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>

          <button type="submit" className="btn btn-primary" disabled={loginBusy} style={{ height: 42, marginTop: 4 }}>
            {loginBusy ? 'Signing in…' : 'Sign in to Console'}
          </button>

          <div style={{ fontSize: 11.5, color: 'var(--muted)', textAlign: 'center' }}>
            API: <code style={{ color: 'var(--text)' }}>{API_BASE_URL}</code>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: '#181c25', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--emerald)' }}>
            <ShieldCheck size={18} />
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>Boo Admin Console</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {adminIdentity ? `${adminIdentity} · ` : ''}{API_BASE_URL.replace(/^https?:\/\//, '')}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="btn" onClick={() => loadAll()} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button type="button" className="btn" onClick={handleLogout}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </header>

      <nav className="admin-tabs" role="tablist">
        {([
          { id: 'overview', label: 'Overview' },
          { id: 'orgs', label: `Organizations (${orgs.length})` },
          { id: 'users', label: `Users & KYC (${users.length})` },
          { id: 'posts', label: `Posts (${posts.length})` },
          { id: 'messages', label: `Messages (${messages.length})` },
          { id: 'safety', label: `Safety (${sosAlerts.length + reports.length})` },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            className={`admin-tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => {
              setTab(t.id);
              setSearch('');
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {loading && !stats ? (
        <div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--muted)' }}>
          Loading console data…
        </div>
      ) : (
        <>
          {/* OVERVIEW */}
          {tab === 'overview' && stats && (
            <div className="kpi-grid">
              {[
                { label: 'Total Users', value: stats.totalUsers },
                { label: 'Active (24h)', value: stats.activeUsers, accent: 'var(--emerald)' },
                { label: 'Verified 18+', value: stats.verifiedUsers },
                { label: 'Pending Orgs', value: stats.pendingOrgs ?? orgs.filter((o) => o.org_status === 'PENDING').length, accent: 'var(--warn)' },
                { label: 'Total Posts', value: stats.totalPosts },
                { label: 'Encrypted Messages', value: stats.totalMessages },
                { label: 'Active SOS Alerts', value: stats.activeSos, accent: stats.activeSos > 0 ? 'var(--danger)' : undefined },
                { label: 'Reports', value: stats.totalReports },
              ].map((k) => (
                <div key={k.label} className="card">
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{k.label}</div>
                  <div className="tabular" style={{ fontSize: 28, fontWeight: 800, marginTop: 4, color: k.accent }}>
                    {k.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ORGANIZATIONS */}
          {tab === 'orgs' && (
            <div className="list-stack">
              {orgs.length === 0 ? (
                <div className="card" style={{ color: 'var(--muted)', textAlign: 'center', padding: 32 }}>
                  No organization verification requests yet.
                </div>
              ) : (
                orgs.map((o) => (
                  <div key={o.id} className="card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
                    <div style={{ minWidth: 240, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 15, fontWeight: 700 }}>
                        <Building2 size={15} style={{ color: 'var(--emerald)' }} />
                        <span>{o.org_name || o.display_alias}</span>
                        {o.org_verified && <OrgBadge size={16} isOrg />}
                        <span className={`badge ${o.org_status === 'APPROVED' ? 'badge-ok' : o.org_status === 'REJECTED' ? 'badge-err' : 'badge-warn'}`}>
                          {o.org_status}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 4 }}>
                        @{o.username} · {o.email} · Reg: <strong style={{ color: 'var(--text)' }}>{o.org_registration_number || '—'}</strong> · Affiliates: {o.affiliates_count}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {o.org_status !== 'APPROVED' && (
                        <button type="button" className="btn btn-primary" disabled={busyId === o.id} onClick={() => handleReviewOrg(o.id, 'approve')}>
                          <Check size={14} /> Approve
                        </button>
                      )}
                      {o.org_status !== 'REJECTED' && (
                        <button type="button" className="btn btn-danger" disabled={busyId === o.id} onClick={() => handleReviewOrg(o.id, 'reject')}>
                          <X size={14} /> {o.org_status === 'APPROVED' ? 'Revoke' : 'Reject'}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* USERS & KYC */}
          {tab === 'users' && (
            <div className="list-stack">
              <div style={{ position: 'relative', maxWidth: 360 }}>
                <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 36 }}
                  placeholder="Search users by @handle, name, or email…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {filteredUsers.map((u) => (
                <div key={u.id} className="card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14.5, fontWeight: 700 }}>
                      <span>{u.display_alias}</span>
                      {u.kyc_status === 'VERIFIED' && <OrgBadge size={15} isOrg={false} />}
                      <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--muted)' }}>@{u.username}</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3 }}>
                      {u.email} · {u.city || 'Nigeria'} · Posts: {u.posts_count} · Wallet: {formatNgn(u.available_balance_ngn)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn ${u.kyc_status === 'VERIFIED' ? 'btn-danger' : 'btn-primary'}`}
                    disabled={busyId === u.id}
                    onClick={() => handleToggleKyc(u)}
                  >
                    {u.kyc_status === 'VERIFIED' ? 'Revoke KYC' : 'Verify 18+'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* POSTS */}
          {tab === 'posts' && (
            <div className="list-stack">
              <div style={{ position: 'relative', maxWidth: 360 }}>
                <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 36 }}
                  placeholder="Filter posts by @author or text…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {filteredPosts.map((p) => (
                <div key={p.id} className="card" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      {p.author_alias} <span style={{ color: 'var(--muted)', fontWeight: 500 }}>@{p.author_username} · {formatRelativeTime(p.created_at)}</span>
                    </div>
                    <div style={{ fontSize: 13.5, marginTop: 6, lineHeight: 1.5, wordBreak: 'break-word' }}>{p.content || '(Media post)'}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
                      Views: {p.views_count} · Likes: {p.likes_count} · Comments: {p.comments_count}
                    </div>
                  </div>
                  <button type="button" className="btn btn-danger" disabled={busyId === p.id} onClick={() => handleDeletePost(p.id)}>
                    <Trash2 size={14} /> Delete
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* ENCRYPTED MESSAGES AUDIT */}
          {tab === 'messages' && (
            <div className="list-stack">
              <div className="card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                <KeyRound size={16} style={{ color: 'var(--emerald)' }} />
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 200 }}
                  type="password"
                  placeholder="Optional admin decrypt key…"
                  value={decryptKey}
                  onChange={(e) => setDecryptKey(e.target.value)}
                />
                <button type="button" className="btn btn-primary" onClick={() => loadAll(decryptKey)}>
                  {decrypted ? <Unlock size={14} /> : <Lock size={14} />} Apply Key
                </button>
              </div>
              {messages.map((m) => (
                <div key={m.id} className="card">
                  <div style={{ fontSize: 12.5, color: 'var(--muted)', display: 'flex', justifyContent: 'space-between' }}>
                    <span><strong>@{m.sender_username}</strong> → <strong>@{m.recipient_username}</strong> ({m.media_type})</span>
                    <span>{formatRelativeTime(m.created_at)}</span>
                  </div>
                  <div style={{ fontSize: 13, marginTop: 6, fontFamily: m.decrypted_body ? 'inherit' : 'monospace', wordBreak: 'break-all' }}>
                    {m.decrypted_body || m.encrypted_body}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* SAFETY & SOS */}
          {tab === 'safety' && (
            <div className="list-stack">
              {sosAlerts.map((s) => (
                <div key={s.id} className="card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderColor: s.status === 'ACTIVE' ? 'rgba(239,68,68,0.45)' : undefined }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700 }}>
                      <AlertTriangle size={15} style={{ color: s.status === 'ACTIVE' ? 'var(--danger)' : 'var(--emerald)' }} />
                      <span>SOS · {s.display_alias} (@{s.username})</span>
                      <span className={`badge ${s.status === 'ACTIVE' ? 'badge-err' : 'badge-ok'}`}>{s.status}</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 4 }}>
                      {s.trigger_type} · {s.message || 'Emergency triggered'} · {formatRelativeTime(s.triggered_at)}
                    </div>
                  </div>
                  {s.status === 'ACTIVE' && (
                    <button type="button" className="btn btn-primary" disabled={busyId === s.id} onClick={() => handleResolveSos(s.id)}>
                      Resolve SOS
                    </button>
                  )}
                </div>
              ))}
              {reports.map((r) => (
                <div key={r.id} className="card">
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    Report: @{r.reporter_username} → @{r.reported_username} <span style={{ color: 'var(--muted)', fontWeight: 500 }}>· {formatRelativeTime(r.created_at)}</span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--warn)', marginTop: 4 }}>{r.reason}</div>
                  {r.details && <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 4 }}>{r.details}</div>}
                </div>
              ))}
              {sosAlerts.length === 0 && reports.length === 0 && (
                <div className="card" style={{ color: 'var(--muted)', textAlign: 'center', padding: 32 }}>
                  No active SOS alerts or user reports.
                </div>
              )}
            </div>
          )}
        </>
      )}

      {toast && <div className={`toast ${toast.isError ? 'error' : ''}`}>{toast.msg}</div>}
    </div>
  );
}
