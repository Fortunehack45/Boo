import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  KeyRound,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Users,
} from 'lucide-react';
import { apiRequest, formatNgn, formatRelativeTime } from '../api';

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
}

interface AdminUser {
  id: string;
  email: string;
  phone: string;
  role: string;
  sex?: string;
  display_alias: string;
  username: string;
  city: string;
  precise_location: string;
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
  author_sex?: string;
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

interface AdminPanelProps {
  onToast: (msg: string, isError?: boolean) => void;
}

export function AdminPanel({ onToast }: AdminPanelProps) {
  const [subTab, setSubTab] = useState<'overview' | 'users' | 'posts' | 'messages' | 'safety'>('overview');
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [posts, setPosts] = useState<AdminPost[]>([]);
  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [sosAlerts, setSosAlerts] = useState<AdminSos[]>([]);
  const [decryptKey, setDecryptKey] = useState('');
  const [decrypted, setDecrypted] = useState(false);

  const loadAll = async (keyOverride?: string) => {
    setLoading(true);
    try {
      const activeKey = keyOverride !== undefined ? keyOverride : decryptKey;
      const msgUrl = activeKey
        ? `/api/admin/messages?decryptKey=${encodeURIComponent(activeKey)}`
        : '/api/admin/messages';
      const [sRes, uRes, pRes, mRes, rRes, sosRes] = await Promise.all([
        apiRequest<{ stats: AdminStats }>('/api/admin/stats'),
        apiRequest<{ users: AdminUser[] }>('/api/admin/users'),
        apiRequest<{ posts: AdminPost[] }>('/api/admin/posts'),
        apiRequest<{ messages: AdminMessage[]; decrypted: boolean }>(msgUrl),
        apiRequest<{ reports: AdminReport[] }>('/api/admin/reports'),
        apiRequest<{ alerts: AdminSos[] }>('/api/admin/sos'),
      ]);
      setStats(sRes.stats);
      setUsers(uRes.users);
      setPosts(pRes.posts);
      setMessages(mRes.messages);
      setDecrypted(mRes.decrypted);
      setReports(rRes.reports);
      setSosAlerts(sosRes.alerts);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load admin data.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  return (
    <div>
      <div className="row-between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
        <div>
          <h1 className="page-title">Admin Console</h1>
          <div className="muted" style={{ fontSize: 12.5 }}>Trust, Safety &amp; Platform Analytics</div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadAll()} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="underline-tabs static-tabs scrollable-tabs" role="tablist" aria-label="Admin sections">
        <button type="button" className={`underline-tab ${subTab === 'overview' ? 'active' : ''}`} onClick={() => setSubTab('overview')}>
          Overview
        </button>
        <button type="button" className={`underline-tab ${subTab === 'users' ? 'active' : ''}`} onClick={() => setSubTab('users')}>
          Users ({users.length})
        </button>
        <button type="button" className={`underline-tab ${subTab === 'posts' ? 'active' : ''}`} onClick={() => setSubTab('posts')}>
          Posts ({posts.length})
        </button>
        <button type="button" className={`underline-tab ${subTab === 'messages' ? 'active' : ''}`} onClick={() => setSubTab('messages')}>
          Messages ({messages.length})
        </button>
        <button type="button" className={`underline-tab ${subTab === 'safety' ? 'active' : ''}`} onClick={() => setSubTab('safety')}>
          Safety ({reports.length + sosAlerts.length})
        </button>
      </div>

      {loading && !stats ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>
          Loading admin console…
        </div>
      ) : (
        <>
          {subTab === 'overview' && stats && (
            <div className="section-pad" style={{ gap: 12 }}>
              <div className="grid-2">
                <div className="card">
                  <div className="muted" style={{ fontSize: 12 }}>Total Users</div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{stats.totalUsers}</div>
                </div>
                <div className="card-safe">
                  <div className="muted" style={{ fontSize: 12 }}>Active Users (24h)</div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 700, color: 'var(--safe-emerald)', marginTop: 2 }}>
                    {stats.activeUsers}
                  </div>
                </div>
                <div className="card">
                  <div className="muted" style={{ fontSize: 12 }}>Male Users</div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{stats.maleUsers}</div>
                </div>
                <div className="card">
                  <div className="muted" style={{ fontSize: 12 }}>Female Users</div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{stats.femaleUsers}</div>
                </div>
                <div className="card">
                  <div className="muted" style={{ fontSize: 12 }}>Verified 18+</div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{stats.verifiedUsers}</div>
                </div>
                <div className="card">
                  <div className="muted" style={{ fontSize: 12 }}>Total Posts</div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{stats.totalPosts}</div>
                </div>
                <div className="card">
                  <div className="muted" style={{ fontSize: 12 }}>Encrypted Messages</div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{stats.totalMessages}</div>
                </div>
                <div className={stats.activeSos > 0 ? 'card-sos' : 'card'}>
                  <div className="muted" style={{ fontSize: 12 }}>Active SOS Alerts</div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 2, color: stats.activeSos > 0 ? 'var(--sos-crimson)' : undefined }}>
                    {stats.activeSos}
                  </div>
                </div>
              </div>
            </div>
          )}

