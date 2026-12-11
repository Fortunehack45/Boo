import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  Check,
  Copy,
  Download,
  FileText,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Unlock,
  Users,
  Wallet,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  adminLogout,
  API_BASE_URL,
  apiRequest,
  formatNgn,
  formatRelativeTime,
  getAdminToken,
  restoreAdminSession,
  setAdminToken,
} from './api';
import { OrgBadge } from './components/OrgBadge';
import { booEngine } from './engine';

interface OverviewData {
  stats: {
    totalUsers: number;
    activeUsers: number;
    newUsers24h?: number;
    newUsers7d?: number;
    maleUsers: number;
    femaleUsers: number;
    verifiedUsers: number;
    verifiedOrgs?: number;
    pendingOrgs: number;
    totalAffiliates: number;
    totalPosts: number;
    posts24h?: number;
    totalComments: number;
    totalMessages: number;
    totalGroupMessages: number;
    activeSos: number;
    totalReports: number;
    totalBlocks: number;
    totalCommunities: number;
    totalGroups: number;
    totalEmojis: number;
    walletAvailableNgn?: number;
    walletPendingNgn?: number;
    totalSubscriptions?: number;
  };
  trends: Array<{ day: string; label: string; users: number; posts: number }>;
  system: {
    dbEngine?: string;
    uptimeSec?: number;
    rssMb?: number;
    nodeVersion?: string;
  };
}

