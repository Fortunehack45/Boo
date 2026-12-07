import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Edit3,
  FileText,
  KeyRound,
  Lock,
  Megaphone,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  Sliders,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import { ControlPlanePanel } from './ControlPlanePanel';
import { apiRequest, formatNgn, formatRelativeTime } from '../api';

type AdminTab =
  | 'overview'
  | 'users'
  | 'orgs'
  | 'content'
  | 'safety'
  | 'spaces'
  | 'tools'
  | 'control';

interface AdminStats {
  totalUsers: number;
  activeUsers: number;
  newUsers24h: number;
  newUsers7d: number;
  maleUsers: number;
  femaleUsers: number;
  verifiedUsers: number;
  verifiedOrgs: number;
  pendingOrgs: number;
  totalAffiliates: number;
  totalPosts: number;
  posts24h: number;
  totalComments: number;
  totalMessages: number;
  totalGroupMessages: number;
  totalCommunities: number;
  totalGroups: number;
  totalEmojis: number;
  activeSos: number;
  totalReports: number;
  totalBlocks: number;
  totalSubscriptions: number;
  walletAvailableNgn: number;
  walletPendingNgn: number;
}

interface TrendDay {
  label: string;
  users: number;
  posts: number;
}

interface SystemInfo {
  uptimeSec: number;
  nodeVersion: string;
  rssMb: number;
  heapMb: number;
  dbEngine: string;
  serverTime: string;
}

interface AdminUser {
  id: string;
  email: string;
  phone: string;
  role: string;
  sex?: string;
  display_alias: string;
  username: string;
  username_change_count?: number;
  avatar_url?: string;
  bio?: string;
  city: string;
  precise_location: string;
  kyc_status: string;
  org_verified: boolean;
  org_name?: string;
  org_status?: string;
  last_active_at: string;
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
  avatar_url: string;
  kyc_status: string;
  org_verified: boolean;
  org_name: string;
  org_registration_number: string;
  org_status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NONE';
  affiliates_count: number;
  affiliates: Array<{ id: string; display_alias: string; username: string; avatar_url?: string; role_label?: string }>;
  created_at: string;
}

interface AdminPost {
  id: string;
  author_id: string;
  content: string;
  post_type: string;
  subscribers_only: number;
  media_url?: string;
  media_items?: string;
  location_tag: string;
  views_count: number;
  created_at: string;
  author_alias: string;
  author_username: string;
  likes_count: number;
  comments_count: number;
}

interface AdminComment {
  id: string;
  post_id: string;
  content: string;
  created_at: string;
  author_alias: string;
  author_username: string;
}

interface AdminMessage {
  id: string;
  sender_alias: string;
  sender_username: string;
  recipient_alias: string;
  recipient_username: string;
  media_type: string;
  encrypted_body: string;
  decrypted_body: string | null;
  created_at: string;
}

interface AdminReport {
  id: string;
  reporter_username: string;
  reporter_alias: string;
  reported_id: string;
  reported_username: string;
  reported_alias: string;
  reason: string;
  details: string;
  created_at: string;
}

interface AdminSos {
  id: string;
  display_alias: string;
  username: string;
  phone: string;
  lat: number;
  lng: number;
  status: string;
  triggered_at: string;
  resolved_at: string | null;
}

interface AdminBlock {
  blocker_id: string;
  blocked_id: string;
  blocker_username: string;
  blocker_alias: string;
  blocked_username: string;
  blocked_alias: string;
  created_at: string;
}

interface AdminCommunity {
  id: string;
  name: string;
  slug: string;
  description: string;
  join_policy: string;
  creator_username?: string;
  members_count: number;
  posts_count: number;
  created_at: string;
}

interface AdminGroup {
  id: string;
  name: string;
  only_admins_send: number;
  creator_username?: string;
  members_count: number;
  messages_count: number;
  created_at: string;
}

interface AdminEmoji {
  id: string;
  shortcode: string;
  image_url: string;
  is_animated: number;
  creator_username?: string;
  created_at: string;
}

interface AdminTransaction {
  id: string;
  username: string;
  display_alias: string;
  type: string;
  amount_ngn: number;
  description: string;
  status: string;
  created_at: string;
}

