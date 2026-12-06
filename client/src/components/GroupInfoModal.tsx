import { useState } from 'react';
import { ArrowLeft, Bell, BellOff, Check, Copy, EyeOff, Link2, LogOut, Share2, Shield, UserPlus, Users, X, Clock } from 'lucide-react';
import { apiRequest, type GroupChatSummary, type User } from '../api';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

interface GroupMember {
  id: string;
  display_alias: string;
  username: string;
  avatar_url: string;
  kyc_status: string;
  org_verified?: boolean | number;
  role: 'admin' | 'member';
}

const DISAPPEARING_OPTIONS = [
  { seconds: 0, label: 'Off' },
  { seconds: 86400, label: '24 hours' },
  { seconds: 604800, label: '7 days' },
  { seconds: 2592000, label: '30 days' },
];

export function GroupInfoModal({
  group,
  members,
  currentUser,
  onClose,
  onRefresh,
  onLeftGroup,
  onOpenProfile,
  onShareLinkAsPost,
  onToast,
}: {
  group: GroupChatSummary;
  members: GroupMember[];
  currentUser: User;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onLeftGroup: () => void;
  onOpenProfile: (username: string) => void;
  onShareLinkAsPost?: (url: string, groupName: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ id: string; display_alias: string; username: string; avatar_url: string }>>([]);
  const [ttlMenuOpen, setTtlMenuOpen] = useState(false);

  const isAdmin = group.my_role === 'admin';
  const inviteUrl = `${window.location.origin}/g/${group.invite_code}`;

  const updateSettings = async (patch: Record<string, unknown>) => {
    try {
      await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/settings`, {
        method: 'PATCH',
        body: patch,
      });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update settings.', true);
    }
  };

  const handleSearchUsers = async (q: string) => {
    setSearchQ(q);
    if (!q.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await apiRequest<{ users: Array<{ id: string; display_alias: string; username: string; avatar_url: string }> }>(
        `/api/search?q=${encodeURIComponent(q.trim())}`
      );
      const existingIds = new Set(members.map((m) => m.id));
      setSearchResults((res.users || []).filter((u) => !existingIds.has(u.id)));
    } catch {
      setSearchResults([]);
    }
  };

  const handleAddMember = async (uid: string) => {
    try {
      await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/members`, {
        method: 'POST',
        body: { userId: uid },
      });
      onToast('Member added.');
      setAddOpen(false);
      setSearchQ('');
      setSearchResults([]);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add member.', true);
    }
  };

  const handleLeave = async () => {
    try {
      await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(currentUser.id)}`, {
        method: 'DELETE',
      });
      onToast(`Left ${group.name}.`);
      onLeftGroup();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to leave group.', true);
    }
  };

  const currentTtlLabel =
    DISAPPEARING_OPTIONS.find((o) => o.seconds === Number(group.disappearing_seconds || 0))?.label || 'Off';

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 165,
        background: 'var(--bg-canvas)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div className="row-between" style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-hairline)' }}>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <strong style={{ fontSize: 15.5 }}>Group Info</strong>
        <div style={{ width: 36 }} />
      </div>

      <div style={{ flex: 1, overflowY: 'auto', paddingBottom: 36 }}>
        {/* Group Header */}
        <div style={{ textAlign: 'center', padding: '20px 16px 14px' }}>
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: '50%',
              margin: '0 auto 10px',
              overflow: 'hidden',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            {group.avatar_url ? (
              <img src={group.avatar_url} alt={group.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <Users size={28} color="#10B981" />
            )}
          </div>
          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>{group.name}</h2>
          <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </div>
          {group.description && (
            <p className="muted" style={{ margin: '8px auto 0', maxWidth: 340, fontSize: 13 }}>
              {group.description}
            </p>
          )}

          {/* Quick Action Buttons */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: 18, marginTop: 18 }}>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setAddOpen((v) => !v)}
                style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
              >
                <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                  <UserPlus size={18} />
                </span>
                Add
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                if (onShareLinkAsPost) {
                  onShareLinkAsPost(inviteUrl, group.name);
                  onClose();
                } else {
                  await navigator.clipboard?.writeText(inviteUrl).catch(() => {});
                  onToast('Group invite link copied!');
                }
              }}
              style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
            >
              <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                <Share2 size={18} />
              </span>
              Post Link
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ muted: !group.my_muted })}
              style={{ background: 'none', border: 'none', color: 'var(--ink-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
            >
              <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                {group.my_muted ? <Bell size={18} color="#10B981" /> : <BellOff size={18} />}
              </span>
              {group.my_muted ? 'Unmute' : 'Mute'}
            </button>
            {group.creator_id !== currentUser.id && (
              <button
                type="button"
                onClick={handleLeave}
                style={{ background: 'none', border: 'none', color: '#D92D20', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12 }}
              >
                <span style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--bg-subtle)', border: '1px solid var(--border-hairline)', display: 'grid', placeItems: 'center' }}>
                  <LogOut size={18} />
                </span>
                Leave
              </button>
            )}
          </div>
        </div>

        {/* Settings Card */}
        <div
          style={{
            margin: '8px 14px 16px',
            borderRadius: 14,
            border: '1px solid var(--border-hairline)',
            background: 'var(--bg-subtle)',
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            onClick={() => isAdmin && setTtlMenuOpen((v) => !v)}
            className="row-between"
            style={{ width: '100%', padding: '13px 14px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-hairline)', color: 'var(--ink-primary)', cursor: isAdmin ? 'pointer' : 'default' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <Clock size={17} className="muted" />
              Disappearing messages
            </span>
            <span className="muted" style={{ fontSize: 13 }}>{currentTtlLabel}</span>
          </button>

          {ttlMenuOpen && isAdmin && (
            <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {DISAPPEARING_OPTIONS.map((opt) => (
                <button
                  key={opt.seconds}
                  type="button"
                  className={`btn btn-sm ${Number(group.disappearing_seconds) === opt.seconds ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ borderRadius: 999 }}
                  onClick={() => {
                    updateSettings({ disappearingSeconds: opt.seconds });
                    setTtlMenuOpen(false);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => isAdmin && updateSettings({ blockScreenshots: !group.block_screenshots })}
            className="row-between"
            style={{ width: '100%', padding: '13px 14px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-hairline)', color: 'var(--ink-primary)', cursor: isAdmin ? 'pointer' : 'default' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <EyeOff size={17} className="muted" />
              Block screenshots
            </span>
            <span className="muted" style={{ fontSize: 13 }}>{group.block_screenshots ? 'On' : 'Off'}</span>
          </button>

          <div
            className="row-between"
            style={{ padding: '13px 14px', color: 'var(--ink-primary)' }}
          >
            <span className="row" style={{ gap: 10, fontSize: 14 }}>
              <Link2 size={17} className="muted" />
              Group invite link
            </span>
            <div className="row" style={{ gap: 8 }}>
              {group.invite_enabled && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ height: 26, fontSize: 12, color: '#10B981' }}
                  onClick={async () => {
                    await navigator.clipboard?.writeText(inviteUrl).catch(() => {});
                    onToast('Invite link copied!');
                  }}
                >
                  <Copy size={12} /> Copy
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ height: 26, fontSize: 12, borderRadius: 999 }}
                  onClick={() => updateSettings({ inviteEnabled: !group.invite_enabled })}
                >
                  {group.invite_enabled ? 'On' : 'Off'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Add Members Search */}
        {addOpen && isAdmin && (
          <div style={{ margin: '0 14px 14px', padding: 12, borderRadius: 14, border: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)' }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <strong style={{ fontSize: 13.5 }}>Add Members</strong>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setAddOpen(false)}><X size={15} /></button>
            </div>
            <input
              type="text"
              className="input"
              placeholder="Search @username…"
              value={searchQ}
              onChange={(e) => handleSearchUsers(e.target.value)}
              style={{ width: '100%', height: 38, borderRadius: 10, marginBottom: 8 }}
            />
            {searchResults.map((u) => (
              <div key={u.id} className="row-between" style={{ padding: '6px 0' }}>
                <div className="row" style={{ gap: 8 }}>
                  <Avatar name={u.display_alias} avatarUrl={u.avatar_url || undefined} size={32} />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>{u.display_alias}</div>
                    <div className="muted" style={{ fontSize: 11.5 }}>@{u.username}</div>
                  </div>
                </div>
                <button type="button" className="btn btn-primary btn-sm" style={{ borderRadius: 999 }} onClick={() => handleAddMember(u.id)}>
                  <Check size={12} /> Add
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Members List */}
        <div style={{ padding: '0 14px' }}>
          <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </div>
          <div style={{ borderRadius: 14, border: '1px solid var(--border-hairline)', overflow: 'hidden', background: 'var(--bg-subtle)' }}>
            {members.map((m) => (
              <div
                key={m.id}
                className="row-between clickable"
                onClick={() => onOpenProfile(m.username)}
                style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-hairline)' }}
              >
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <Avatar name={m.display_alias} avatarUrl={m.avatar_url || undefined} size={36} />
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 5, fontWeight: 600, fontSize: 14 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.display_alias}</span>
                      {(m.kyc_status === 'VERIFIED' || m.org_verified) && (
                        <VerifiedBadge isOrg={Boolean(m.org_verified)} size={13} />
                      )}
                      {m.role === 'admin' && (
                        <span className="badge" style={{ fontSize: 10.5, background: 'rgba(16,185,129,0.16)', color: '#10B981' }}>
                          <Shield size={10} /> Admin
                        </span>
                      )}
                    </div>
                    <div className="muted" style={{ fontSize: 12 }}>@{m.username}</div>
                  </div>
                </div>
                {isAdmin && m.id !== group.creator_id && m.id !== currentUser.id && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ color: '#D92D20', fontSize: 12 }}
                    onClick={async (e) => {
                      e.stopPropagation();
                      await apiRequest(`/api/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(m.id)}`, {
                        method: 'DELETE',
                      });
                      await onRefresh();
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