interface AdminUser {
  id: string;
  email: string;
  phone: string;
  role: string;
  display_alias: string;
  username: string;
  city: string;
  bio: string;
  kyc_status: string;
  is_organization: number;
  org_verified: number;
  org_name: string;
  org_status: string;
  last_active_at: string | null;
  created_at: string;
  available_balance_ngn: number;
  pending_balance_ngn: number;
  posts_count: number;
  followers_count: number;
  reports_count: number;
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
  affiliates?: Array<{
    user_id: string;
    display_alias: string;
    username: string;
    role_title: string;
    status: string;
  }>;
  created_at: string;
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

interface AdminComment {
  id: string;
  post_id: string;
  author_alias: string;
  author_username: string;
  content: string;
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
  user_alias: string;
  user_username: string;
  status: string;
  trigger_type: string;
  lat: number | null;
  lng: number | null;
  created_at: string;
}

interface AdminSpaceCommunity {
  id: string;
  name: string;
  slug: string;
  members_count: number;
  posts_count: number;
  created_at: string;
}

interface AdminSpaceGroup {
  id: string;
  name: string;
  members_count: number;
  messages_count: number;
  created_at: string;
}

interface AdminAuditLog {
  id: string;
  actor_email: string;
  action: string;
  resource_type: string;
  resource_id: string;
  created_at: string;
}

interface AdminWalletTx {
  id: string;
  user_username: string;
  type: string;
  amount_ngn: number;
  description: string;
  created_at: string;
}

type OpsTab = 'overview' | 'users' | 'orgs' | 'content' | 'safety' | 'spaces' | 'tools' | 'playground';

const ADMIN_CACHE_PREFIX = 'boo_admin_cache:v1:';
const ADMIN_SNAPSHOT_KEY = `${ADMIN_CACHE_PREFIX}snapshot`;
const ADMIN_SNAPSHOT_MAX_AGE_MS = 5 * 60 * 1000;

interface AdminSnapshot {
  ts: number;
  overview?: OverviewData | null;
  users?: AdminUser[];
  orgs?: AdminOrg[];
  posts?: AdminPost[];
  comments?: AdminComment[];
  reports?: AdminReport[];
  sosAlerts?: AdminSos[];
  communities?: AdminSpaceCommunity[];
  groups?: AdminSpaceGroup[];
  walletTxs?: AdminWalletTx[];
  auditLogs?: AdminAuditLog[];
}

function scrubLegacyAdminLocalStorage() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('boo_admin_') && k !== 'boo_admin_theme') {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

scrubLegacyAdminLocalStorage();

function readAdminSnapshot(): AdminSnapshot | null {
  try {
    const raw = sessionStorage.getItem(ADMIN_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSnapshot;
    if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > ADMIN_SNAPSHOT_MAX_AGE_MS) {
      return null;
    }
    return parsed.overview ? { ts: parsed.ts, overview: parsed.overview } : null;
  } catch {
    return null;
  }
}

function writeAdminSnapshot(patch: Partial<AdminSnapshot>) {
  if (!patch.overview) return;
  try {
    const next: AdminSnapshot = { ts: Date.now(), overview: patch.overview };
    sessionStorage.setItem(ADMIN_SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function clearAdminSnapshots() {
  scrubLegacyAdminLocalStorage();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(ADMIN_CACHE_PREFIX)) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

function scheduleAdminCacheHousekeeping() {
  scrubLegacyAdminLocalStorage();
  try {
    const entries: { key: string; timestamp_ms: number; byte_size: number; ttl_ms: number }[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (!key || !key.startsWith(ADMIN_CACHE_PREFIX)) continue;
      const val = sessionStorage.getItem(key) || '';
      entries.push({
        key,
        timestamp_ms: Date.now(),
        byte_size: val.length * 2,
        ttl_ms: ADMIN_SNAPSHOT_MAX_AGE_MS,
      });
    }
    if (entries.length === 0) return;
    void booEngine.planCacheEviction(entries, 1_048_576, 8).then((plan) => {
      for (const k of plan.evict_keys) {
        if (k.startsWith(ADMIN_CACHE_PREFIX)) sessionStorage.removeItem(k);
      }
    });
  } catch {
    // ignore
  }
}

async function downloadCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const stringRows = rows.map((r) => headers.map((h) => String(r[h] ?? '')));
  const csv = await booEngine.serializeCsv(headers, stringRows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => getAdminToken());
  const [booting, setBooting] = useState<boolean>(() => !getAdminToken());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('boo_admin_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    if (token) {
      setBooting(false);
      return;
    }
    let active = true;
    restoreAdminSession()
      .then((restored) => {
        if (!active) return;
        if (restored) setToken(restored);
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('boo_admin_theme', theme);
  }, [theme]);

  // Sign-in state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Console state
  const [tab, setTab] = useState<OpsTab>('overview');
  const [mgmtTab, setMgmtTab] = useState<'status' | 'verification' | 'safety'>('status');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Ops Playground state
  const [pgMethod, setPgMethod] = useState<'GET' | 'POST' | 'PATCH' | 'DELETE'>('GET');
  const [pgPath, setPgPath] = useState('/api/admin/overview');
  const [pgBody, setPgBody] = useState('{\n  \n}');
  const [pgOutput, setPgOutput] = useState('');
  const [pgMeta, setPgMeta] = useState<{ status: number; ms: number } | null>(null);
  const [pgBusy, setPgBusy] = useState(false);
  const [pgHealth, setPgHealth] = useState<{ status?: string; dbDialect?: string; dbConnected?: boolean; dbLatencyMs?: number; uptimeSec?: number } | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'verified' | 'orgs' | 'admins'>('all');
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [editAlias, setEditAlias] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editRole, setEditRole] = useState('member');
  const [walletDelta, setWalletDelta] = useState('');
  const [walletReason, setWalletReason] = useState('');
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyBody, setNotifyBody] = useState('');

  const [orgs, setOrgs] = useState<AdminOrg[]>([]);
  const [affiliateInputs, setAffiliateInputs] = useState<Record<string, { username: string; role: string }>>({});

  const [contentSub, setContentSub] = useState<'posts' | 'comments' | 'messages'>('posts');
  const [posts, setPosts] = useState<AdminPost[]>([]);
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [auditKey, setAuditKey] = useState('');
  const [contentSearch, setContentSearch] = useState('');

  const [reports, setReports] = useState<AdminReport[]>([]);
  const [sosAlerts, setSosAlerts] = useState<AdminSos[]>([]);

  const [communities, setCommunities] = useState<AdminSpaceCommunity[]>([]);
  const [groups, setGroups] = useState<AdminSpaceGroup[]>([]);

  const [broadcastAudience, setBroadcastAudience] = useState<'all' | 'verified' | 'orgs' | 'providers'>('all');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [walletTxs, setWalletTxs] = useState<AdminWalletTx[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [purgeDays, setPurgeDays] = useState('30');

  const showToast = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    window.setTimeout(() => setToast(null), 3200);
  }, []);

  const handleLogout = useCallback(() => {
    clearAdminSnapshots();
    void adminLogout();
    setToken(null);
    setOverview(null);
  }, []);

  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => {
      void booEngine.initialize();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [token]);

  const loadAll = useCallback(async () => {
    if (!token) return;
    const cached = readAdminSnapshot();
    if (cached && !overview && users.length === 0) {
      if (cached.overview) setOverview(cached.overview);
      if (cached.users) setUsers(cached.users);
      if (cached.orgs) setOrgs(cached.orgs);
      if (cached.posts) setPosts(cached.posts);
      if (cached.comments) setComments(cached.comments);
      if (cached.reports) setReports(cached.reports);
      if (cached.sosAlerts) setSosAlerts(cached.sosAlerts);
      if (cached.communities) setCommunities(cached.communities);
      if (cached.groups) setGroups(cached.groups);
      if (cached.walletTxs) setWalletTxs(cached.walletTxs);
      if (cached.auditLogs) setAuditLogs(cached.auditLogs);
    }
    setLoading(true);
    try {
      const statsP = apiRequest<OverviewData>('/api/admin/stats').then((ov) => {
        if (ov) {
          setOverview(ov);
          writeAdminSnapshot({ overview: ov });
        }
        return ov;
      });
      const usersP = apiRequest<{ users: AdminUser[] }>('/api/admin/users?limit=150').then((uRes) => {
        const nextUsers = uRes.users || [];
        setUsers(nextUsers);
        writeAdminSnapshot({ users: nextUsers });
        return uRes;
      });

      const secondaryPromises: Promise<unknown>[] = [
        apiRequest<{ organizations: AdminOrg[] }>('/api/admin/organizations')
          .then((oRes) => {
            const next = oRes.organizations || [];
            setOrgs(next);
            writeAdminSnapshot({ orgs: next });
          })
          .catch(() => setOrgs([])),
        apiRequest<{ posts: AdminPost[] }>('/api/admin/posts?limit=80')
          .then((pRes) => {
            const next = pRes.posts || [];
            setPosts(next);
            writeAdminSnapshot({ posts: next });
          })
          .catch(() => setPosts([])),
        apiRequest<{ comments: AdminComment[] }>('/api/admin/comments?limit=80')
          .then((cRes) => {
            const next = cRes.comments || [];
            setComments(next);
            writeAdminSnapshot({ comments: next });
          })
          .catch(() => setComments([])),
        apiRequest<{ messages: AdminMessage[] }>(
          '/api/admin/messages?limit=60',
          auditKey.trim() ? { headers: { 'X-Boo-Audit-Passphrase': auditKey.trim() } } : {}
        )
          .then((mRes) => {
            setMessages(mRes.messages || []);
          })
          .catch(() => setMessages([])),
        apiRequest<{ reports: AdminReport[] }>('/api/admin/reports')
          .then((rRes) => {
            const next = rRes.reports || [];
            setReports(next);
            writeAdminSnapshot({ reports: next });
          })
          .catch(() => setReports([])),
        apiRequest<{ alerts: AdminSos[] }>('/api/admin/sos')
          .then((sRes) => {
            const next = sRes.alerts || [];
            setSosAlerts(next);
            writeAdminSnapshot({ sosAlerts: next });
          })
          .catch(() => setSosAlerts([])),
        apiRequest<{ communities: AdminSpaceCommunity[] }>('/api/admin/communities')
          .then((commRes) => {
            const next = commRes.communities || [];
            setCommunities(next);
            writeAdminSnapshot({ communities: next });
          })
          .catch(() => setCommunities([])),
        apiRequest<{ groups: AdminSpaceGroup[] }>('/api/admin/groups')
          .then((grpRes) => {
            const next = grpRes.groups || [];
            setGroups(next);
            writeAdminSnapshot({ groups: next });
          })
          .catch(() => setGroups([])),
        apiRequest<{ transactions: AdminWalletTx[] }>('/api/admin/transactions?limit=60')
          .then((wRes) => {
            const next = wRes.transactions || [];
            setWalletTxs(next);
            writeAdminSnapshot({ walletTxs: next });
          })
          .catch(() => setWalletTxs([])),
        apiRequest<{ logs: AdminAuditLog[] }>('/api/admin/audit-logs?limit=60')
          .then((aRes) => {
            const next = aRes.logs || [];
            setAuditLogs(next);
            writeAdminSnapshot({ auditLogs: next });
          })
          .catch(() => setAuditLogs([])),
      ];

      await Promise.all([statsP, usersP]);
      setLoading(false);

      void Promise.allSettled(secondaryPromises).then(() => {
        scheduleAdminCacheHousekeeping();
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load console data';
      if (
        msg.toLowerCase().includes('unauthorized') ||
        msg.toLowerCase().includes('admin') ||
        msg.toLowerCase().includes('session') ||
        msg.toLowerCase().includes('expired')
      ) {
        handleLogout();
        showToast(msg, true);
      } else {
        showToast(msg, true);
      }
      setLoading(false);
    }
  }, [token, auditKey, handleLogout, showToast, overview, users.length]);

  useEffect(() => {
    if (token) void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, auditKey]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSigningIn(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Sign-in failed');
      if (data.user?.role !== 'admin' && !data.user?.is_admin) {
        throw new Error('This account does not have Boo staff operations access.');
      }
      setAdminToken(data.token);
      setToken(data.token);
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSigningIn(false);
    }
  };

  const [wasmUserOrder, setWasmUserOrder] = useState<number[] | null>(null);
  const [wasmPostOrder, setWasmPostOrder] = useState<number[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const q = userQuery.trim();
    if (!q || q.length < 2 || users.length < 2500 || /[@.]/.test(q)) {
      setWasmUserOrder(null);
      return;
    }
    const docs = users.map(
      (u) => `${u.display_alias || ''} ${u.username || ''} ${u.email || ''} ${u.city || ''}`
    );
    void booEngine
      .searchDocuments(q, docs)
      .then((matches) => {
        if (!cancelled) setWasmUserOrder(matches.map((m) => m.index));
      })
      .catch(() => {
        if (!cancelled) setWasmUserOrder(null);
      });
    return () => {
      cancelled = true;
    };
  }, [users, userQuery]);

  useEffect(() => {
    let cancelled = false;
    const q = contentSearch.trim();
    if (!q || q.length < 2 || posts.length < 2500) {
      setWasmPostOrder(null);
      return;
    }
    const docs = posts.map(
      (p) => `${p.content || ''} ${p.author_username || ''} ${p.author_alias || ''}`
    );
    void booEngine
      .searchDocuments(q, docs)
      .then((matches) => {
        if (!cancelled) setWasmPostOrder(matches.map((m) => m.index));
      })
      .catch(() => {
        if (!cancelled) setWasmPostOrder(null);
      });
    return () => {
      cancelled = true;
    };
  }, [posts, contentSearch]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    const matchesFilter = (u: AdminUser) => {
      if (userFilter === 'verified' && u.kyc_status !== 'VERIFIED') return false;
      if (userFilter === 'orgs' && !u.is_organization) return false;
      if (userFilter === 'admins' && u.role !== 'admin') return false;
      return true;
    };
    if (q && wasmUserOrder) {
      return wasmUserOrder.map((idx) => users[idx]).filter((u): u is AdminUser => Boolean(u) && matchesFilter(u));
    }
    return users.filter((u) => {
      if (!matchesFilter(u)) return false;
      if (!q) return true;
      return (
        u.display_alias?.toLowerCase().includes(q) ||
        u.username?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.city?.toLowerCase().includes(q)
      );
    });
  }, [users, userQuery, userFilter, wasmUserOrder]);

  const filteredPosts = useMemo(() => {
    const q = contentSearch.trim().toLowerCase();
    if (!q) return posts;
    if (wasmPostOrder) {
      return wasmPostOrder.map((idx) => posts[idx]).filter((p): p is AdminPost => Boolean(p));
    }
    return posts.filter(
      (p) =>
        p.content?.toLowerCase().includes(q) ||
        p.author_username?.toLowerCase().includes(q) ||
        p.author_alias?.toLowerCase().includes(q)
    );
  }, [posts, contentSearch, wasmPostOrder]);

  const openUserDrawer = (u: AdminUser) => {
    setSelectedUser(u);
    setEditAlias(u.display_alias || '');
    setEditCity(u.city || '');
    setEditRole(u.role || 'member');
    setWalletDelta('');
    setWalletReason('');
    setNotifyTitle('');
    setNotifyBody('');
  };

  if (booting) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20,
          background: 'var(--bg)',
          color: 'var(--muted)',
          fontSize: 13.5,
          fontWeight: 600,
        }}
      >
        Restoring staff session…
      </div>
    );
  }

  // Staff Sign-In Gate (clean Boo branding, zero phishing heuristics)
  if (!token) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20,
          background: 'var(--bg)',
        }}
      >
        <div className="ops-card" style={{ width: '100%', maxWidth: 400, padding: 26 }}>
          <div className="row-between" style={{ marginBottom: 18 }}>
            <div className="row" style={{ gap: 10 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  background: 'var(--emerald-soft)',
                  color: 'var(--emerald)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ShieldCheck size={20} />
              </div>
              <div>
                <div style={{ fontSize: 17, fontWeight: 800 }}>Boo Operations</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>Internal Staff Console</div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Toggle theme"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          </div>

          <form onSubmit={handleSignIn} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 5 }}>
                Staff Email
              </label>
              <input
                type="email"
                required
                autoComplete="username"
                className="input input-inset"
                placeholder="staff@boo.ng"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 5 }}>
                Access Key
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                className="input input-inset"
                placeholder="Enter staff password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            {authError && (
              <div className="badge badge-danger" style={{ padding: '8px 12px', borderRadius: 10, fontSize: 12.5 }}>
                {authError}
              </div>
            )}

            <button type="submit" disabled={signingIn} className="btn btn-emerald" style={{ height: 42, marginTop: 4 }}>
              {signingIn ? 'Verifying…' : 'Open Operations Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const s = overview?.stats;
  const trendList = overview?.trends || [];
  const maxTrend = Math.max(1, ...trendList.map((t) => Math.max(t.users, t.posts)));
  const activeTrendIdx = hoveredTrendIdx !== null && trendList[hoveredTrendIdx] ? hoveredTrendIdx : Math.max(0, trendList.length - 1);
  const activeTrend = trendList[activeTrendIdx];

  const navPlatform = [
    { id: 'overview' as const, label: 'Dashboard', icon: BarChart3, count: null },
    { id: 'users' as const, label: 'Users', icon: Users, count: users.length },
    { id: 'orgs' as const, label: 'Organizations', icon: Building2, count: orgs.length },
    { id: 'content' as const, label: 'Content', icon: FileText, count: null },
    { id: 'safety' as const, label: 'Safety', icon: ShieldAlert, count: sosAlerts.filter((a) => a.status === 'ACTIVE').length + reports.length },
    { id: 'spaces' as const, label: 'Spaces', icon: MessageSquare, count: null },
  ];
  const navSystem = [
    { id: 'tools' as const, label: 'Tools & Logs', icon: Wrench, count: null },
    { id: 'playground' as const, label: 'Playground', icon: Terminal, count: null },
  ];

  const tabHeading =
    tab === 'overview'
      ? 'Dashboard'
      : [...navPlatform, ...navSystem].find((n) => n.id === tab)?.label || 'Operations';

  // Interactive SVG area chart points for 7-day trend
  const chartW = 640;
  const chartH = 160;
  const ptsPosts = trendList.map((t, idx) => {
    const x = trendList.length > 1 ? 24 + (idx / (trendList.length - 1)) * (chartW - 48) : chartW / 2;
    const y = chartH - 22 - Math.round((t.posts / maxTrend) * (chartH - 42));
    return { x, y, t, idx };
  });
  const linePath = ptsPosts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = ptsPosts.length
    ? `${linePath} L ${ptsPosts[ptsPosts.length - 1].x.toFixed(1)} ${(chartH - 16).toFixed(1)} L ${ptsPosts[0].x.toFixed(1)} ${(chartH - 16).toFixed(1)} Z`
    : '';

  return (
    <div className="ops-layout">
      {/* Desktop Left Sidebar */}
      <aside className="ops-sidebar">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="row-between" style={{ padding: '4px 6px' }}>
            <div className="row" style={{ gap: 9 }}>
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  background: 'var(--emerald-soft)',
                  color: 'var(--emerald)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ShieldCheck size={16} />
              </div>
              <span style={{ fontWeight: 800, fontSize: 15, letterSpacing: '-0.02em' }}>BOO</span>
              <span className="badge badge-ok" style={{ fontSize: 10 }}>Ops</span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              style={{ width: 28, height: 28, padding: 0 }}
              title={theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            </button>
          </div>

          <button type="button" className="ops-search-trigger" onClick={() => setCmdOpen(true)}>
            <span className="row" style={{ gap: 7 }}>
              <Search size={13} />
              <span>Search…</span>
            </span>
            <span className="ops-kbd">⌘K</span>
          </button>

          <div>
            <div className="ops-nav-section">Platform</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {navPlatform.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`ops-side-item ${tab === item.id ? 'active' : ''}`}
                    onClick={() => setTab(item.id)}
                  >
                    <span className="row" style={{ gap: 9 }}>
                      <Icon size={15} style={{ color: tab === item.id ? 'var(--emerald)' : undefined }} />
                      <span>{item.label}</span>
                    </span>
                    {item.count !== null && (
                      <span className="tabular" style={{ fontSize: 11, color: 'var(--muted)' }}>{item.count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="ops-nav-section">System</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {navSystem.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`ops-side-item ${tab === item.id ? 'active' : ''}`}
                    onClick={() => setTab(item.id)}
                  >
                    <span className="row" style={{ gap: 9 }}>
                      <Icon size={15} style={{ color: tab === item.id ? 'var(--emerald)' : undefined }} />
                      <span>{item.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="ops-changelog">
            <div className="row" style={{ gap: 6, fontWeight: 700, marginBottom: 6, color: 'var(--text)' }}>
              <Sparkles size={13} style={{ color: 'var(--emerald)' }} />
              <span>What&apos;s new?</span>
            </div>
            <ul style={{ margin: 0, paddingLeft: 16, color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
              <li>Dynamic OG link previews</li>
              <li>Rust FYP + Postgres indexes</li>
              <li>Instant profile feed sync</li>
            </ul>
          </div>

          <div
            className="ops-card-inset row-between"
            style={{ padding: '9px 10px', borderRadius: 11 }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Boo Ops Console
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                {overview?.system?.dbEngine || 'postgres'} · {overview?.system?.rssMb || 0} MB
              </div>
            </div>
            <button type="button" className="btn btn-sm btn-danger" style={{ height: 28, padding: '0 8px' }} title="Sign out" onClick={handleLogout}>
              <LogOut size={13} />
            </button>
          </div>
        </div>
      </aside>

      <div className="ops-main-wrap">
        <div className="ops-shell">
          {/* Top Bar */}
          <header className="ops-topbar">
            <div>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.2 }}>{tabHeading}</div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                {overview?.system
                  ? `${overview.system.dbEngine || 'Database'} · Up ${Math.floor((overview.system.uptimeSec || 0) / 60)}m · ${overview.system.rssMb || 0} MB`
                  : 'Connected to Boo API'}
              </div>
            </div>

            <div className="row">
              <button type="button" className="btn btn-sm" onClick={() => setCmdOpen(true)}>
                <Search size={13} />
                <span>Jump</span>
                <span className="ops-kbd">⌘K</span>
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}>
                {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
                <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>
              <button type="button" className="btn btn-sm" disabled={loading} onClick={() => void loadAll()}>
                <RefreshCw size={14} />
                <span>{loading ? 'Syncing…' : 'Refresh'}</span>
              </button>
              <button type="button" className="btn btn-sm btn-danger" onClick={handleLogout}>
                <LogOut size={14} />
                <span>Sign out</span>
              </button>
            </div>
          </header>

          {/* Mobile Navigation Pills */}
          <nav className="ops-tabs" aria-label="Operations sections">
            {[...navPlatform, ...navSystem].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`ops-tab ${tab === item.id ? 'active' : ''}`}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={14} />
                  <span>{item.count !== null ? `${item.label} (${item.count})` : item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* OVERVIEW TAB */}
          {tab === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Top 3-Column KPI Row */}
              <div className="kpi-grid">
                <div className="ops-card">
                  <div className="row-between">
                    <span style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600 }}>Total Members</span>
                    <span className="badge badge-ok">+{s?.newUsers24h ?? 0} today</span>
                  </div>
                  <div className="row" style={{ alignItems: 'baseline', gap: 10, marginTop: 10 }}>
                    <span className="tabular" style={{ fontSize: 28, fontWeight: 800 }}>{s?.totalUsers ?? 0}</span>
                    <span style={{ fontSize: 12, color: 'var(--emerald)', fontWeight: 600 }}>
                      +{s?.newUsers7d ?? 0} vs last week
                    </span>
                  </div>
                </div>

                <div className="ops-card">
                  <div className="row-between">
                    <span style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600 }}>Verified KYC Rate</span>
                    <span className="badge badge-ok">
                      {s?.totalUsers ? Math.round(((s.verifiedUsers || 0) / s.totalUsers) * 100) : 0}%
                    </span>
                  </div>
                  <div className="row" style={{ alignItems: 'baseline', gap: 10, marginTop: 10 }}>
                    <span className="tabular" style={{ fontSize: 28, fontWeight: 800 }}>{s?.verifiedUsers ?? 0}</span>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                      {s?.activeUsers ?? 0} active 24h · {s?.verifiedOrgs ?? 0} orgs
                    </span>
                  </div>
                </div>

                <div className="ops-card">
                  <div className="row-between">
                    <span style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600 }}>Wallet &amp; Escrow Float</span>
                    <span className={`badge ${(s?.activeSos ?? 0) > 0 ? 'badge-danger' : 'badge-ok'}`}>
                      {(s?.activeSos ?? 0) > 0 ? `${s?.activeSos} SOS` : 'Healthy'}
                    </span>
                  </div>
                  <div className="row" style={{ alignItems: 'baseline', gap: 10, marginTop: 10 }}>
                    <span className="tabular" style={{ fontSize: 28, fontWeight: 800 }}>{formatNgn(s?.walletAvailableNgn ?? 0)}</span>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{formatNgn(s?.walletPendingNgn ?? 0)} escrow</span>
                  </div>
                </div>
              </div>

              {/* Interactive Area Chart Card */}
              <div className="ops-card">
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600 }}>Posts &amp; Activity over time</div>
                    <div className="tabular" style={{ fontSize: 26, fontWeight: 800, marginTop: 2 }}>
                      {s?.totalPosts ?? 0} <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>posts · {s?.totalComments ?? 0} replies</span>
                    </div>
                  </div>
                  <span className="badge badge-ok">+{s?.posts24h ?? 0} posts today</span>
                </div>

                {ptsPosts.length > 0 ? (
                  <div style={{ position: 'relative', width: '100%', overflow: 'hidden' }}>
                    <svg
                      viewBox={`0 0 ${chartW} ${chartH}`}
                      style={{ width: '100%', height: 185, display: 'block', overflow: 'visible' }}
                      onMouseLeave={() => setHoveredTrendIdx(null)}
                    >
                      <defs>
                        <linearGradient id="booOpsArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
                          <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>
                      {[0.25, 0.5, 0.75].map((ratio) => (
                        <line
                          key={ratio}
                          x1={20}
                          x2={chartW - 20}
                          y1={16 + (chartH - 32) * ratio}
                          y2={16 + (chartH - 32) * ratio}
                          stroke="var(--border)"
                          strokeDasharray="3 3"
                        />
                      ))}
                      {areaPath && <path d={areaPath} fill="url(#booOpsArea)" />}
                      {linePath && <path d={linePath} fill="none" stroke="var(--emerald)" strokeWidth="2.2" />}
                      {ptsPosts[activeTrendIdx] && (
                        <>
                          <line
                            x1={ptsPosts[activeTrendIdx].x}
                            x2={ptsPosts[activeTrendIdx].x}
                            y1={14}
                            y2={chartH - 16}
                            stroke="var(--border-strong)"
                          />
                          <circle
                            cx={ptsPosts[activeTrendIdx].x}
                            cy={ptsPosts[activeTrendIdx].y}
                            r={5}
                            fill="#ffffff"
                            stroke="var(--emerald)"
                            strokeWidth={2.5}
                          />
                        </>
                      )}
                      {ptsPosts.map((p) => (
                        <rect
                          key={p.t.day}
                          x={p.x - 36}
                          y={0}
                          width={72}
                          height={chartH}
                          fill="transparent"
                          style={{ cursor: 'crosshair' }}
                          onMouseEnter={() => setHoveredTrendIdx(p.idx)}
                        />
                      ))}
                    </svg>
                    {activeTrend && (
                      <div className="row-between" style={{ marginTop: 4, flexWrap: 'wrap' }}>
                        <div className="row" style={{ gap: 10 }}>
                          {trendList.map((t, i) => (
                            <button
                              key={t.day}
                              type="button"
                              onClick={() => setHoveredTrendIdx(i)}
                              style={{
                                border: 'none',
                                borderRadius: 999,
                                padding: '3px 10px',
                                fontSize: 11.5,
                                fontWeight: i === activeTrendIdx ? 700 : 500,
                                background: i === activeTrendIdx ? 'var(--text)' : 'transparent',
                                color: i === activeTrendIdx ? 'var(--bg)' : 'var(--muted)',
                                cursor: 'pointer',
                              }}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          <strong style={{ color: 'var(--text)' }}>{activeTrend.label}:</strong> {activeTrend.posts} posts · {activeTrend.users} users
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: 'var(--muted)', padding: '20px 0' }}>No trend points yet.</div>
                )}
              </div>

              {/* 2-Column Split Row: Operations Management + Growth Bars */}
              <div className="ops-split-grid">
                <div className="ops-card">
                  <div style={{ fontSize: 14, fontWeight: 700 }}>Operations Management</div>
                  <div className="ops-mgmt-tabs">
                    {(
                      [
                        { id: 'status', label: 'Status' },
                        { id: 'verification', label: 'Verification' },
                        { id: 'safety', label: 'Safety' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`ops-mgmt-tab ${mgmtTab === m.id ? 'active' : ''}`}
                        onClick={() => setMgmtTab(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {mgmtTab === 'status' && (
                    <div className="kpi-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Direct Messages</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{s?.totalMessages ?? 0}</div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Group Messages</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{s?.totalGroupMessages ?? 0}</div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Active (24h)</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{s?.activeUsers ?? 0}</div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Subscriptions</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{s?.totalSubscriptions ?? 0}</div>
                      </div>
                    </div>
                  )}

                  {mgmtTab === 'verification' && (
                    <div className="kpi-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Verified Users</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{s?.verifiedUsers ?? 0}</div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Verified Orgs</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{s?.verifiedOrgs ?? 0}</div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Pending Orgs</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: (s?.pendingOrgs ?? 0) > 0 ? 'var(--warn)' : undefined }}>
                          {s?.pendingOrgs ?? 0}
                        </div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Affiliates</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{s?.totalAffiliates ?? 0}</div>
                      </div>
                    </div>
                  )}

                  {mgmtTab === 'safety' && (
                    <div className="kpi-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Active SOS</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: (s?.activeSos ?? 0) > 0 ? 'var(--danger)' : undefined }}>
                          {s?.activeSos ?? 0}
                        </div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Content Reports</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{s?.totalReports ?? 0}</div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Communities</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{communities.length}</div>
                      </div>
                      <div className="ops-card-inset">
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Group Chats</div>
                        <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{groups.length}</div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 7-Day Comparative Bars + Quick Actions */}
                <div className="ops-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14 }}>
                  <div>
                    <div className="row-between" style={{ marginBottom: 10 }}>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>7-Day Growth Breakdown</div>
                      <div className="row" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                        <span style={{ color: 'var(--emerald)', fontWeight: 700 }}>■ Users</span>
                        <span>■ Posts</span>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 8, alignItems: 'end', height: 112 }}>
                      {trendList.map((t) => (
                        <div key={t.day} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 84 }}>
                            <div
                              title={`${t.users} new users`}
                              style={{
                                width: 8,
                                height: Math.max(6, Math.round((t.users / maxTrend) * 80)),
                                borderRadius: 4,
                                background: 'var(--emerald)',
                              }}
                            />
                            <div
                              title={`${t.posts} new posts`}
                              style={{
                                width: 8,
                                height: Math.max(6, Math.round((t.posts / maxTrend) * 80)),
                                borderRadius: 4,
                                background: 'var(--muted)',
                                opacity: 0.45,
                              }}
                            />
                          </div>
                          <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>{t.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="row" style={{ flexWrap: 'wrap', paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <button type="button" className="btn btn-sm" onClick={() => downloadCsv('boo_users.csv', users as unknown as Array<Record<string, unknown>>)}>
                      <Download size={13} /> Users CSV
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => downloadCsv('boo_posts.csv', posts as unknown as Array<Record<string, unknown>>)}>
                      <Download size={13} /> Posts CSV
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setTab('tools')}>
                      <Bell size={13} /> Broadcast
                    </button>
                    <button type="button" className="btn btn-sm btn-emerald" onClick={() => setTab('orgs')}>
                      <Building2 size={13} /> Orgs ({s?.pendingOrgs ?? 0})
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

      {/* USERS TAB */}
      {tab === 'users' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
              <Search size={15} style={{ position: 'absolute', left: 13, top: 12, color: 'var(--muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 36 }}
                placeholder="Search members by name, @username, email, or city…"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
              />
            </div>
            {(['all', 'verified', 'orgs', 'admins'] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`btn btn-sm ${userFilter === f ? 'btn-primary' : ''}`}
                onClick={() => setUserFilter(f)}
              >
                {f === 'all' ? 'All' : f === 'verified' ? 'Verified' : f === 'orgs' ? 'Orgs' : 'Staff'}
              </button>
            ))}
          </div>

          <div className="ops-list">
            {filteredUsers.map((u) => (
              <div key={u.id} className="ops-row">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14.5 }}>{u.display_alias}</strong>
                    <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>@{u.username}</span>
                    {u.kyc_status === 'VERIFIED' && <span className="badge badge-ok">Verified</span>}
                    {u.org_verified ? <OrgBadge size={14} /> : null}
                    {u.role === 'admin' && <span className="badge badge-warn">Staff</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                    {u.email} · {u.city || 'No city'} · {formatNgn(u.available_balance_ngn)} · {u.posts_count} posts · {u.followers_count} followers
                  </div>
                </div>
                <div className="row">
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => openUserDrawer(u)}>
                    Manage
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ORGS TAB */}
      {tab === 'orgs' && (
        <div className="ops-list">
          {orgs.length === 0 ? (
            <div className="ops-card" style={{ textAlign: 'center', color: 'var(--muted)' }}>No organizations registered yet.</div>
          ) : (
            orgs.map((o) => {
              const affInput = affiliateInputs[o.id] || { username: '', role: 'Member' };
              return (
                <div key={o.id} className="ops-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="row-between" style={{ flexWrap: 'wrap' }}>
                    <div>
                      <div className="row" style={{ gap: 6 }}>
                        <strong style={{ fontSize: 15 }}>{o.org_name || o.display_alias}</strong>
                        {o.org_verified && <OrgBadge size={15} />}
                        <span
                          className={`badge ${
                            o.org_status === 'APPROVED'
                              ? 'badge-ok'
                              : o.org_status === 'PENDING'
                                ? 'badge-warn'
                                : 'badge-muted'
                          }`}
                        >
                          {o.org_status}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>
                        @{o.username} · {o.email} · Reg: {o.org_registration_number || '—'} · {o.affiliates_count} affiliates
                      </div>
                    </div>
                    <div className="row">
                      {o.org_status !== 'APPROVED' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-emerald"
                          onClick={async () => {
                            await apiRequest(`/api/admin/organizations/${o.id}/review`, { method: 'POST', body: { decision: 'APPROVE' } });
                            showToast('Organization approved');
                            void loadAll();
                          }}
                        >
                          <Check size={13} /> Approve
                        </button>
                      )}
                      {o.org_status === 'APPROVED' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={async () => {
                            await apiRequest(`/api/admin/organizations/${o.id}/review`, { method: 'POST', body: { decision: 'REVOKE' } });
                            showToast('Organization revoked');
                            void loadAll();
                          }}
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Add Affiliate inline */}
                  <div className="ops-card-inset">
                    <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Affiliates ({o.affiliates?.length || o.affiliates_count})</div>
                    <div className="row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                      <input
                        className="input"
                        style={{ flex: 1, minWidth: 140, height: 34 }}
                        placeholder="@username to affiliate"
                        value={affInput.username}
                        onChange={(e) =>
                          setAffiliateInputs((prev) => ({ ...prev, [o.id]: { ...affInput, username: e.target.value } }))
                        }
                      />
                      <input
                        className="input"
                        style={{ width: 140, height: 34 }}
                        placeholder="Role title"
                        value={affInput.role}
                        onChange={(e) =>
                          setAffiliateInputs((prev) => ({ ...prev, [o.id]: { ...affInput, role: e.target.value } }))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={async () => {
                          if (!affInput.username.trim()) return;
                          try {
                            await apiRequest(`/api/admin/organizations/${o.id}/affiliates`, {
                              method: 'POST',
                              body: { username: affInput.username.trim().replace(/^@/, ''), roleTitle: affInput.role.trim() || 'Member' },
                            });
                            setAffiliateInputs((prev) => ({ ...prev, [o.id]: { username: '', role: 'Member' } }));
                            showToast('Affiliate added');
                            void loadAll();
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : 'Failed', true);
                          }
                        }}
                      >
                        Add Affiliate
                      </button>
                    </div>
                    {(o.affiliates || []).map((aff) => (
                      <div key={aff.user_id} className="row-between" style={{ padding: '6px 0', fontSize: 12.5 }}>
                        <span>
                          <strong>{aff.display_alias}</strong> @{aff.username} · {aff.role_title || 'Member'}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={async () => {
                            await apiRequest(`/api/admin/organizations/${o.id}/affiliates/${aff.user_id}`, { method: 'DELETE' });
                            showToast('Affiliate removed');
                            void loadAll();
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* CONTENT TAB */}
      {tab === 'content' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div className="row">
              {(['posts', 'comments', 'messages'] as const).map((sub) => (
                <button
                  key={sub}
                  type="button"
                  className={`btn btn-sm ${contentSub === sub ? 'btn-primary' : ''}`}
                  onClick={() => setContentSub(sub)}
                >
                  {sub === 'posts' ? `Posts (${posts.length})` : sub === 'comments' ? `Comments (${comments.length})` : `DMs (${messages.length})`}
                </button>
              ))}
            </div>
            {contentSub === 'messages' ? (
              <div className="row">
                <input
                  type="text"
                  autoComplete="off"
                  className="input"
                  style={{ width: 220, height: 34 }}
                  placeholder="Audit decryption key…"
                  value={auditKey}
                  onChange={(e) => setAuditKey(e.target.value)}
                />
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void loadAll()}>
                  <KeyRound size={13} /> Unlock
                </button>
              </div>
            ) : (
              <input
                className="input"
                style={{ width: 260, height: 34 }}
                placeholder="Filter content…"
                value={contentSearch}
                onChange={(e) => setContentSearch(e.target.value)}
              />
            )}
          </div>

          {contentSub === 'posts' && (
            <div className="ops-list">
              {filteredPosts.map((p) => (
                <div key={p.id} className="ops-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <strong style={{ fontSize: 13.5 }}>{p.author_alias}</strong>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>@{p.author_username} · {formatRelativeTime(p.created_at)}</span>
                      {p.subscribers_only ? <span className="badge badge-warn">Subscribers</span> : null}
                    </div>
                    <div style={{ fontSize: 13.5, marginTop: 4, lineHeight: 1.4 }}>{p.content || '[Media post]'}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
                      {p.likes_count} likes · {p.comments_count} replies · {p.views_count} views
                    </div>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={async () => {
                        await apiRequest(`/api/admin/posts/${p.id}`, { method: 'PATCH', body: { subscribers_only: !p.subscribers_only } });
                        showToast(p.subscribers_only ? 'Post unlocked' : 'Post locked');
                        void loadAll();
                      }}
                    >
                      {p.subscribers_only ? <Unlock size={13} /> : <Lock size={13} />}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={async () => {
                        await apiRequest(`/api/admin/posts/${p.id}`, { method: 'DELETE' });
                        showToast('Post deleted');
                        void loadAll();
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {contentSub === 'comments' && (
            <div className="ops-list">
              {comments.map((c) => (
                <div key={c.id} className="ops-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      <strong style={{ color: 'var(--text)' }}>{c.author_alias}</strong> @{c.author_username} · {formatRelativeTime(c.created_at)}
                    </div>
                    <div style={{ fontSize: 13.5, marginTop: 3 }}>{c.content}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await apiRequest(`/api/admin/comments/${c.id}`, { method: 'DELETE' });
                      showToast('Comment removed');
                      void loadAll();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {contentSub === 'messages' && (
            <div className="ops-list">
              {messages.map((m) => (
                <div key={m.id} className="ops-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      @{m.sender_username} → @{m.recipient_username} · {formatRelativeTime(m.created_at)}
                    </div>
                    <div style={{ fontSize: 13, marginTop: 3, wordBreak: 'break-word' }}>
                      {m.decrypted_body ?? `[Encrypted ${m.media_type}]`}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await apiRequest(`/api/admin/messages/${m.id}`, { method: 'DELETE' });
                      showToast('Message deleted');
                      void loadAll();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SAFETY TAB */}
      {tab === 'safety' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="ops-card">
            <div className="row" style={{ gap: 6, fontWeight: 700, marginBottom: 10 }}>
              <AlertTriangle size={16} style={{ color: 'var(--danger)' }} />
              <span>SOS Alerts ({sosAlerts.length})</span>
            </div>
            {sosAlerts.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>No SOS alerts logged.</div>
            ) : (
              <div className="ops-list">
                {sosAlerts.map((a) => (
                  <div key={a.id} className="ops-card-inset row-between">
                    <div>
                      <div className="row" style={{ gap: 6 }}>
                        <strong>{a.user_alias}</strong>
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>@{a.user_username}</span>
                        <span className={`badge ${a.status === 'ACTIVE' ? 'badge-danger' : 'badge-ok'}`}>{a.status}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                        {a.trigger_type} · {formatRelativeTime(a.created_at)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={async () => {
                        const next = a.status === 'ACTIVE' ? 'RESOLVED' : 'ACTIVE';
                        await apiRequest(`/api/admin/sos/${a.id}/resolve`, { method: 'POST', body: { status: next } });
                        showToast(`SOS marked ${next}`);
                        void loadAll();
                      }}
                    >
                      {a.status === 'ACTIVE' ? 'Resolve' : 'Reopen'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="ops-card">
            <div style={{ fontWeight: 700, marginBottom: 10 }}>User Reports ({reports.length})</div>
            {reports.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>No open reports.</div>
            ) : (
              <div className="ops-list">
                {reports.map((r) => (
                  <div key={r.id} className="ops-card-inset row-between">
                    <div>
                      <div style={{ fontSize: 13 }}>
                        <strong>@{r.reporter_username}</strong> reported <strong>@{r.reported_username}</strong> · <span className="badge badge-warn">{r.reason}</span>
                      </div>
                      {r.details && <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3 }}>{r.details}</div>}
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={async () => {
                        await apiRequest(`/api/admin/reports/${r.id}`, { method: 'DELETE' });
                        showToast('Report dismissed');
                        void loadAll();
                      }}
                    >
                      Dismiss
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SPACES TAB */}
      {tab === 'spaces' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
          <div className="ops-card">
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Communities ({communities.length})</div>
            <div className="ops-list">
              {communities.map((c) => (
                <div key={c.id} className="ops-card-inset row-between">
                  <div>
                    <strong style={{ fontSize: 13.5 }}>{c.name}</strong>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>/{c.slug} · {c.members_count} members · {c.posts_count} posts</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await apiRequest(`/api/admin/communities/${c.id}`, { method: 'DELETE' });
                      showToast('Community deleted');
                      void loadAll();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="ops-card">
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Group Chats ({groups.length})</div>
            <div className="ops-list">
              {groups.map((g) => (
                <div key={g.id} className="ops-card-inset row-between">
                  <div>
                    <strong style={{ fontSize: 13.5 }}>{g.name}</strong>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{g.members_count} members · {g.messages_count} messages</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await apiRequest(`/api/admin/groups/${g.id}`, { method: 'DELETE' });
                      showToast('Group deleted');
                      void loadAll();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TOOLS & LOGS TAB */}
      {tab === 'tools' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="ops-card">
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Platform Broadcast Notification</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {(['all', 'verified', 'orgs', 'providers'] as const).map((aud) => (
                  <button
                    key={aud}
                    type="button"
                    className={`btn btn-sm ${broadcastAudience === aud ? 'btn-primary' : ''}`}
                    onClick={() => setBroadcastAudience(aud)}
                  >
                    {aud.toUpperCase()}
                  </button>
                ))}
              </div>
              <input
                className="input input-inset"
                placeholder="Announcement title"
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
              />
              <textarea
                className="textarea input-inset"
                placeholder="Write announcement message…"
                value={broadcastBody}
                onChange={(e) => setBroadcastBody(e.target.value)}
              />
              <div>
                <button
                  type="button"
                  className="btn btn-emerald"
                  onClick={async () => {
                    if (!broadcastTitle.trim() || !broadcastBody.trim()) return;
                    const res = await apiRequest<{ sent: number }>('/api/admin/broadcast', {
                      method: 'POST',
                      body: { audience: broadcastAudience, title: broadcastTitle.trim(), body: broadcastBody.trim() },
                    });
                    setBroadcastTitle('');
                    setBroadcastBody('');
                    showToast(`Broadcast sent to ${res.sent} members`);
                  }}
                >
                  <Send size={14} /> Send Broadcast
                </button>
              </div>
            </div>
          </div>

          <div className="ops-card row-between" style={{ flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 700 }}>Purge Read Notifications</div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Clean up old read notifications to keep the database lean.</div>
            </div>
            <div className="row">
              <input
                type="number"
                className="input input-inset"
                style={{ width: 84, height: 34 }}
                value={purgeDays}
                onChange={(e) => setPurgeDays(e.target.value)}
              />
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>days</span>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={async () => {
                  const res = await apiRequest<{ purged: number }>('/api/admin/maintenance/purge-notifications', {
                    method: 'POST',
                    body: { olderThanDays: Number(purgeDays) || 30 },
                  });
                  showToast(`Purged ${res.purged} old notifications`);
                }}
              >
                Purge
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            <div className="ops-card">
              <div className="row" style={{ gap: 6, fontWeight: 700, marginBottom: 10 }}>
                <Wallet size={15} /> Recent Wallet Ledger ({walletTxs.length})
              </div>
              <div className="ops-list">
                {walletTxs.slice(0, 15).map((tx) => (
                  <div key={tx.id} className="ops-card-inset row-between" style={{ fontSize: 12.5 }}>
                    <div>
                      <strong>@{tx.user_username}</strong> · {tx.type}
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{tx.description}</div>
                    </div>
                    <strong className="tabular">{formatNgn(tx.amount_ngn)}</strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="ops-card">
              <div style={{ fontWeight: 700, marginBottom: 10 }}>Audit Trail ({auditLogs.length})</div>
              <div className="ops-list">
                {auditLogs.slice(0, 15).map((log) => (
                  <div key={log.id} className="ops-card-inset" style={{ fontSize: 12.5 }}>
                    <div>
                      <strong>{log.action}</strong> · {log.resource_type}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {log.actor_email || 'staff'} · {formatRelativeTime(log.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* OPS PLAYGROUND TAB */}
      {tab === 'playground' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="ops-card">
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div className="row" style={{ gap: 8, fontWeight: 800, fontSize: 15.5 }}>
                  <Zap size={16} style={{ color: 'var(--emerald)' }} />
                  <span>Live System &amp; Database Probe</span>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>
                  Inspect Railway API health, Postgres connection latency, and runtime uptime in real time.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-emerald btn-sm"
                onClick={async () => {
                  try {
                    const res = await fetch(`${API_BASE_URL}/api/health`);
                    const json = await res.json();
                    setPgHealth(json);
                    showToast(`Health: ${json.status} (${json.dbDialect}, ${json.dbLatencyMs}ms)`);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Health probe failed', true);
                  }
                }}
              >
                <Activity size={13} /> Run Health Probe
              </button>
            </div>
            {pgHealth && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginTop: 12 }}>
                <div className="ops-card-inset">
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>Status</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: pgHealth.status === 'ok' ? 'var(--emerald)' : '#F59E0B', marginTop: 3 }}>
                    {String(pgHealth.status || 'unknown').toUpperCase()}
                  </div>
                </div>
                <div className="ops-card-inset">
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>Database</div>
                  <div style={{ fontSize: 15, fontWeight: 800, marginTop: 3 }}>
                    {pgHealth.dbDialect || 'postgres'} · {pgHealth.dbConnected ? 'Connected' : 'Down'}
                  </div>
                </div>
                <div className="ops-card-inset">
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>DB Latency</div>
                  <div className="tabular" style={{ fontSize: 15, fontWeight: 800, marginTop: 3 }}>
                    {pgHealth.dbLatencyMs ?? '—'} ms
                  </div>
                </div>
                <div className="ops-card-inset">
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>Uptime</div>
                  <div className="tabular" style={{ fontSize: 15, fontWeight: 800, marginTop: 3 }}>
                    {Math.floor((pgHealth.uptimeSec || 0) / 60)}m {(pgHealth.uptimeSec || 0) % 60}s
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="ops-card">
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div className="row" style={{ gap: 8 }}>
                <Terminal size={16} style={{ color: 'var(--emerald)' }} />
                <span style={{ fontWeight: 800, fontSize: 15.5 }}>Admin API Playground</span>
                {pgMeta && (
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: pgMeta.status >= 200 && pgMeta.status < 300 ? 'var(--emerald-soft)' : 'rgba(217,45,32,0.12)',
                      color: pgMeta.status >= 200 && pgMeta.status < 300 ? 'var(--emerald)' : '#D92D20',
                    }}
                  >
                    HTTP {pgMeta.status} · {pgMeta.ms}ms
                  </span>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const cmd = `curl -X ${pgMethod} "${API_BASE_URL}${pgPath}" -H "Authorization: Bearer ${getAdminToken() || 'ADMIN_TOKEN'}"${pgMethod === 'POST' || pgMethod === 'PATCH' ? ` -H "Content-Type: application/json" -d '${pgBody.replace(/\n/g, ' ')}'` : ''}`;
                  navigator.clipboard?.writeText(cmd).catch(() => {});
                  showToast('Copied cURL command');
                }}
              >
                <Copy size={12} /> Copy cURL
              </button>
            </div>

            <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {[
                { label: 'Health', method: 'GET' as const, path: '/api/health' },
                { label: 'Overview', method: 'GET' as const, path: '/api/admin/overview' },
                { label: 'Users', method: 'GET' as const, path: '/api/admin/users' },
                { label: 'Orgs', method: 'GET' as const, path: '/api/admin/orgs' },
                { label: 'SOS Alerts', method: 'GET' as const, path: '/api/admin/sos' },
                { label: 'Audit Logs', method: 'GET' as const, path: '/api/admin/audit-logs' },
                { label: 'Wallet Ledger', method: 'GET' as const, path: '/api/admin/wallet-transactions' },
              ].map((preset) => (
                <button
                  key={preset.path}
                  type="button"
                  className={`btn btn-sm ${pgPath === preset.path ? 'btn-primary' : ''}`}
                  onClick={() => {
                    setPgMethod(preset.method);
                    setPgPath(preset.path);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              <select
                className="input input-inset"
                style={{ width: 110, height: 38, fontWeight: 700 }}
                value={pgMethod}
                onChange={(e) => setPgMethod(e.target.value as 'GET' | 'POST' | 'PATCH' | 'DELETE')}
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PATCH">PATCH</option>
                <option value="DELETE">DELETE</option>
              </select>
              <input
                className="input input-inset"
                style={{ flex: 1, minWidth: 220, height: 38, fontFamily: 'ui-monospace, monospace', fontSize: 13 }}
                value={pgPath}
                onChange={(e) => setPgPath(e.target.value)}
                placeholder="/api/admin/overview"
              />
              <button
                type="button"
                className="btn btn-emerald"
                style={{ height: 38 }}
                disabled={pgBusy}
                onClick={async () => {
                  setPgBusy(true);
                  const t0 = performance.now();
                  try {
                    const token = getAdminToken();
                    const res = await fetch(`${API_BASE_URL}${pgPath}`, {
                      method: pgMethod,
                      headers: {
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        ...(pgMethod === 'POST' || pgMethod === 'PATCH' ? { 'Content-Type': 'application/json' } : {}),
                      },
                      ...(pgMethod === 'POST' || pgMethod === 'PATCH' ? { body: pgBody } : {}),
                    });
                    const ms = Math.round(performance.now() - t0);
                    const json = await res.json().catch(() => ({}));
                    setPgMeta({ status: res.status, ms });
                    setPgOutput(JSON.stringify(json, null, 2));
                  } catch (err) {
                    setPgMeta({ status: 0, ms: Math.round(performance.now() - t0) });
                    setPgOutput(err instanceof Error ? err.message : 'Request failed');
                  } finally {
                    setPgBusy(false);
                  }
                }}
              >
                <Play size={13} /> {pgBusy ? 'Running…' : 'Send'}
              </button>
            </div>

            {(pgMethod === 'POST' || pgMethod === 'PATCH') && (
              <textarea
                className="textarea input-inset"
                rows={4}
                style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12.5, marginBottom: 10 }}
                value={pgBody}
                onChange={(e) => setPgBody(e.target.value)}
              />
            )}

            {pgOutput && (
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ position: 'absolute', top: 8, right: 8 }}
                  onClick={() => {
                    navigator.clipboard?.writeText(pgOutput).catch(() => {});
                    showToast('Copied JSON response');
                  }}
                >
                  <Copy size={12} /> Copy
                </button>
                <pre
                  className="ops-card-inset"
                  style={{
                    margin: 0,
                    padding: 14,
                    paddingRight: 72,
                    fontFamily: 'ui-monospace, monospace',
                    fontSize: 12,
                    lineHeight: 1.5,
                    maxHeight: 380,
                    overflow: 'auto',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {pgOutput}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* INLINE USER MANAGEMENT MODAL */}
      {selectedUser && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(0,0,0,0.52)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 18,
          }}
          onClick={() => setSelectedUser(null)}
        >
          <div
            className="ops-card"
            style={{ width: '100%', maxWidth: 460, maxHeight: '88dvh', overflowY: 'auto', padding: 20 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row-between" style={{ marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>{selectedUser.display_alias}</div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>@{selectedUser.username} · {selectedUser.email}</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setSelectedUser(null)}>
                <X size={15} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="ops-card-inset" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Profile & Role</div>
                <input className="input" value={editAlias} onChange={(e) => setEditAlias(e.target.value)} placeholder="Display name" />
                <input className="input" value={editCity} onChange={(e) => setEditCity(e.target.value)} placeholder="City" />
                <select className="select" value={editRole} onChange={(e) => setEditRole(e.target.value)}>
                  <option value="member">Member</option>
                  <option value="provider">Provider</option>
                  <option value="admin">Admin / Staff</option>
                </select>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={async () => {
                      await apiRequest(`/api/admin/users/${selectedUser.id}`, {
                        method: 'PATCH',
                        body: { display_alias: editAlias, city: editCity, role: editRole },
                      });
                      showToast('Member updated');
                      setSelectedUser(null);
                      void loadAll();
                    }}
                  >
                    Save Profile
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-emerald"
                    onClick={async () => {
                      const next = selectedUser.kyc_status === 'VERIFIED' ? 'UNVERIFIED' : 'VERIFIED';
                      await apiRequest(`/api/admin/users/${selectedUser.id}/kyc`, { method: 'POST', body: { status: next } });
                      showToast(`Verification status set to ${next}`);
                      setSelectedUser(null);
                      void loadAll();
                    }}
                  >
                    {selectedUser.kyc_status === 'VERIFIED' ? 'Revoke Verification' : 'Approve Verification'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      const nextPremium = selectedUser.kyc_status !== 'VERIFIED';
                      await apiRequest(`/api/admin/users/${selectedUser.id}/premium`, {
                        method: 'POST',
                        body: { premium: nextPremium },
                      });
                      showToast(nextPremium ? 'Account granted Premium (Verified)' : 'Premium (Verified) revoked');
                      setSelectedUser(null);
                      void loadAll();
                    }}
                  >
                    {selectedUser.kyc_status === 'VERIFIED' ? 'Revoke Premium' : 'Make Premium'}
                  </button>
                </div>
              </div>

              <div className="ops-card-inset" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Wallet Adjustment ({formatNgn(selectedUser.available_balance_ngn)})</div>
                <div className="row">
                  <input
                    type="number"
                    className="input"
                    placeholder="Amount NGN (+ or -)"
                    value={walletDelta}
                    onChange={(e) => setWalletDelta(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Reason"
                    value={walletReason}
                    onChange={(e) => setWalletReason(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={async () => {
                    const amt = Number(walletDelta);
                    if (!Number.isFinite(amt) || amt === 0) {
                      showToast('Enter a non-zero NGN amount (+ to credit, - to debit)', true);
                      return;
                    }
                    try {
                      await apiRequest(`/api/admin/users/${selectedUser.id}/wallet`, {
                        method: 'POST',
                        body: { amountNgn: amt, reason: walletReason || 'Staff adjustment' },
                      });
                      setWalletDelta('');
                      setWalletReason('');
                      showToast('Wallet adjusted');
                      setSelectedUser(null);
                      void loadAll();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Wallet adjustment failed', true);
                    }
                  }}
                >
                  Apply Wallet Adjustment
                </button>
              </div>

              <div className="ops-card-inset" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Direct Notification</div>
                <input className="input" placeholder="Title" value={notifyTitle} onChange={(e) => setNotifyTitle(e.target.value)} />
                <input className="input" placeholder="Message" value={notifyBody} onChange={(e) => setNotifyBody(e.target.value)} />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    if (!notifyTitle.trim() || !notifyBody.trim()) return;
                    try {
                      await apiRequest(`/api/admin/users/${selectedUser.id}/notify`, {
                        method: 'POST',
                        body: { title: notifyTitle.trim(), body: notifyBody.trim() },
                      });
                      showToast('Notification sent');
                      setNotifyTitle('');
                      setNotifyBody('');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Failed to send notification', true);
                    }
                  }}
                >
                  Send Notice
                </button>
              </div>

              <div className="row-between" style={{ paddingTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/admin/users/${selectedUser.id}/reset-pins`, { method: 'POST' });
                      showToast('Safety PINs reset');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Failed to reset PINs', true);
                    }
                  }}
                >
                  Reset Safety PINs
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/admin/users/${selectedUser.id}`, { method: 'DELETE' });
                      showToast('Member deleted');
                      setSelectedUser(null);
                      void loadAll();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Failed to delete member', true);
                    }
                  }}
                >
                  <Trash2 size={13} /> Delete Account
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {cmdOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 85,
            background: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: '12vh 16px 24px',
          }}
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="ops-card"
            style={{ width: '100%', maxWidth: 460, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row" style={{ gap: 8 }}>
              <Search size={15} style={{ color: 'var(--muted)' }} />
              <input
                autoFocus
                className="input input-inset"
                placeholder="Jump to Dashboard, Users, Orgs, Safety, Playground…"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {[...navPlatform, ...navSystem]
                .filter((item) => item.label.toLowerCase().includes(cmdQuery.trim().toLowerCase()))
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`ops-side-item ${tab === item.id ? 'active' : ''}`}
                      onClick={() => {
                        setTab(item.id);
                        setCmdOpen(false);
                        setCmdQuery('');
                      }}
                    >
                      <span className="row" style={{ gap: 9 }}>
                        <Icon size={15} style={{ color: 'var(--emerald)' }} />
                        <span>{item.label}</span>
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>Enter</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`ops-toast ${toast.err ? 'err' : ''}`}>{toast.msg}</div>}
        </div>
      </div>
    </div>
  );
}