interface AuditLogItem {
  id: string;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id: string;
  after_json?: string | null;
  created_at: string;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>) {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function AdminPanel({ onToast }: { onToast: (msg: string, isError?: boolean) => void }) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Core data
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [trends, setTrends] = useState<TrendDay[]>([]);
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [organizations, setOrganizations] = useState<AdminOrg[]>([]);
  const [posts, setPosts] = useState<AdminPost[]>([]);
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [sosAlerts, setSosAlerts] = useState<AdminSos[]>([]);
  const [blocks, setBlocks] = useState<AdminBlock[]>([]);
  const [communities, setCommunities] = useState<AdminCommunity[]>([]);
  const [groups, setGroups] = useState<AdminGroup[]>([]);
  const [emojis, setEmojis] = useState<AdminEmoji[]>([]);
  const [transactions, setTransactions] = useState<AdminTransaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Users tab controls
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'verified' | 'unverified' | 'orgs' | 'admins' | 'reported'>('all');
  const [userSort, setUserSort] = useState<'newest' | 'followers' | 'balance' | 'reports'>('newest');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{ display_alias: string; username: string; city: string; bio: string; role: string; org_name: string }>({
    display_alias: '',
    username: '',
    city: '',
    bio: '',
    role: 'client',
    org_name: '',
  });
  const [walletAmt, setWalletAmt] = useState('');
  const [walletReason, setWalletReason] = useState('');
  const [dmNoteTitle, setDmNoteTitle] = useState('');
  const [dmNoteBody, setDmNoteBody] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Orgs tab controls
  const [expandedOrgId, setExpandedOrgId] = useState<string | null>(null);
  const [adminAffHandle, setAdminAffHandle] = useState('');
  const [adminAffRole, setAdminAffRole] = useState('');

  // Content tab controls
  const [contentSub, setContentSub] = useState<'posts' | 'comments' | 'dms'>('posts');
  const [contentSearch, setContentSearch] = useState('');
  const [postFilter, setPostFilter] = useState<'all' | 'media' | 'locked'>('all');
  const [auditKey, setAuditKey] = useState('');
  const [dmsDecrypted, setDmsDecrypted] = useState(false);

  // Safety & Spaces sub-tabs
  const [safetySub, setSafetySub] = useState<'reports' | 'sos' | 'blocks'>('reports');
  const [spacesSub, setSpacesSub] = useState<'communities' | 'groups' | 'emojis'>('communities');
  const [spacesSearch, setSpacesSearch] = useState('');

  // Tools: Broadcast
  const [bTitle, setBTitle] = useState('');
  const [bBody, setBBody] = useState('');
  const [bAudience, setBAudience] = useState<'all' | 'verified' | 'organizations' | 'providers'>('all');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  // Inject noindex meta tag while Admin Console is mounted (protects against Safe Browsing / indexing)
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow, noarchive';
    document.head.appendChild(meta);
    return () => {
      document.head.removeChild(meta);
    };
  }, []);

  const loadAll = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const [sRes, uRes, oRes, pRes, rRes, sosRes] = await Promise.all([
        apiRequest<{ stats: AdminStats; trends: TrendDay[]; system: SystemInfo }>('/api/admin/stats'),
        apiRequest<{ users: AdminUser[] }>('/api/admin/users'),
        apiRequest<{ organizations: AdminOrg[] }>('/api/admin/organizations'),
        apiRequest<{ posts: AdminPost[] }>('/api/admin/posts'),
        apiRequest<{ reports: AdminReport[] }>('/api/admin/reports'),
        apiRequest<{ alerts: AdminSos[] }>('/api/admin/sos'),
      ]);
      setStats(sRes.stats);
      setTrends(sRes.trends || []);
      setSystem(sRes.system || null);
      setUsers(uRes.users || []);
      setOrganizations(oRes.organizations || []);
      setPosts(pRes.posts || []);
      setReports(rRes.reports || []);
      setSosAlerts(sosRes.alerts || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load admin console.', true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  // Lazy-load secondary tabs on demand
  useEffect(() => {
    if (tab === 'content' && contentSub === 'comments' && comments.length === 0) {
      apiRequest<{ comments: AdminComment[] }>('/api/admin/comments')
        .then((r) => setComments(r.comments || []))
        .catch(() => {});
    }
    if (tab === 'content' && contentSub === 'dms' && messages.length === 0) {
      apiRequest<{ messages: AdminMessage[]; decrypted: boolean }>('/api/admin/messages')
        .then((r) => {
          setMessages(r.messages || []);
          setDmsDecrypted(Boolean(r.decrypted));
        })
        .catch(() => {});
    }
    if (tab === 'safety' && safetySub === 'blocks' && blocks.length === 0) {
      apiRequest<{ blocks: AdminBlock[] }>('/api/admin/blocks')
        .then((r) => setBlocks(r.blocks || []))
        .catch(() => {});
    }
    if (tab === 'spaces') {
      if (spacesSub === 'communities' && communities.length === 0) {
        apiRequest<{ communities: AdminCommunity[] }>('/api/admin/communities')
          .then((r) => setCommunities(r.communities || []))
          .catch(() => {});
      } else if (spacesSub === 'groups' && groups.length === 0) {
        apiRequest<{ groups: AdminGroup[] }>('/api/admin/groups')
          .then((r) => setGroups(r.groups || []))
          .catch(() => {});
      } else if (spacesSub === 'emojis' && emojis.length === 0) {
        apiRequest<{ emojis: AdminEmoji[] }>('/api/admin/emojis')
          .then((r) => setEmojis(r.emojis || []))
          .catch(() => {});
      }
    }
    if (tab === 'tools') {
      apiRequest<{ transactions: AdminTransaction[] }>('/api/admin/transactions')
        .then((r) => setTransactions(r.transactions || []))
        .catch(() => {});
      apiRequest<{ logs: AuditLogItem[] }>('/api/admin/audit-logs')
        .then((r) => setAuditLogs(r.logs || []))
        .catch(() => {});
    }
  }, [tab, contentSub, safetySub, spacesSub, comments.length, messages.length, blocks.length, communities.length, groups.length, emojis.length]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    let list = users.filter((u) => {
      if (userFilter === 'verified' && u.kyc_status !== 'VERIFIED') return false;
      if (userFilter === 'unverified' && u.kyc_status === 'VERIFIED') return false;
      if (userFilter === 'orgs' && !u.org_verified) return false;
      if (userFilter === 'admins' && u.role !== 'admin') return false;
      if (userFilter === 'reported' && (u.reports_count || 0) === 0) return false;
      if (!q) return true;
      return (
        u.display_alias.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.city || '').toLowerCase().includes(q)
      );
    });
    list = [...list].sort((a, b) => {
      if (userSort === 'followers') return (b.followers_count || 0) - (a.followers_count || 0);
      if (userSort === 'balance') return (b.available_balance_ngn || 0) - (a.available_balance_ngn || 0);
      if (userSort === 'reports') return (b.reports_count || 0) - (a.reports_count || 0);
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return list;
  }, [users, userSearch, userFilter, userSort]);

  const filteredPosts = useMemo(() => {
    const q = contentSearch.trim().toLowerCase();
    return posts.filter((p) => {
      if (postFilter === 'media' && !p.media_url && !p.media_items) return false;
      if (postFilter === 'locked' && !p.subscribers_only) return false;
      if (!q) return true;
      return (
        (p.content || '').toLowerCase().includes(q) ||
        p.author_username.toLowerCase().includes(q) ||
        p.author_alias.toLowerCase().includes(q)
      );
    });
  }, [posts, contentSearch, postFilter]);

  const openUserDrawer = (u: AdminUser) => {
    if (expandedUserId === u.id) {
      setExpandedUserId(null);
      return;
    }
    setExpandedUserId(u.id);
    setEditDraft({
      display_alias: u.display_alias || '',
      username: u.username || '',
      city: u.city || '',
      bio: u.bio || '',
      role: u.role || 'client',
      org_name: u.org_name || '',
    });
    setWalletAmt('');
    setWalletReason('');
    setDmNoteTitle('');
    setDmNoteBody('');
    setConfirmDeleteId(null);
  };

  const handleSaveUserEdit = async (u: AdminUser) => {
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}`, {
        method: 'PATCH',
        body: editDraft,
      });
      onToast(`Updated @${editDraft.username || u.username}`);
      void loadAll(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', true);
    }
  };

  const handleKyc = async (userId: string, status: 'VERIFIED' | 'UNVERIFIED' | 'REJECTED') => {
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/kyc`, {
        method: 'POST',
        body: { status },
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, kyc_status: status } : u)));
      onToast(`KYC set to ${status}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update KYC.', true);
    }
  };

  const handleToggleOrg = async (u: AdminUser) => {
    try {
      const next = !u.org_verified;
      await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}`, {
        method: 'PATCH',
        body: { org_verified: next },
      });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, org_verified: next } : x)));
      onToast(next ? `Granted Organization badge to @${u.username}` : `Revoked Organization badge from @${u.username}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to toggle org badge.', true);
    }
  };

  const handleWalletAdjust = async (u: AdminUser) => {
    const num = Number(walletAmt);
    if (!Number.isFinite(num) || num === 0) {
      onToast('Enter a valid non-zero ₦ amount.', true);
      return;
    }
    try {
      const res = await apiRequest<{ available_balance_ngn: number }>(`/api/admin/users/${encodeURIComponent(u.id)}/wallet`, {
        method: 'POST',
        body: { amountNgn: num, reason: walletReason.trim() || 'Admin adjustment' },
      });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, available_balance_ngn: res.available_balance_ngn } : x)));
      setWalletAmt('');
      setWalletReason('');
      onToast(`Adjusted @${u.username}'s wallet by ${num > 0 ? '+' : ''}₦${num.toLocaleString('en-NG')}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Wallet adjustment failed.', true);
    }
  };

  const handleDirectNotify = async (u: AdminUser) => {
    if (!dmNoteBody.trim()) return;
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}/notify`, {
        method: 'POST',
        body: { title: dmNoteTitle.trim() || 'Notice from Boo', body: dmNoteBody.trim() },
      });
      setDmNoteTitle('');
      setDmNoteBody('');
      onToast(`Notification sent to @${u.username}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to notify user.', true);
    }
  };

  const handleDeleteUser = async (u: AdminUser) => {
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}`, { method: 'DELETE' });
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      setExpandedUserId(null);
      onToast(`Deleted @${u.username}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', true);
    }
  };

  const handleOrgReview = async (orgId: string, action: 'approve' | 'reject' | 'revoke') => {
    try {
      await apiRequest(`/api/admin/organizations/${encodeURIComponent(orgId)}/review`, {
        method: 'POST',
        body: { action },
      });
      onToast(`Organization ${action}d.`);
      void loadAll(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed.', true);
    }
  };

  const handleAdminAddAff = async (orgId: string) => {
    if (!adminAffHandle.trim()) return;
    try {
      await apiRequest(`/api/admin/organizations/${encodeURIComponent(orgId)}/affiliates`, {
        method: 'POST',
        body: { username: adminAffHandle.trim(), roleLabel: adminAffRole.trim() },
      });
      setAdminAffHandle('');
      setAdminAffRole('');
      onToast('Affiliate added.');
      void loadAll(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add affiliate.', true);
    }
  };

  const handleAdminRemoveAff = async (orgId: string, userId: string) => {
    try {
      await apiRequest(`/api/admin/organizations/${encodeURIComponent(orgId)}/affiliates/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
      });
      onToast('Affiliate removed.');
      void loadAll(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to remove affiliate.', true);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bBody.trim()) return;
    setSendingBroadcast(true);
    try {
      const res = await apiRequest<{ sentCount: number }>('/api/admin/broadcast', {
        method: 'POST',
        body: { title: bTitle.trim() || 'Boo Announcement', body: bBody.trim(), audience: bAudience },
      });
      setBTitle('');
      setBBody('');
      onToast(`Broadcast delivered to ${res.sentCount} users.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Broadcast failed.', true);
    } finally {
      setSendingBroadcast(false);
    }
  };

  const loadDmsWithKey = async () => {
    try {
      const qs = auditKey.trim() ? `?decryptKey=${encodeURIComponent(auditKey.trim())}` : '';
      const r = await apiRequest<{ messages: AdminMessage[]; decrypted: boolean }>(`/api/admin/messages${qs}`);
      setMessages(r.messages || []);
      setDmsDecrypted(Boolean(r.decrypted));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load DMs.', true);
    }
  };

  const tabItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: <BarChart3 size={14} /> },
    { id: 'users', label: 'Users', icon: <Users size={14} />, badge: stats?.totalUsers },
    { id: 'orgs', label: 'Orgs', icon: <Building2 size={14} />, badge: stats?.pendingOrgs || undefined },
    { id: 'content', label: 'Content', icon: <FileText size={14} /> },
    { id: 'safety', label: 'Safety', icon: <ShieldAlert size={14} />, badge: (stats?.activeSos || 0) + (stats?.totalReports || 0) || undefined },
    { id: 'spaces', label: 'Spaces', icon: <MessageCircle size={14} /> },
    { id: 'tools', label: 'Tools', icon: <Megaphone size={14} /> },
    { id: 'control', label: 'Control', icon: <Sliders size={14} /> },
  ];

  const cardStyle: React.CSSProperties = {
    background: 'var(--bg-subtle)',
    border: '1px solid var(--border-hairline)',
    borderRadius: 14,
    padding: 14,
  };

  const maxTrend = Math.max(1, ...trends.map((t) => Math.max(t.users, t.posts)));

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg-canvas)', color: 'var(--ink-primary)', paddingBottom: 'calc(84px + var(--safe-bottom, 0px))' }}>
      {/* Sticky Console Header */}
      <div
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 25,
          background: 'var(--bg-canvas)',
          borderBottom: '1px solid var(--border-hairline)',
          padding: 'calc(12px + var(--safe-top, 0px)) 16px 0',
        }}
      >
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div className="row" style={{ gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'rgba(16, 185, 129, 0.12)',
                color: '#10B981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Shield size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 16, letterSpacing: '-0.02em' }}>Boo Operations Console</div>
              <div className="muted tabular" style={{ fontSize: 11.5 }}>
                {system ? `${system.dbEngine} · Up ${formatUptime(system.uptimeSec)} · ${system.rssMb} MB` : 'Loading telemetry…'}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            style={{ height: 32, padding: '0 10px', borderRadius: 999 }}
          >
            <RefreshCw size={13} className={refreshing ? 'spin' : ''} />
            <span>{refreshing ? 'Syncing' : 'Refresh'}</span>
          </button>
        </div>

        {/* Clean Scrollable Nav Tabs */}
        <div
          style={{
            display: 'flex',
            gap: 4,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            paddingBottom: 10,
          }}
        >
          {tabItems.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 32,
                  padding: '0 12px',
                  borderRadius: 999,
                  border: active ? '1px solid transparent' : '1px solid var(--border-hairline)',
                  background: active ? 'var(--btn-primary-bg)' : 'var(--bg-subtle)',
                  color: active ? 'var(--btn-primary-fg)' : 'var(--ink-secondary)',
                  fontSize: 12.5,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.badge != null && t.badge > 0 && (
                  <span
                    className="tabular"
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: active ? 'rgba(255,255,255,0.18)' : 'var(--bg-canvas)',
                      color: active ? 'inherit' : 'var(--ink-primary)',
                    }}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {loading && !stats ? (
          <div className="muted" style={{ textAlign: 'center', padding: 40, fontSize: 13.5 }}>
            Loading operations telemetry…
          </div>
        ) : (
          <>
            {/* ==================== 1. OVERVIEW ==================== */}
            {tab === 'overview' && stats && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                  {[
                    { label: 'Total Members', value: stats.totalUsers.toLocaleString(), sub: `+${stats.newUsers24h} today · +${stats.newUsers7d} 7d` },
                    { label: 'Active (24h)', value: stats.activeUsers.toLocaleString(), sub: `${stats.maleUsers}M · ${stats.femaleUsers}F` },
                    { label: 'Verified KYC', value: stats.verifiedUsers.toLocaleString(), sub: `${stats.totalUsers ? Math.round((stats.verifiedUsers / stats.totalUsers) * 100) : 0}% of members` },
                    { label: 'Organizations', value: stats.verifiedOrgs.toLocaleString(), sub: `${stats.pendingOrgs} pending · ${stats.totalAffiliates} affiliates` },
                    { label: 'Posts & Replies', value: stats.totalPosts.toLocaleString(), sub: `+${stats.posts24h} today · ${stats.totalComments} replies` },
                    { label: 'Messaging', value: (stats.totalMessages + stats.totalGroupMessages).toLocaleString(), sub: `${stats.totalMessages} DMs · ${stats.totalGroupMessages} group` },
                    { label: 'Spaces & Emojis', value: `${stats.totalCommunities + stats.totalGroups}`, sub: `${stats.totalCommunities} comm · ${stats.totalGroups} grp · ${stats.totalEmojis} emojis` },
                    { label: 'Wallet Float', value: formatNgn(stats.walletAvailableNgn), sub: `${formatNgn(stats.walletPendingNgn)} escrow · ${stats.totalSubscriptions} subs` },
                  ].map((m) => (
                    <div key={m.label} style={cardStyle}>
                      <div className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>{m.label}</div>
                      <div className="tabular" style={{ fontSize: 21, fontWeight: 800, letterSpacing: '-0.02em', marginTop: 4 }}>
                        {m.value}
                      </div>
                      <div className="muted tabular" style={{ fontSize: 11, marginTop: 3 }}>{m.sub}</div>
                    </div>
                  ))}
                </div>

                {/* Safety Alert Strip */}
                {(stats.activeSos > 0 || stats.totalReports > 0 || stats.pendingOrgs > 0) && (
                  <div style={{ ...cardStyle, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                    <div className="row" style={{ gap: 8 }}>
                      <AlertTriangle size={16} color={stats.activeSos > 0 ? '#EF4444' : '#F59E0B'} />
                      <span style={{ fontSize: 13, fontWeight: 600 }}>
                        {stats.activeSos} active SOS · {stats.totalReports} reports · {stats.pendingOrgs} org requests
                      </span>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab(stats.activeSos > 0 ? 'safety' : 'orgs')}>
                      Review queue
                    </button>
                  </div>
                )}

                {/* 7-Day Activity Bar Chart */}
                {trends.length > 0 && (
                  <div style={cardStyle}>
                    <div className="row-between" style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>7-Day Activity</div>
                      <div className="row" style={{ gap: 12, fontSize: 11.5 }}>
                        <span className="row" style={{ gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: '#10B981' }} /> Users</span>
                        <span className="row" style={{ gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--ink-secondary)' }} /> Posts</span>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${trends.length}, 1fr)`, gap: 8, alignItems: 'end', height: 110 }}>
                      {trends.map((d) => (
                        <div key={d.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
                          <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 84, width: '100%', justifyContent: 'center' }}>
                            <div
                              title={`${d.users} new users`}
                              style={{
                                width: 9,
                                height: `${Math.max(6, (d.users / maxTrend) * 100)}%`,
                                borderRadius: 3,
                                background: '#10B981',
                              }}
                            />
                            <div
                              title={`${d.posts} new posts`}
                              style={{
                                width: 9,
                                height: `${Math.max(6, (d.posts / maxTrend) * 100)}%`,
                                borderRadius: 3,
                                background: 'var(--ink-secondary)',
                                opacity: 0.7,
                              }}
                            />
                          </div>
                          <span className="muted tabular" style={{ fontSize: 10 }}>{d.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Operations & System Telemetry */}
                <div style={cardStyle}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>Quick Operations</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        downloadCsv(
                          'boo-users.csv',
                          ['ID', 'Name', 'Username', 'Email', 'Role', 'KYC', 'Org', 'City', 'BalanceNGN', 'Posts', 'Followers', 'CreatedAt'],
                          users.map((u) => [u.id, u.display_alias, u.username, u.email, u.role, u.kyc_status, u.org_verified, u.city, u.available_balance_ngn, u.posts_count, u.followers_count, u.created_at])
                        )
                      }
                    >
                      <Download size={13} /> Export Users CSV
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        downloadCsv(
                          'boo-posts.csv',
                          ['ID', 'Author', 'Content', 'Likes', 'Comments', 'Views', 'CreatedAt'],
                          posts.map((p) => [p.id, p.author_username, p.content, p.likes_count, p.comments_count, p.views_count, p.created_at])
                        )
                      }
                    >
                      <Download size={13} /> Export Posts CSV
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('tools')}>
                      <Megaphone size={13} /> Broadcast Alert
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        try {
                          await apiRequest('/api/admin/maintenance/purge-notifications', { method: 'POST', body: { olderThanDays: 30 } });
                          onToast('Purged read notifications older than 30 days.');
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Purge failed.', true);
                        }
                      }}
                    >
                      <Database size={13} /> Purge Old Notifications
                    </button>
                  </div>
                  {system && (
                    <div className="muted tabular" style={{ fontSize: 11.5, marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-hairline)', display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                      <span>Engine: <strong>{system.dbEngine}</strong></span>
                      <span>Node: <strong>{system.nodeVersion}</strong></span>
                      <span>Heap: <strong>{system.heapMb} MB</strong></span>
                      <span>RSS: <strong>{system.rssMb} MB</strong></span>
                      <span>Blocks: <strong>{stats.totalBlocks}</strong></span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* ==================== 2. USERS ==================== */}
            {tab === 'users' && (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <div
                      className="row"
                      style={{
                        flex: 1,
                        height: 38,
                        padding: '0 10px',
                        borderRadius: 10,
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border-hairline)',
                        gap: 8,
                      }}
                    >
                      <Search size={14} color="var(--ink-muted)" />
                      <input
                        type="text"
                        placeholder="Search name, @username, email, city…"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 13.5, color: 'var(--ink-primary)' }}
                      />
                    </div>
                    <select
                      aria-label="Sort users"
                      value={userSort}
                      onChange={(e) => setUserSort(e.target.value as typeof userSort)}
                      className="input"
                      style={{ width: 'auto', height: 38, fontSize: 12.5, padding: '0 10px', borderRadius: 10 }}
                    >
                      <option value="newest">Newest</option>
                      <option value="followers">Followers</option>
                      <option value="balance">Balance</option>
                      <option value="reports">Reports</option>
                    </select>
                  </div>

                  <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none' }}>
                    {(['all', 'verified', 'unverified', 'orgs', 'admins', 'reported'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setUserFilter(f)}
                        style={{
                          padding: '5px 11px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                          border: '1px solid var(--border-hairline)',
                          background: userFilter === f ? 'var(--btn-primary-bg)' : 'var(--bg-subtle)',
                          color: userFilter === f ? 'var(--btn-primary-fg)' : 'var(--ink-secondary)',
                          cursor: 'pointer',
                          textTransform: 'capitalize',
                          flexShrink: 0,
                        }}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="muted tabular" style={{ fontSize: 12 }}>
                  Showing {filteredUsers.length} of {users.length} accounts · Tap any account to manage
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {filteredUsers.slice(0, 100).map((u) => {
                    const isOpen = expandedUserId === u.id;
                    return (
                      <div key={u.id} style={cardStyle}>
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => openUserDrawer(u)}
                          onKeyDown={(e) => e.key === 'Enter' && openUserDrawer(u)}
                          className="row-between"
                          style={{ cursor: 'pointer', gap: 10 }}
                        >
                          <div className="row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                            <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={38} />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className="row" style={{ gap: 4 }}>
                                <strong style={{ fontSize: 14, flexShrink: 0 }}>{u.display_alias}</strong>
                                {(u.kyc_status === 'VERIFIED' || u.org_verified) && (
                                  <VerifiedBadge size={13} isOrg={u.org_verified} />
                                )}
                                <span className="muted" style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  @{u.username}
                                </span>
                              </div>
                              <div className="muted tabular" style={{ fontSize: 11.5, marginTop: 2 }}>
                                {u.role.toUpperCase()} · {u.followers_count} followers · {u.posts_count} posts · {formatNgn(u.available_balance_ngn)}
                                {u.reports_count > 0 ? ` · ${u.reports_count} reports` : ''}
                              </div>
                            </div>
                          </div>
                          {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </div>

                        {isOpen && (
                          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 14 }}>
                            <div className="muted" style={{ fontSize: 12 }}>
                              Email: <strong>{u.email}</strong> · Phone: <strong>{u.phone || '—'}</strong> · Joined {formatRelativeTime(u.created_at)}
                            </div>

                            {/* Quick Status Toggles */}
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              <button type="button" className="btn btn-safe btn-sm" onClick={() => void handleKyc(u.id, 'VERIFIED')}>
                                <Check size={13} /> Verify KYC
                              </button>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleKyc(u.id, 'UNVERIFIED')}>
                                Unverify
                              </button>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleToggleOrg(u)}>
                                <Building2 size={13} /> {u.org_verified ? 'Revoke Org Badge' : 'Grant Org Badge'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={async () => {
                                  await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}`, { method: 'PATCH', body: { resetUsernameCount: true } });
                                  onToast('Username change counter reset to 0.');
                                }}
                              >
                                Reset Handle Count
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={async () => {
                                  await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}/reset-pins`, { method: 'POST' });
                                  onToast('Safe & Duress PINs reset to default.');
                                }}
                              >
                                <KeyRound size={13} /> Reset PINs
                              </button>
                            </div>

                            {/* Edit Profile Fields */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                              <input className="input" maxLength={15} placeholder="Display name" value={editDraft.display_alias} onChange={(e) => setEditDraft((d) => ({ ...d, display_alias: e.target.value }))} />
                              <input className="input" maxLength={15} placeholder="Username" value={editDraft.username} onChange={(e) => setEditDraft((d) => ({ ...d, username: e.target.value }))} />
                              <input className="input" placeholder="City" value={editDraft.city} onChange={(e) => setEditDraft((d) => ({ ...d, city: e.target.value }))} />
                              <select className="input" value={editDraft.role} onChange={(e) => setEditDraft((d) => ({ ...d, role: e.target.value }))}>
                                <option value="client">Role: Client</option>
                                <option value="provider">Role: Creator / Provider</option>
                                <option value="admin">Role: Admin</option>
                              </select>
                            </div>
                            <div className="row" style={{ gap: 8 }}>
                              <input className="input" style={{ flex: 1 }} placeholder="Bio" value={editDraft.bio} onChange={(e) => setEditDraft((d) => ({ ...d, bio: e.target.value }))} />
                              <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleSaveUserEdit(u)}>
                                <Edit3 size={13} /> Save
                              </button>
                            </div>

                            {/* Wallet Credit / Debit */}
                            <div className="row" style={{ gap: 8 }}>
                              <input className="input" type="number" style={{ width: 110 }} placeholder="±₦ Amount" value={walletAmt} onChange={(e) => setWalletAmt(e.target.value)} />
                              <input className="input" style={{ flex: 1 }} placeholder="Reason (optional)" value={walletReason} onChange={(e) => setWalletReason(e.target.value)} />
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleWalletAdjust(u)}>
                                <Wallet size={13} /> Apply
                              </button>
                            </div>

                            {/* Direct Admin Notification */}
                            <div className="row" style={{ gap: 8 }}>
                              <input className="input" style={{ width: 120 }} placeholder="Title" value={dmNoteTitle} onChange={(e) => setDmNoteTitle(e.target.value)} />
                              <input className="input" style={{ flex: 1 }} placeholder="Direct system message…" value={dmNoteBody} onChange={(e) => setDmNoteBody(e.target.value)} />
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleDirectNotify(u)}>
                                <Bell size={13} /> Notify
                              </button>
                            </div>

                            {/* Danger Zone */}
                            <div className="row-between" style={{ paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }}>
                              <span className="muted" style={{ fontSize: 11.5 }}>Danger zone</span>
                              {confirmDeleteId === u.id ? (
                                <div className="row" style={{ gap: 6 }}>
                                  <button type="button" className="btn btn-sm" style={{ background: 'var(--sos-crimson)', color: '#fff' }} onClick={() => void handleDeleteUser(u)}>
                                    Confirm Delete
                                  </button>
                                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDeleteId(null)}>
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--sos-crimson)' }} onClick={() => setConfirmDeleteId(u.id)}>
                                  <Trash2 size={13} /> Delete User
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* ==================== 3. ORGANIZATIONS ==================== */}
            {tab === 'orgs' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {organizations.length === 0 ? (
                  <div className="muted" style={{ textAlign: 'center', padding: 32, fontSize: 13 }}>No organization records yet.</div>
                ) : (
                  organizations.map((org) => {
                    const isOpen = expandedOrgId === org.id;
                    return (
                      <div key={org.id} style={cardStyle}>
                        <div className="row-between" style={{ gap: 10 }}>
                          <div className="row" style={{ gap: 10, minWidth: 0 }}>
                            <Avatar name={org.org_name || org.display_alias} avatarUrl={org.avatar_url} size={38} />
                            <div style={{ minWidth: 0 }}>
                              <div className="row" style={{ gap: 5 }}>
                                <strong style={{ fontSize: 14.5 }}>{org.org_name || org.display_alias}</strong>
                                {org.org_verified && <VerifiedBadge size={14} isOrg />}
                              </div>
                              <div className="muted" style={{ fontSize: 12 }}>
                                @{org.username} · {org.org_status} · {org.affiliates_count} affiliates
                                {org.org_registration_number ? ` · Reg: ${org.org_registration_number}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="row" style={{ gap: 6 }}>
                            {org.org_status === 'PENDING' && (
                              <>
                                <button type="button" className="btn btn-safe btn-sm" onClick={() => void handleOrgReview(org.id, 'approve')}>
                                  Approve
                                </button>
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleOrgReview(org.id, 'reject')}>
                                  Reject
                                </button>
                              </>
                            )}
                            {org.org_verified && (
                              <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--sos-crimson)' }} onClick={() => void handleOrgReview(org.id, 'revoke')}>
                                Revoke
                              </button>
                            )}
                            <button type="button" className="btn btn-ghost btn-icon" onClick={() => setExpandedOrgId(isOpen ? null : org.id)}>
                              {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </button>
                          </div>
                        </div>

                        {isOpen && (
                          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div className="row" style={{ gap: 8 }}>
                              <input className="input" style={{ flex: 1, height: 34, fontSize: 13 }} placeholder="@username to affiliate" value={adminAffHandle} onChange={(e) => setAdminAffHandle(e.target.value)} />
                              <input className="input" style={{ flex: 1, height: 34, fontSize: 13 }} placeholder="Role (optional)" value={adminAffRole} onChange={(e) => setAdminAffRole(e.target.value)} />
                              <button type="button" className="btn btn-primary btn-sm" style={{ height: 34 }} onClick={() => void handleAdminAddAff(org.id)}>
                                <UserPlus size={13} /> Add
                              </button>
                            </div>
                            {org.affiliates.length === 0 ? (
                              <div className="muted" style={{ fontSize: 12 }}>No affiliated members yet.</div>
                            ) : (
                              org.affiliates.map((a) => (
                                <div key={a.id} className="row-between" style={{ padding: '6px 0' }}>
                                  <div className="row" style={{ gap: 8 }}>
                                    <Avatar name={a.display_alias} avatarUrl={a.avatar_url} size={28} />
                                    <div>
                                      <div className="row" style={{ gap: 4, fontSize: 13, fontWeight: 600 }}>
                                        <span>{a.display_alias}</span>
                                        <AffiliateBadge org={{ id: org.id, display_alias: org.org_name || org.display_alias, username: org.username, avatar_url: org.avatar_url }} size={12} />
                                      </div>
                                      <div className="muted" style={{ fontSize: 11.5 }}>@{a.username}{a.role_label ? ` · ${a.role_label}` : ''}</div>
                                    </div>
                                  </div>
                                  <button type="button" className="btn btn-ghost btn-icon" style={{ color: 'var(--sos-crimson)' }} onClick={() => void handleAdminRemoveAff(org.id, a.id)}>
                                    <X size={14} />
                                  </button>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* ==================== 4. CONTENT MODERATION ==================== */}
            {tab === 'content' && (
              <>
                <div className="row" style={{ gap: 6 }}>
                  {(['posts', 'comments', 'dms'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`btn btn-sm ${contentSub === s ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setContentSub(s)}
                      style={{ textTransform: 'capitalize' }}
                    >
                      {s === 'dms' ? 'DMs' : s}
                    </button>
                  ))}
                </div>

                {contentSub === 'posts' && (
                  <>
                    <div className="row" style={{ gap: 8 }}>
                      <input className="input" style={{ flex: 1, height: 36 }} placeholder="Search posts or @author…" value={contentSearch} onChange={(e) => setContentSearch(e.target.value)} />
                      <select className="input" style={{ width: 'auto', height: 36 }} value={postFilter} onChange={(e) => setPostFilter(e.target.value as typeof postFilter)}>
                        <option value="all">All</option>
                        <option value="media">With Media</option>
                        <option value="locked">Subscriber-only</option>
                      </select>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {filteredPosts.slice(0, 80).map((p) => (
                        <div key={p.id} style={cardStyle}>
                          <div className="row-between" style={{ marginBottom: 6 }}>
                            <div style={{ fontSize: 13 }}>
                              <strong>{p.author_alias}</strong> <span className="muted">@{p.author_username} · {formatRelativeTime(p.created_at)}</span>
                            </div>
                            <div className="row" style={{ gap: 4 }}>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                title={p.subscribers_only ? 'Unlock post' : 'Lock for subscribers'}
                                onClick={async () => {
                                  const next = !p.subscribers_only;
                                  await apiRequest(`/api/admin/posts/${encodeURIComponent(p.id)}`, { method: 'PATCH', body: { subscribers_only: next } });
                                  setPosts((prev) => prev.map((x) => (x.id === p.id ? { ...x, subscribers_only: next ? 1 : 0 } : x)));
                                  onToast(next ? 'Post locked.' : 'Post unlocked.');
                                }}
                              >
                                {p.subscribers_only ? <Lock size={14} /> : <Unlock size={14} />}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                style={{ color: 'var(--sos-crimson)' }}
                                onClick={async () => {
                                  await apiRequest(`/api/admin/posts/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
                                  setPosts((prev) => prev.filter((x) => x.id !== p.id));
                                  onToast('Post deleted.');
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                          <div style={{ fontSize: 13.5, lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>{p.content || '(Media post)'}</div>
                          <div className="muted tabular" style={{ fontSize: 11.5, marginTop: 6 }}>
                            {p.likes_count} likes · {p.comments_count} replies · {p.views_count} views{p.subscribers_only ? ' · Locked' : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {contentSub === 'comments' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {comments.map((c) => (
                      <div key={c.id} style={cardStyle} className="row-between">
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 12.5 }}>
                            <strong>{c.author_alias}</strong> <span className="muted">@{c.author_username} · {formatRelativeTime(c.created_at)}</span>
                          </div>
                          <div style={{ fontSize: 13.5, marginTop: 3 }}>{c.content}</div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{ color: 'var(--sos-crimson)' }}
                          onClick={async () => {
                            await apiRequest(`/api/admin/comments/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
                            setComments((prev) => prev.filter((x) => x.id !== c.id));
                            onToast('Comment removed.');
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {contentSub === 'dms' && (
                  <>
                    <div className="row" style={{ gap: 8 }}>
                      <input
                        type="text"
                        autoComplete="off"
                        className="input"
                        style={{ flex: 1, height: 36 }}
                        placeholder="Optional audit key to inspect encrypted DM text…"
                        value={auditKey}
                        onChange={(e) => setAuditKey(e.target.value)}
                      />
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadDmsWithKey()}>
                        {dmsDecrypted ? 'Re-sync' : 'Inspect'}
                      </button>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {messages.map((m) => (
                        <div key={m.id} style={cardStyle} className="row-between">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 12.5 }}>
                              <strong>@{m.sender_username}</strong> → <strong>@{m.recipient_username}</strong>{' '}
                              <span className="muted">· {m.media_type} · {formatRelativeTime(m.created_at)}</span>
                            </div>
                            <div style={{ fontSize: 13, marginTop: 3, wordBreak: 'break-word' }}>
                              {m.decrypted_body ?? (m.encrypted_body?.slice(0, 90) || '(media)')}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            style={{ color: 'var(--sos-crimson)' }}
                            onClick={async () => {
                              await apiRequest(`/api/admin/messages/${encodeURIComponent(m.id)}`, { method: 'DELETE' });
                              setMessages((prev) => prev.filter((x) => x.id !== m.id));
                              onToast('DM deleted.');
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}

            {/* ==================== 5. SAFETY (REPORTS, SOS, BLOCKS) ==================== */}
            {tab === 'safety' && (
              <>
                <div className="row" style={{ gap: 6 }}>
                  {(['reports', 'sos', 'blocks'] as const).map((s) => (
                    <button key={s} type="button" className={`btn btn-sm ${safetySub === s ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setSafetySub(s)} style={{ textTransform: 'uppercase' }}>
                      {s}
                    </button>
                  ))}
                </div>

                {safetySub === 'reports' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {reports.length === 0 ? (
                      <div className="muted" style={{ textAlign: 'center', padding: 28, fontSize: 13 }}>No open user reports.</div>
                    ) : (
                      reports.map((r) => (
                        <div key={r.id} style={cardStyle}>
                          <div className="row-between">
                            <div style={{ fontSize: 13 }}>
                              <strong>@{r.reporter_username}</strong> reported <strong>@{r.reported_username}</strong>
                            </div>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={async () => {
                                await apiRequest(`/api/admin/reports/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
                                setReports((prev) => prev.filter((x) => x.id !== r.id));
                                onToast('Report dismissed.');
                              }}
                            >
                              Dismiss
                            </button>
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--sos-crimson)', marginTop: 4 }}>{r.reason}</div>
                          {r.details && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{r.details}</div>}
                          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{formatRelativeTime(r.created_at)}</div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {safetySub === 'sos' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {sosAlerts.length === 0 ? (
                      <div className="muted" style={{ textAlign: 'center', padding: 28, fontSize: 13 }}>No SOS alerts recorded.</div>
                    ) : (
                      sosAlerts.map((a) => (
                        <div key={a.id} style={cardStyle}>
                          <div className="row-between">
                            <div>
                              <strong style={{ fontSize: 14 }}>{a.display_alias}</strong> <span className="muted">@{a.username} · {a.phone}</span>
                            </div>
                            <button
                              type="button"
                              className={`btn btn-sm ${a.status === 'ACTIVE' ? 'btn-safe' : 'btn-secondary'}`}
                              onClick={async () => {
                                const reopen = a.status !== 'ACTIVE';
                                const res = await apiRequest<{ status: string }>(`/api/admin/sos/${encodeURIComponent(a.id)}/resolve`, {
                                  method: 'POST',
                                  body: { reopen },
                                });
                                setSosAlerts((prev) => prev.map((x) => (x.id === a.id ? { ...x, status: res.status } : x)));
                                onToast(reopen ? 'SOS reopened.' : 'SOS resolved.');
                              }}
                            >
                              {a.status === 'ACTIVE' ? 'Resolve' : 'Reopen'}
                            </button>
                          </div>
                          <div className="muted tabular" style={{ fontSize: 12, marginTop: 6 }}>
                            Status: <strong>{a.status}</strong> · {formatRelativeTime(a.triggered_at)} ·{' '}
                            <a href={`https://maps.google.com/?q=${a.lat},${a.lng}`} target="_blank" rel="noopener noreferrer" style={{ color: '#10B981' }}>
                              Open GPS Map
                            </a>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {safetySub === 'blocks' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {blocks.length === 0 ? (
                      <div className="muted" style={{ textAlign: 'center', padding: 28, fontSize: 13 }}>No user blocks recorded.</div>
                    ) : (
                      blocks.map((b, i) => (
                        <div key={`${b.blocker_id}-${b.blocked_id}-${i}`} style={cardStyle} className="row-between">
                          <span style={{ fontSize: 13 }}>
                            <strong>@{b.blocker_username}</strong> blocked <strong>@{b.blocked_username}</strong>
                          </span>
                          <span className="muted" style={{ fontSize: 11.5 }}>{formatRelativeTime(b.created_at)}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </>
            )}

            {/* ==================== 6. SPACES (COMMUNITIES, GROUPS, EMOJIS) ==================== */}
            {tab === 'spaces' && (
              <>
                <div className="row-between" style={{ gap: 8 }}>
                  <div className="row" style={{ gap: 6 }}>
                    {(['communities', 'groups', 'emojis'] as const).map((s) => (
                      <button key={s} type="button" className={`btn btn-sm ${spacesSub === s ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setSpacesSub(s)} style={{ textTransform: 'capitalize' }}>
                        {s}
                      </button>
                    ))}
                  </div>
                  <input className="input" style={{ width: 150, height: 32, fontSize: 12.5 }} placeholder="Filter…" value={spacesSearch} onChange={(e) => setSpacesSearch(e.target.value)} />
                </div>

                {spacesSub === 'communities' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {communities
                      .filter((c) => !spacesSearch.trim() || c.name.toLowerCase().includes(spacesSearch.toLowerCase()))
                      .map((c) => (
                        <div key={c.id} style={cardStyle} className="row-between">
                          <div>
                            <strong style={{ fontSize: 14 }}>{c.name}</strong> <span className="muted">({c.join_policy})</span>
                            <div className="muted tabular" style={{ fontSize: 12, marginTop: 2 }}>
                              {c.members_count} members · {c.posts_count} posts · by @{c.creator_username || 'unknown'}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            style={{ color: 'var(--sos-crimson)' }}
                            onClick={async () => {
                              await apiRequest(`/api/admin/communities/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
                              setCommunities((prev) => prev.filter((x) => x.id !== c.id));
                              onToast(`Deleted community ${c.name}`);
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                  </div>
                )}

                {spacesSub === 'groups' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {groups
                      .filter((g) => !spacesSearch.trim() || g.name.toLowerCase().includes(spacesSearch.toLowerCase()))
                      .map((g) => (
                        <div key={g.id} style={cardStyle} className="row-between">
                          <div>
                            <strong style={{ fontSize: 14 }}>{g.name}</strong>
                            <div className="muted tabular" style={{ fontSize: 12, marginTop: 2 }}>
                              {g.members_count} members · {g.messages_count} messages · by @{g.creator_username || 'unknown'}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            style={{ color: 'var(--sos-crimson)' }}
                            onClick={async () => {
                              await apiRequest(`/api/admin/groups/${encodeURIComponent(g.id)}`, { method: 'DELETE' });
                              setGroups((prev) => prev.filter((x) => x.id !== g.id));
                              onToast(`Deleted group ${g.name}`);
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                  </div>
                )}

                {spacesSub === 'emojis' && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                    {emojis
                      .filter((e) => !spacesSearch.trim() || e.shortcode.toLowerCase().includes(spacesSearch.toLowerCase()))
                      .map((e) => (
                        <div key={e.id} style={{ ...cardStyle, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center', position: 'relative' }}>
                          <img src={e.image_url} alt={e.shortcode} style={{ width: 42, height: 42, objectFit: 'contain' }} />
                          <div style={{ fontSize: 12, fontWeight: 700 }}>:{e.shortcode}:</div>
                          <div className="muted" style={{ fontSize: 10.5 }}>@{e.creator_username || 'user'}</div>
                          <button
                            type="button"
                            aria-label={`Delete :${e.shortcode}:`}
                            onClick={async () => {
                              await apiRequest(`/api/admin/emojis/${encodeURIComponent(e.id)}`, { method: 'DELETE' });
                              setEmojis((prev) => prev.filter((x) => x.id !== e.id));
                              onToast(`Removed :${e.shortcode}:`);
                            }}
                            style={{ position: 'absolute', top: 6, right: 6, border: 'none', background: 'transparent', color: 'var(--sos-crimson)', cursor: 'pointer', padding: 2 }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </>
            )}

            {/* ==================== 7. TOOLS (BROADCAST, FINANCE, AUDIT LOG) ==================== */}
            {tab === 'tools' && (
              <>
                <form onSubmit={handleBroadcast} style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <Megaphone size={16} color="#10B981" />
                    <strong style={{ fontSize: 14.5 }}>Global Announcement Broadcast</strong>
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <input className="input" style={{ flex: 1 }} placeholder="Announcement title" value={bTitle} onChange={(e) => setBTitle(e.target.value)} />
                    <select className="input" style={{ width: 'auto' }} value={bAudience} onChange={(e) => setBAudience(e.target.value as typeof bAudience)}>
                      <option value="all">All Members</option>
                      <option value="verified">Verified Only</option>
                      <option value="organizations">Organizations</option>
                      <option value="providers">Creators / Providers</option>
                    </select>
                  </div>
                  <textarea className="textarea" rows={3} maxLength={320} placeholder="Write an official announcement…" value={bBody} onChange={(e) => setBBody(e.target.value)} required />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={sendingBroadcast || !bBody.trim()} style={{ alignSelf: 'flex-end' }}>
                    <Send size={13} /> {sendingBroadcast ? 'Sending…' : 'Send Broadcast'}
                  </button>
                </form>

                {/* Recent Wallet Ledger */}
                <div style={cardStyle}>
                  <div className="row" style={{ gap: 8, marginBottom: 10 }}>
                    <Wallet size={15} color="#10B981" />
                    <strong style={{ fontSize: 14 }}>Recent Wallet Transactions</strong>
                  </div>
                  {transactions.length === 0 ? (
                    <div className="muted" style={{ fontSize: 12.5 }}>No wallet transactions yet.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {transactions.slice(0, 25).map((tx) => (
                        <div key={tx.id} className="row-between" style={{ fontSize: 12.5, paddingBottom: 6, borderBottom: '1px solid var(--border-hairline)' }}>
                          <div>
                            <strong>@{tx.username}</strong> · {tx.description}
                            <div className="muted" style={{ fontSize: 11 }}>{formatRelativeTime(tx.created_at)}</div>
                          </div>
                          <strong className="tabular" style={{ color: tx.type === 'CREDIT' ? '#10B981' : 'var(--ink-primary)' }}>
                            {tx.type === 'CREDIT' ? '+' : '-'}{formatNgn(tx.amount_ngn)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Live Admin Audit Log */}
                <div style={cardStyle}>
                  <div className="row" style={{ gap: 8, marginBottom: 10 }}>
                    <Activity size={15} color="#10B981" />
                    <strong style={{ fontSize: 14 }}>Admin Audit Log</strong>
                  </div>
                  {auditLogs.length === 0 ? (
                    <div className="muted" style={{ fontSize: 12.5 }}>No admin actions logged yet.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {auditLogs.slice(0, 40).map((l) => (
                        <div key={l.id} className="row-between" style={{ fontSize: 12, paddingBottom: 6, borderBottom: '1px solid var(--border-hairline)', gap: 8 }}>
                          <div style={{ minWidth: 0 }}>
                            <span style={{ fontWeight: 700, color: '#10B981' }}>{l.action}</span>{' '}
                            <span className="muted">{l.entity_type} · {l.actor_email}</span>
                            {l.after_json && (
                              <div className="muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {l.after_json}
                              </div>
                            )}
                          </div>
                          <span className="muted tabular" style={{ fontSize: 11, flexShrink: 0 }}>{formatRelativeTime(l.created_at)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* ==================== 8. CONTROL PLANE ==================== */}
            {tab === 'control' && <ControlPlanePanel />}
          </>
        )}
      </div>
    </div>
  );
}