          {subTab === 'users' && (
            <div>
              {users.map((u) => (
                <div key={u.id} className="list-row">
                  <div className="row-between" style={{ gap: 10 }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 5 }}>
                        <strong style={{ fontSize: 14.5 }}>{u.display_alias}</strong>
                        {u.kyc_status === 'VERIFIED' && <ShieldCheck size={13} color="var(--safe-emerald)" />}
                        <span className="badge badge-neutral">{u.sex || '—'}</span>
                        <span className="badge badge-neutral">{u.role}</span>
                      </div>
                      <div className="muted mono" style={{ fontSize: 12, marginTop: 2 }}>
                        @{u.username} · {u.email}
                      </div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                        {u.precise_location || u.city} · {u.posts_count} posts
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div className="tabular" style={{ fontWeight: 600, fontSize: 13.5 }}>
                        {formatNgn(u.available_balance_ngn)}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {u.last_active_at ? `Active ${formatRelativeTime(u.last_active_at)}` : 'Inactive'}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === 'posts' && (
            <div>
              {posts.map((p) => (
                <div key={p.id} className="list-row">
                  <div className="row-between" style={{ gap: 8 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <strong>{p.author_alias}</strong>
                      <span className="muted" style={{ fontSize: 12.5 }}>@{p.author_username}</span>
                    </div>
                    <div className="row" style={{ gap: 5 }}>
                      {p.subscribers_only === 1 && <span className="badge badge-safe"><Lock size={10} /> Subs</span>}
                      <span className="badge badge-neutral">{p.post_type}</span>
                    </div>
                  </div>
                  <p style={{ margin: '6px 0', fontSize: 13.5, wordBreak: 'break-word' }}>
                    {p.content || '[Media / Repost]'}
                  </p>
                  <div className="row muted tabular" style={{ gap: 12, fontSize: 12 }}>
                    <span><BarChart3 size={12} /> {p.views_count} views</span>
                    <span>{p.likes_count} likes</span>
                    <span>{p.comments_count} replies</span>
                    <span>{formatRelativeTime(p.created_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === 'messages' && (
            <div>
              <div className="section-pad" style={{ borderBottom: '1px solid var(--border-hairline)', gap: 8 }}>
                <form
                  className="row"
                  style={{ gap: 8 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    loadAll(decryptKey);
                  }}
                >
                  <input
                    className="input mono"
                    type="password"
                    style={{ flex: 1 }}
                    placeholder="Enter DM Decryption Key…"
                    value={decryptKey}
                    onChange={(e) => setDecryptKey(e.target.value)}
                  />
                  <button type="submit" className="btn btn-safe btn-sm">
                    <KeyRound size={14} /> Decrypt
                  </button>
                  {decrypted && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setDecryptKey('');
                        loadAll('');
                      }}
                    >
                      Lock
                    </button>
                  )}
                </form>
                <div className="row muted" style={{ gap: 6, fontSize: 12 }}>
                  {decrypted ? <Unlock size={12} color="var(--safe-emerald)" /> : <Lock size={12} />}
                  <span>
                    {decrypted
                      ? 'Showing decrypted messages using your key.'
                      : 'Messages are AES-256-GCM encrypted at rest. Enter key to decrypt.'}
                  </span>
                </div>
              </div>

              {messages.map((m) => (
                <div key={m.id} className="list-row">
                  <div className="row-between" style={{ fontSize: 12.5, marginBottom: 4 }}>
                    <span className="row" style={{ gap: 5 }}>
                      <MessageCircle size={13} />
                      <strong>@{m.sender_username}</strong> → <strong>@{m.recipient_username}</strong>
                    </span>
                    <span className="muted">{formatRelativeTime(m.created_at)}</span>
                  </div>
                  <div
                    className={decrypted ? '' : 'mono muted'}
                    style={{ fontSize: decrypted ? 13.5 : 11.5, wordBreak: 'break-all' }}
                  >
                    {decrypted ? (m.decrypted_body || '[Media]') : (m.encrypted_body || '[Media]')}
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === 'safety' && (
            <div className="section-pad" style={{ gap: 12 }}>
              <div className="section-heading" style={{ margin: 0 }}>SOS Alerts ({sosAlerts.length})</div>
              {sosAlerts.length === 0 ? (
                <div className="card-subtle muted" style={{ fontSize: 13 }}>No SOS alerts recorded.</div>
              ) : (
                sosAlerts.map((s) => (
                  <div key={s.id} className={s.status === 'ACTIVE' ? 'card-sos' : 'card'}>
                    <div className="row-between" style={{ marginBottom: 4 }}>
                      <span className="row" style={{ gap: 6, fontWeight: 600 }}>
                        <AlertTriangle size={14} color="var(--sos-crimson)" /> {s.display_alias} (@{s.username})
                      </span>
                      <span className={`badge ${s.status === 'ACTIVE' ? 'badge-sos' : 'badge-safe'}`}>{s.status}</span>
                    </div>
                    <div style={{ fontSize: 13 }}>{s.message}</div>
                  </div>
                ))
              )}

              <div className="section-heading" style={{ margin: '8px 0 0' }}>User &amp; Post Reports ({reports.length})</div>
              {reports.length === 0 ? (
                <div className="card-subtle muted" style={{ fontSize: 13 }}>No reports submitted.</div>
              ) : (
                reports.map((r) => (
                  <div key={r.id} className="card">
                    <div className="row-between" style={{ marginBottom: 4 }}>
                      <span className="row" style={{ gap: 6, fontWeight: 600, fontSize: 13.5 }}>
                        <ShieldAlert size={14} color="var(--warn-amber)" /> @{r.reporter_username} reported @{r.reported_username}
                      </span>
                      <span className="muted" style={{ fontSize: 12 }}>{formatRelativeTime(r.created_at)}</span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{r.reason}</div>
                    {r.details && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{r.details}</div>}
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
